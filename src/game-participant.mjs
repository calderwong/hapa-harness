// Participant-game qualification (Hapa Versus Milestone C; docs/GAME_PARTICIPANT.md).
//
// A separate, bounded participant view. It is not the author context compiler: no owner memory,
// shared memory, skills, tools, export or conversation history is read or granted, so the
// `participant_context_unqualified` refusal in model-context.mjs stays in force for memory. The
// host (the game) supplies an immutable decision packet that already lists every legal option; this
// operation asks one configured loopback model once, under the host's deadline, for a choice among
// those options, and journals a receipt. It never repairs, retries or validates game rules: the
// game host owns admission. A request ID is consumed once per supervisor.
import {openSync,closeSync,fstatSync,readFileSync,constants} from 'node:fs';
import {exact,fail,hash,canonical,identifier} from './contract.mjs';
import {assertSecretFree} from './secret-boundary.mjs';

export const PARTICIPANT_VIEW=Object.freeze({schema:'hapa.participant-view/v1',mode:'participant-game',memory:'none',author_context:false,shared_context:false,tools:[],export:false,
 repair:false,max_model_requests_per_decision:1,admission:'game host validates and admits; this view only proposes',
 qualification:'bounded game decisions over a host-supplied option packet; not a persona, memory or conversation qualification'});
export const PARTICIPANT_POLICY='You choose moves for one seat in a board game for the named Avatar. Use only the decision packet in this message. Choose only among the option keys it lists, at most one per decision. You have no memory, tools or other authority. Reply with the JSON object the schema requires and nothing else.';
const REQUEST_SCHEMA='hapa.versus.decision-request/v1';
const KEY=/^[a-z][a-z0-9_]{0,23}$/;

function privateConfig(path){
 const fd=openSync(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
 try{const st=fstatSync(fd);if(!st.isFile()||st.size>4096||(st.mode&0o077)||st.uid!==process.getuid())fail('private_game_config_required');return JSON.parse(readFileSync(fd,'utf8'));}finally{closeSync(fd);}
}

/** The strict output schema for one packet: every key is an enum of that packet's own options. */
export function decisionSchema(request){
 const decisions=request.decisions;
 const keys=[...new Set(decisions.flatMap(d=>d.options.map(o=>o.key)))];
 return {type:'object',additionalProperties:false,required:['choices','remark'],properties:{
  choices:{type:'array',minItems:0,maxItems:decisions.length,items:{type:'object',additionalProperties:false,required:['decision','option'],properties:{
   decision:{type:'string',enum:decisions.map(d=>d.id)},option:{type:'string',enum:keys}}}},
  remark:{type:'string',maxLength:160}}};
}

export class GameParticipant {
 constructor(configPath,runtime,{fetchImpl=globalThis.fetch,clock=()=>Date.now()}={}){
  const c=privateConfig(configPath);exact(c,['provider','avatars']);exact(c.provider,['kind','url','model','reasoning_effort','max_tokens']);
  const u=new URL(c.provider.url);
  if(c.provider.kind!=='openai-compatible'||u.protocol!=='http:'||u.hostname!=='127.0.0.1'||typeof c.provider.model!=='string'||!c.provider.model)fail('game_provider_invalid','Only a loopback OpenAI-compatible local model is admitted.');
  if(!Number.isSafeInteger(c.provider.max_tokens)||c.provider.max_tokens<16||c.provider.max_tokens>1024)fail('game_provider_invalid');
  if(!Array.isArray(c.avatars)||!c.avatars.length||c.avatars.some(a=>typeof a!=='string'))fail('game_avatars_invalid');
  this.config=c;this.rt=runtime;this.fetch=fetchImpl;this.clock=clock;this.consumed=new Set();this.active=new Map();
  this.providerDigest=hash({kind:c.provider.kind,origin:u.origin,model:c.provider.model,reasoning_effort:c.provider.reasoning_effort});
 }
 status(){return {configured:true,view:PARTICIPANT_VIEW,view_digest:hash(PARTICIPANT_VIEW),provider:{kind:this.config.provider.kind,model:this.config.provider.model,digest:this.providerDigest},avatars:this.config.avatars,active:this.active.size,consumed:this.consumed.size};}

 /** Validate the immutable packet. Anything outside the participant view is refused, not dropped. */
 check(request){
  exact(request,['schema','ref','view','decisions']);
  if(request.schema!==REQUEST_SCHEMA)fail('decision_schema_invalid');
  const r=request.ref;exact(r,['match_id','session_epoch','seat','controller_binding_revision','avatar_id','avatar_identity_revision','tick','phase_id','kind','request_id','choice_id','decision_state_hash','input_hash']);
  for(const k of ['match_id','controller_binding_revision','avatar_id','avatar_identity_revision','phase_id','request_id'])identifier(r[k]);
  if(!['A','B'].includes(r.seat)||!['plan','response'].includes(r.kind)||!Number.isSafeInteger(r.tick)||!Number.isSafeInteger(r.session_epoch)||!/^[a-f0-9]{8,64}$/.test(String(r.decision_state_hash))||!/^[a-f0-9]{64}$/.test(String(r.input_hash)))fail('decision_ref_invalid');
  if(!this.config.avatars.includes(r.avatar_id))fail('participant_avatar_not_admitted',undefined,403);
  if(!request.view||typeof request.view!=='object'||Array.isArray(request.view))fail('decision_view_invalid');
  for(const k of ['memory','memories','records','history','conversation','tools','instructions','system'])if(Object.hasOwn(request.view,k))fail('participant_view_exceeded','The participant view carries only the game packet.',403);
  if(!Array.isArray(request.decisions)||!request.decisions.length||request.decisions.length>8)fail('decision_options_invalid');
  for(const d of request.decisions){exact(d,['id','subject','options']);if(!KEY.test(d.id)||typeof d.subject!=='string'||d.subject.length>160||!Array.isArray(d.options)||d.options.length<1||d.options.length>8)fail('decision_options_invalid');
   for(const o of d.options){exact(o,['key','text']);if(!KEY.test(o.key)||typeof o.text!=='string'||!o.text||o.text.length>200)fail('decision_options_invalid');}}
  if(hash({view:request.view,decisions:request.decisions})!==r.input_hash)fail('decision_input_hash_mismatch',undefined,409);
  if(Buffer.byteLength(canonical(request))>32768)fail('decision_input_limit',undefined,413);
  assertSecretFree(request);
 }

 async decide(input){
  exact(input,['request','deadline_ms']);
  const {request,deadline_ms}=input;
  if(!Number.isSafeInteger(deadline_ms)||deadline_ms<100||deadline_ms>15000)fail('decision_deadline_invalid');
  this.check(request);
  const rid=request.ref.request_id;
  if(this.consumed.has(rid))fail('decision_duplicate','This decision request was already consumed.',409);
  this.consumed.add(rid);
  const started=this.clock(),abort=new AbortController(),timer=setTimeout(()=>abort.abort(Object.assign(new Error('deadline'),{code:'deadline'})),deadline_ms);
  this.active.set(rid,abort);
  const p=this.config.provider;
  const body={model:p.model,temperature:0,max_tokens:p.max_tokens,reasoning_effort:p.reasoning_effort,stream:false,
   messages:[{role:'system',content:PARTICIPANT_POLICY},{role:'user',content:canonical({avatar:request.ref.avatar_id,seat:request.ref.seat,tick:request.ref.tick,kind:request.ref.kind,view:request.view,decisions:request.decisions})}],
   response_format:{type:'json_schema',json_schema:{name:'decision',strict:true,schema:decisionSchema(request)}}};
  let outcome='proposal',proposal=null,usage=null,error=null,raw=null;
  try{
   const res=await this.fetch(p.url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal:abort.signal});
   if(!res.ok){outcome='provider_error';error=`http_${res.status}`;}
   else{const j=await res.json();usage=j.usage??null;raw=j.choices?.[0]?.message?.content??'';
    try{proposal=JSON.parse(raw);exact(proposal,['choices','remark']);if(!Array.isArray(proposal.choices))throw new Error('shape');}catch{outcome='invalid_output';error='not the schema object';proposal=null;}}
  }catch(e){outcome=abort.signal.aborted?(abort.signal.reason?.code==='cancelled'?'cancelled':'deadline'):'provider_unavailable';error=e.cause?.code??e.code??e.message;}
  finally{clearTimeout(timer);this.active.delete(rid);}
  const receipt={schema:'hapa.game-decision-receipt/v1',request_id:rid,match_id:request.ref.match_id,session_epoch:request.ref.session_epoch,seat:request.ref.seat,tick:request.ref.tick,kind:request.ref.kind,
   avatar_id:request.ref.avatar_id,input_hash:request.ref.input_hash,decision_state_hash:request.ref.decision_state_hash,output_hash:raw==null?null:hash(raw),
   view_digest:hash(PARTICIPANT_VIEW),provider:{kind:p.kind,model:p.model,digest:this.providerDigest},model_requests:1,repair_attempts:0,
   outcome,error,deadline_ms,latency_ms:this.clock()-started,usage};
  this.rt?.event('game_decision',receipt,{authority:`participant-game:${request.ref.avatar_id}`,native:{author_kind:'model',profile:`participant-game:${p.model}`,profile_digest:this.providerDigest}});
  return {proposal,receipt};
 }

 cancel(input){
  exact(input,['request_id']);identifier(input.request_id);
  const a=this.active.get(input.request_id);
  if(a)a.abort(Object.assign(new Error('cancelled'),{code:'cancelled'}));
  return {request_id:input.request_id,cancelled:Boolean(a)};
 }
}
