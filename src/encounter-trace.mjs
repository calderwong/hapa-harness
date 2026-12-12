import {readFileSync} from 'node:fs';
import {exact,fail,hash,identifier} from './contract.mjs';

const profiles=JSON.parse(readFileSync(new URL('../profiles/local.json',import.meta.url))).profiles;
const types=new Set(['conversation_admitted','native_resume_admitted','conversation_context_started','conversation_context_compiled',
 'conversation_dispatch_intent','pi_native_session','pi_model_request','pi_transport_dispatch',
 'pi_transport_complete','pi_transport_denied','pi_message_end','pi_source_read','pi_tool_intent',
 'pi_tool_effect_published','pi_tool_receipt','pi_native_result','conversation_answered',
 'conversation_settled','conversation_recovery_hold','conversation_stop_fence','encounter_marker']);
const states=new Set(['queued','compiling','running','stopping','stopped','answered','worker-finished','failed','outcome-unknown','held']);
const number=x=>Number.isSafeInteger(x)&&x>=0?x:null;
const digest=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x)?x:null;
const elapsed=(start,end)=>number(start)!==null&&number(end)!==null&&end>=start?end-start:null;

// Use only the newest 512 journal slots, projected in SQLite. No event bodies,
// native wire payloads, prompts, actual actor IDs or private endpoints leave here.
function trace(j,turn){
 const head=j.db.prepare('SELECT max(seq) AS n FROM events').get().n??0;
 const rows=j.db.prepare(`SELECT seq, json_extract(body,'$.type') AS type,
  json_extract(body,'$.recorded_at') AS observed,
  CASE WHEN json_extract(body,'$.type')='conversation_dispatch_intent'
       THEN json_extract(body,'$.payload.input_tokens') END AS tokens,
  CASE WHEN json_extract(body,'$.type') IN ('pi_transport_dispatch','pi_transport_complete','pi_transport_denied')
       THEN json_extract(body,'$.payload.request') END AS request
  FROM events WHERE seq>? AND seq<=? AND json_extract(body,'$.provenance.turn_id')=?
  AND json_extract(body,'$.provenance.run_id')=? ORDER BY seq DESC`)
  .all(Math.max(0,head-512),head,turn.id,turn.run_id).filter(r=>types.has(r.type));
 const recent=rows.slice(0,128).reverse();
 const admission=recent.find(r=>r.type==='conversation_admitted'||r.type==='native_resume_admitted');
 const truncated=rows.length>128||!admission;
 const terminal=recent.find(r=>['conversation_answered','conversation_settled'].includes(r.type));
 const dispatch=recent.find(r=>r.type==='conversation_dispatch_intent');
 const profile=profiles.find(p=>p.id===turn.profile_id);
 const known=profile&&hash(profile)===turn.trace_profile_digest;
 const requests=recent.filter(r=>r.type==='pi_transport_dispatch');
 const spans=requests.map(r=>{
  const end=number(r.request)===null?null:recent.find(e=>e.seq>r.seq&&e.request===r.request&&
   ['pi_transport_complete','pi_transport_denied'].includes(e.type));
  return {request:number(r.request),dispatch_sequence:r.seq,end_sequence:end?.seq??null,
   elapsed_ms:elapsed(r.observed,end?.observed),outcome:end?.type??'unknown'};
 });
 return {schema:'hapa.encounter-trace/v1',turn_id:turn.id,
  source:turn.trace_source==='fixture'?'fixture':turn.trace_source==='journal'?'journal':null,
  state:states.has(turn.state)?turn.state:null,profile_id:profile?.id??null,
  profile_digest:digest(turn.trace_profile_digest),model_id:known?profile.served_id:null,
  context_limit:known?profile.context_window:null,context_digest:digest(turn.context_digest),
  context_sequence:recent.find(r=>r.type==='conversation_context_compiled')?.seq??null,
  source_revision_digest:turn.source_watermark?hash(turn.source_watermark):null,
  input_tokens:number(dispatch?.tokens),input_basis:'prepared context',
  output_tokens:turn.usage_status==='reported'?number(turn.usage?.output):null,
  admitted_at:number(admission?.observed),elapsed_ms:elapsed(admission?.observed,terminal?.observed),
  clock:'host journal UTC milliseconds',model_requests:truncated?null:requests.length,
  request_basis:'observed transport dispatch',spans,
  audio:{state:'unavailable',reason:'audio_not_attached',deadline_misses:null,dropouts:null},
  events:recent.map(r=>({sequence:r.seq,type:r.type,observed_at:number(r.observed)})),truncated};
}

export function encounterTrace(rt,input,mark=false){
 exact(input,mark?['turn_id','request_id']:['turn_id']);
 const j=rt.j,turn=j.get('chat-turn',identifier(input.turn_id));
 if(!turn||turn.id!==input.turn_id||!turn.run_id)fail('conversation_turn_not_found',undefined,404);
 if(mark){
  if(rt.recoveryOnly)fail('recovery_mutation_fenced',undefined,409);
  const key=identifier(input.request_id);
  j.transaction(()=>j.once(key,hash({operation:'encounter-mark',...input}),()=>{
   const saved=j.get('encounter-mark-count',turn.id);
   const count=saved?number(saved.count):0;
   if(count===null||count>=8)fail('encounter_marker_limit',undefined,409);
   // Ordinary capacity only. Preserve shutdown/control reserves and never
   // consume the native turn's reservation or enqueue a Second Brain write.
   j.capacity({events:0,bytes:65536});
   const sequence=rt.event('encounter_marker',{ordinal:count+1},
    {turn,mount:rt.mount(turn.mount_id),capture:false,authority:'local-operator:private-marker/v1'});
   j.put('encounter-mark-count',{id:turn.id,count:count+1});
   return {sequence};
  }));
 }
 return trace(j,turn);
}
