import {exact,fail,hash,identifier,text,canonical} from './contract.mjs';
import {assertSecretFree} from './secret-boundary.mjs';

// One Second Brain capture event per finished game (`game-summary`).
//
// Game decision, review and chat events stay in the local journal (capture:false in
// game-requests.mjs). A game host sends one bounded summary when a game ends; the
// Harness adds what it observed itself for that match (decisions and reviews it
// answered, by participant, model and outcome) and queues one event in the capture
// namespace. Delivery is still the explicit `sync` call, one event per call.
//
// The game result is host-supplied: the Harness did not play or verify the game.
export const GAME_SUMMARY_SCHEMA='hapa.game-summary-request/1';
const MAX_INPUT=8192;
const OUTCOMES=['A','B','draw','unfinished'];

function seat(value){
 exact(value,['participant_id','label']);
 if(value.participant_id!==null)identifier(value.participant_id);
 text(value.label,'seat_label',120);
 return value;
}

export class GameSummaries {
 constructor(runtime,{capture=null,admitted=()=>false}={}){this.rt=runtime;this.j=runtime.j;this.capture=capture;this.admitted=admitted;}
 validate(input){
  exact(input,['schema','game','run_id','match_id','scenario','seats','result','replay']);
  if(input.schema!==GAME_SUMMARY_SCHEMA)fail('game_summary_schema');
  if(Buffer.byteLength(canonical(input))>MAX_INPUT)fail('game_summary_limit',undefined,413);
  assertSecretFree(input);
  exact(input.game,['name','revision']);identifier(input.game.name);identifier(input.game.revision);
  identifier(input.run_id);identifier(input.match_id);
  exact(input.scenario,['seed','profile','tick_limit']);
  if(!Number.isSafeInteger(input.scenario.seed)||!Number.isSafeInteger(input.scenario.tick_limit)||input.scenario.tick_limit<1)fail('game_summary_scenario');
  identifier(input.scenario.profile);
  exact(input.seats,['A','B']);seat(input.seats.A);seat(input.seats.B);
  const ids=[input.seats.A.participant_id,input.seats.B.participant_id].filter(Boolean);
  if(!ids.length)fail('game_summary_no_participant','A game summary needs at least one Harness participant seat.');
  if(ids.some(p=>!this.admitted(p)))fail('participant_avatar_not_admitted',undefined,403);
  exact(input.result,['outcome','reason','tick']);
  if(!OUTCOMES.includes(input.result.outcome))fail('game_summary_outcome');
  if(input.result.reason!==null)text(input.result.reason,'result_reason',240);
  if(!Number.isSafeInteger(input.result.tick)||input.result.tick<0)fail('game_summary_tick');
  exact(input.replay,['verified','final_fingerprint','replay_hash']);
  if(typeof input.replay.verified!=='boolean')fail('game_summary_replay');
  for(const k of ['final_fingerprint','replay_hash'])if(input.replay[k]!==null&&(typeof input.replay[k]!=='string'||!/^[a-f0-9]{64}$/.test(input.replay[k])))fail('game_summary_replay');
  return ids;
 }
 // What the Harness itself answered for this match, from its local journal.
 observed(matchId){
  const rows=this.j.db.prepare(`SELECT json_extract(body,'$.type') type,coalesce(json_extract(body,'$.payload.participant_id'),json_extract(body,'$.payload.avatar_id')) participant,
   json_extract(body,'$.payload.provider.model') model,json_extract(body,'$.payload.outcome') outcome,count(*) n,
   coalesce(sum(json_extract(body,'$.payload.usage.prompt_tokens')),0) prompt_tokens,coalesce(sum(json_extract(body,'$.payload.usage.completion_tokens')),0) completion_tokens
   FROM events WHERE json_extract(body,'$.type') IN ('game_decision','game_review') AND json_extract(body,'$.payload.match_id')=?
   GROUP BY 1,2,3,4 ORDER BY 1,2,3,4`).all(matchId);
  const out={};
  for(const r of rows){
   const p=out[r.participant??'unattributed']??={};const k=r.type==='game_decision'?'decisions':'reviews';
   const v=p[k]??={total:0,models:[],outcomes:{},prompt_tokens:0,completion_tokens:0};
   v.total+=r.n;v.outcomes[r.outcome??'unknown']=(v.outcomes[r.outcome??'unknown']??0)+r.n;
   if(r.model&&!v.models.includes(r.model))v.models.push(r.model);
   v.prompt_tokens+=r.prompt_tokens;v.completion_tokens+=r.completion_tokens;
  }
  return out;
 }
 record(input){
  if(!this.capture)fail('capture_owner_unavailable','No Harness capture binding configured; a game summary has nowhere to go.',503);
  this.validate(input);
  const digest=hash(input),namespace=this.capture.owner.config.namespaceId;
  return this.j.transaction(()=>{
   const prior=this.j.get('game-summary',input.match_id);
   if(prior){if(prior.namespace_id!==namespace)fail('capture_binding_changed',undefined,409);if(prior.input_digest!==digest)fail('request_conflict','A different summary was already recorded for this match.',409);return {...prior,state:'already_recorded'};}
   this.j.capacity({events:1,bytes:65536});
   const payload={schema:'hapa.game-summary/1',game:input.game,run_id:input.run_id,match_id:input.match_id,scenario:input.scenario,seats:input.seats,
    result:input.result,replay:input.replay,input_digest:digest,
    result_authority:'host-supplied; the Harness did not play or verify this game',
    harness_observed:this.observed(input.match_id),
    raw_events:'decision, review and chat events stay in the local Harness journal and are not sent'};
   const sequence=this.rt.event('game_summary',payload,{authority:`game-host:${input.game.name}`,ownerNamespace:namespace});
   const event=this.j.db.prepare('SELECT id FROM events WHERE seq=?').get(sequence);
   const record={id:input.match_id,input_digest:digest,event_id:event.id,sequence,namespace_id:namespace,recorded_at:this.rt.clock()};
   this.j.put('game-summary',record);
   return {...record,state:'recorded'};
  });
 }
}
