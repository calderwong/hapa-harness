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
const MAX_INPUT=8192, SUMMARY_BYTES=65536;
const RESERVED_GAME='game:';
const GAME_ID=/^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$/;
const MODEL_ID=/^[A-Za-z0-9][A-Za-z0-9._:-]{0,159}$/;
const RECEIPT_OUTCOMES=['proposal','review','provider_error','invalid_output','cancelled','deadline','provider_unavailable'];
// Legacy outboxes may predate local-only game requests. They remain evidence,
// including their original namespace (or absence of one), never raw capture.
export const LOCAL_GAME_TYPES=Object.freeze(['game_request_admitted','game_decision','game_review','game_chat','game_npc_dialogue']);
const OUTCOMES=['A','B','draw','unfinished'];

function seat(value){
 exact(value,['participant_id','label']);
 if(value.participant_id!==null)identifier(value.participant_id);
 text(value.label,'seat_label',120);
 return value;
}

export class GameSummaries {
 constructor(runtime,{capture=null,admitted=()=>false,providerFor=()=>null}={}){
  this.rt=runtime;this.j=runtime.j;this.capture=capture;this.admitted=admitted;this.providerFor=providerFor;
 }
 validate(input){
  exact(input,['schema','game','run_id','match_id','scenario','seats','result','replay']);
  if(input.schema!==GAME_SUMMARY_SCHEMA)fail('game_summary_schema');
  if(Buffer.byteLength(canonical(input))>MAX_INPUT)fail('game_summary_limit',undefined,413);
  assertSecretFree(input);
  exact(input.game,['name','revision']);identifier(input.game.name);identifier(input.game.revision);
  if(!GAME_ID.test(input.game.name))fail('game_summary_game');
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
 // Only aggregate exact match receipts for admitted seats. Legacy v1
 // decisions have no run ID. A supplied run ID must match exactly.
 observed({match_id,run_id},ids){
  const query=this.j.db.prepare(`SELECT json_extract(body,'$.type') type,
   coalesce(json_extract(body,'$.payload.participant_id'),json_extract(body,'$.payload.avatar_id')) participant,
   json_extract(body,'$.payload.provider.model') model,json_extract(body,'$.payload.provider.digest') provider_digest,
   json_extract(body,'$.payload.outcome') outcome,json_extract(body,'$.payload.usage.prompt_tokens') prompt_tokens,
   json_extract(body,'$.payload.usage.completion_tokens') completion_tokens
   FROM events WHERE json_extract(body,'$.type') IN ('game_decision','game_review')
    AND json_extract(body,'$.payload.match_id')=?
    AND (json_type(body,'$.payload.run_id') IS NULL OR json_extract(body,'$.payload.run_id')=?)`);
  const out=Object.create(null);
  const providers=new Map(ids.map(id=>[id,this.providerFor(id)]));
  for(const r of query.iterate(match_id,run_id)){
   if(!providers.has(r.participant))continue;
   const p=out[r.participant]??={};const k=r.type==='game_decision'?'decisions':'reviews';
   const v=p[k]??={total:0,models:[],outcomes:{},prompt_tokens:0,completion_tokens:0};
   const outcome=RECEIPT_OUTCOMES.includes(r.outcome)?r.outcome:'unknown';
   v.total++;v.outcomes[outcome]=(v.outcomes[outcome]??0)+1;
   // A served model name or arbitrary legacy metadata is not a provider pin.
   const provider=providers.get(r.participant);
   if(provider?.digest===r.provider_digest&&provider?.p?.model===r.model&&typeof r.model==='string'&&
      MODEL_ID.test(r.model)&&!v.models.includes(r.model))v.models.push(r.model);
   for(const key of ['prompt_tokens','completion_tokens']){
    if(v[key]===null)continue;
    v[key]=Number.isSafeInteger(r[key])&&r[key]>=0&&Number.isSafeInteger(v[key]+r[key])?v[key]+r[key]:null;
   }
  }
  return out;
 }

 // Local observation only. These are journal slot and byte limits, never a
 // claim about the remote owner's available storage or a memory write grant.
 status(input={}){
  exact(input,['match_id']);
  if(Object.hasOwn(input,'match_id'))identifier(input.match_id);
  const configured=this.capture?.owner?.config?.namespaceId;
  const namespace=typeof configured==='string'&&configured.startsWith(RESERVED_GAME)&&
    GAME_ID.test(configured.slice(RESERVED_GAME.length))?configured:null;
  const summary=namespace?{pending:0,uncertain:0,held:0,acknowledged:0}:null;
  const capacity=this.j.remainingCapacity();
  let held_events=0,unassigned_events=0,other_namespace_events=namespace?0:null,local_only_events=0;
  const groups=this.j.db.prepare(`SELECT o.state,json_extract(e.body,'$.provenance.owner_namespace') AS ns,
   json_extract(e.body,'$.type') AS type,count(*) AS n FROM outbox o JOIN events e ON e.id=o.event_id
   GROUP BY 1,2,3`);
  for(const {state,ns,type,n} of groups.iterate()){
   if(state==='held')held_events+=n;
   if(state!=='acknowledged'){
    if(!ns)unassigned_events+=n;
    else if(namespace&&ns!==namespace)other_namespace_events+=n;
    if(LOCAL_GAME_TYPES.includes(type))local_only_events+=n;
   }
   if(summary&&ns===namespace&&type==='game_summary'){
    const key=state==='outcome-unknown'?'uncertain':state;
    if(!Object.hasOwn(summary,key))fail('game_summary_outbox_state');
    summary[key]+=n;
   }
  }
  let match=null;
  if(namespace&&input.match_id){
   const prior=this.j.get('game-summary',input.match_id);
   if(!prior)match={state:'not_recorded',event_id:null,receipt_sequence:null};
   else{
    if(prior.namespace_id!==namespace)fail('capture_binding_changed',undefined,409);
    const row=this.j.db.prepare('SELECT o.state,o.receipt,e.body FROM outbox o JOIN events e ON e.id=o.event_id WHERE o.event_id=?').get(prior.event_id);
    if(!row)fail('game_summary_outbox_missing',undefined,409);
    match={state:row.state,event_id:prior.event_id,receipt_sequence:null};
    if(row.state==='acknowledged'){
     const receipt=JSON.parse(row.receipt);
     if(receipt.operation_id!==prior.event_id||receipt.namespace_id!==namespace||receipt.event_sha256!==hash(row.body)||
        receipt.source_commitment!=='committed'||!Number.isSafeInteger(receipt.sequence)||receipt.sequence<1)
       fail('capture_receipt_mismatch',undefined,409);
     match.receipt_sequence=receipt.sequence;
    }
   }
  }
  return {schema:'hapa.game-summary-status/v1',configured:!!namespace,capacity,held_events,unassigned_events,
   other_namespace_events,local_only_events,summary,match,personal_memory:false,automatic_retry:false,
   admission_available:!!namespace&&capacity.remaining_events>=1&&capacity.remaining_bytes>=SUMMARY_BYTES};
 }
 record(input){
  if(!this.capture)fail('capture_owner_unavailable','No Harness capture binding configured; a game summary has nowhere to go.',503);
  const ids=this.validate(input);
  const digest=hash(input),config=this.capture.owner.config,namespace=identifier(config.namespaceId);
  if(namespace!==RESERVED_GAME+input.game.name)fail('game_summary_namespace',undefined,403);
  return this.j.transaction(()=>{
   const prior=this.j.get('game-summary',input.match_id);
   if(prior){if(prior.namespace_id!==namespace)fail('capture_binding_changed',undefined,409);if(prior.input_digest!==digest)fail('request_conflict','A different summary was already recorded for this match.',409);return {...prior,state:'already_recorded'};}
   this.j.capacity({events:1,bytes:SUMMARY_BYTES});
   const payload={schema:'hapa.game-summary/1',game:input.game,run_id:input.run_id,match_id:input.match_id,scenario:input.scenario,
    seats:{A:{participant_id:input.seats.A.participant_id},B:{participant_id:input.seats.B.participant_id}},
    result:{outcome:input.result.outcome,tick:input.result.tick},replay:input.replay,input_digest:digest,
    personal_memory:false,
    result_authority:'host-supplied; the Harness did not play or verify this game',
    harness_observed:this.observed(input,ids),
    raw_events:'decision, review and chat events stay in the local Harness journal and are not sent'};
   assertSecretFree(payload);
   const sequence=this.rt.event('game_summary',payload,{authority:`game-host:${input.game.name}`,ownerNamespace:namespace});
   const event=this.j.db.prepare('SELECT id,body FROM events WHERE seq=?').get(sequence);
   const record={id:input.match_id,input_digest:digest,event_id:event.id,event_sha256:hash(event.body),
    sequence,namespace_id:namespace,recorded_at:this.rt.clock()};
   this.j.put('game-summary',record);
   return {...record,state:'recorded'};
  });
 }
}
