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
const journalHead=j=>j.db.prepare('SELECT max(seq) AS n FROM events').get().n??0;
// Project metadata only. In particular, do not decode chat input, reply,
// correction or attached tool content in the operator view.
function metadata(j,id){
 const row=j.db.prepare(`SELECT id,json_extract(body,'$.run_id') AS run_id,
 json_extract(body,'$.mount_id') AS mount_id,json_extract(body,'$.profile_id') AS profile_id,
 json_extract(body,'$.trace_source') AS trace_source,json_extract(body,'$.trace_profile_digest') AS trace_profile_digest,
 json_extract(body,'$.context_digest') AS context_digest,json_extract(body,'$.source_watermark') AS head,
 json_extract(body,'$.usage_status') AS usage_status,json_extract(body,'$.usage.output') AS output,
 json_extract(body,'$.usage.cacheRead') AS cacheRead FROM objects WHERE kind='chat-turn' AND id=?`).get(id);
 if(!row)return null;
 const source_watermark=typeof row.head==='string'&&row.head.startsWith('{')?JSON.parse(row.head):null;
 return {...row,source_watermark,usage:{output:row.output,cacheRead:row.cacheRead}};
}
const ref=(domain,value)=>typeof value==='string'&&value?hash({domain,value}):null;
function stages(j,head,turn=null){
 const where=turn?" AND json_extract(body,'$.provenance.turn_id')=? AND json_extract(body,'$.provenance.run_id')=?":'';
 const args=turn?[turn.id,turn.run_id]:[];
 return j.db.prepare(`SELECT seq, json_extract(body,'$.type') AS type,
  json_extract(body,'$.provenance.turn_id') AS turn_id,
  json_extract(body,'$.provenance.run_id') AS run_id,
  json_extract(body,'$.provenance.executor') AS executor,
  json_extract(body,'$.provenance.acting_avatar') AS avatar,
  CASE WHEN json_extract(body,'$.type') IN ('conversation_settled','conversation_stop_fence') THEN json_extract(body,'$.payload.state') END AS terminal,
  json_extract(body,'$.recorded_at') AS observed,
  CASE WHEN json_extract(body,'$.type')='conversation_dispatch_intent'
       THEN json_extract(body,'$.payload.input_tokens') END AS tokens,
  CASE WHEN json_extract(body,'$.type') IN ('pi_transport_dispatch','pi_transport_complete','pi_transport_denied')
       THEN json_extract(body,'$.payload.request') END AS request
  FROM events WHERE seq>? AND seq<=?${where} ORDER BY seq DESC`)
  .all(Math.max(0,head-512),head,...args).filter(r=>types.has(r.type));
}
function trace(turn,rows){
 const recent=rows.slice(0,128).reverse();
 const admission=recent.find(r=>r.type==='conversation_admitted'||r.type==='native_resume_admitted');
 const truncated=rows.length>128||!admission;
 const terminal=recent.find(r=>['conversation_answered','conversation_settled'].includes(r.type)||
  (r.type==='conversation_stop_fence'&&r.terminal==='stopped'));
 const dispatch=recent.find(r=>r.type==='conversation_dispatch_intent');
 const state=terminal?.type==='conversation_answered'?'answered':terminal?.terminal??
  (recent.some(e=>e.type==='conversation_recovery_hold')?'outcome-unknown':
   recent.some(e=>e.type==='conversation_stop_fence')?'stopping':
   dispatch?'running':recent.some(e=>e.type==='conversation_context_started')?'compiling':admission?'queued':null);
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
  state:states.has(state)?state:null,profile_id:profile?.id??null,
  profile_digest:digest(turn.trace_profile_digest),model_id:known?profile.served_id:null,
  context_limit:known?profile.context_window:null,context_digest:dispatch?digest(turn.context_digest):null,
  context_sequence:recent.find(r=>r.type==='conversation_context_compiled')?.seq??null,
  source_revision_digest:dispatch&&turn.source_watermark?hash(turn.source_watermark):null,
  input_tokens:number(dispatch?.tokens),input_basis:'prepared context',
  output_tokens:terminal&&turn.usage_status==='reported'?number(turn.usage?.output):null,
  admitted_at:number(admission?.observed),elapsed_ms:elapsed(admission?.observed,terminal?.observed),
  clock:'host journal UTC milliseconds',model_requests:truncated?null:requests.length,
  request_basis:'observed transport dispatch',spans,
  audio:{state:'unavailable',reason:'audio_not_attached',deadline_misses:null,dropouts:null},
  events:recent.map(r=>({sequence:r.seq,type:r.type,observed_at:number(r.observed)})),truncated};
}

export function encounterTrace(rt,input,mark=false){
 exact(input,mark?['turn_id','request_id']:['turn_id']);
 const j=rt.j,turn=metadata(j,identifier(input.turn_id));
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
 return trace(turn,stages(j,journalHead(j),turn));
}

// One pass over a sequence-bounded journal window. Read fixed metadata at
// admission, context at dispatch and totals only after settlement. A later
// answer, Stop or human marker must not change an earlier window.
export function encounterWindow(rt,input){
 exact(input,['through']);
 const j=rt.j,head=journalHead(j),{through=head}=input;
 if(number(through)===null||through>head)fail('invalid_cursor');
 const after=Math.max(0,through-512),groups=new Map();
 for(const r of stages(j,through)){
  if(!/^chat-turn-[a-f0-9-]{36}$/.test(r.turn_id)||!/^pi-run-[a-f0-9-]{36}$/.test(r.run_id))continue;
  if(!groups.has(r.turn_id))groups.set(r.turn_id,[]);
  groups.get(r.turn_id).push(r);
 }
 const rows=[];
 let partial=groups.size>32||after>0;
 for(const [id,events] of groups){
  if(rows.length>=32)break;
  const turn=metadata(j,id);
  if(!turn||turn.id!==id||events.some(e=>e.run_id!==turn.run_id)){partial=true;continue;}
  const reading=trace(turn,events);
  const unique=key=>events.every(e=>e[key]===events[0][key])?ref(key,events[0][key]):null;
  const measured=events.some(e=>['conversation_answered','conversation_settled'].includes(e.type))&&turn.usage_status==='reported';
  rows.push({...reading,avatar_ref:unique('avatar'),host_ref:unique('executor'),run_ref:unique('run_id'),
   cache_read_tokens:measured?number(turn.usage?.cacheRead):null,
   resource_attribution:'unmeasured',gpu_percent:null,ane_percent:null,
   marked:events.some(e=>e.type==='encounter_marker')});
  if(reading.truncated)partial=true;
 }
 return {schema:'hapa.encounter-window/v1',clock:'host journal UTC milliseconds',through,after,partial,rows};
}
