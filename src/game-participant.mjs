// Participant-game qualification (Hapa Versus Milestone C; docs/GAME_PARTICIPANT.md).
//
// A separate, bounded participant view. It is not the author context compiler: no owner memory,
// shared memory, skills, tools, export or conversation history is read or granted, so the
// `participant_context_unqualified` refusal in model-context.mjs stays in force for memory. The
// host (the game) supplies an immutable decision packet that already lists every legal option; this
// operation asks one configured loopback model once, under the host's deadline, for a choice among
// those options, and journals a receipt. It never repairs, retries or validates game rules: the
// game host owns admission. Request IDs are durably consumed before dispatch across supervisor restarts.
//
// v2 (Versus Addendum 13, AI competition): the same bounded view, with a declared short reason per
// choice (written with the choice, before any result) and an exact agent/profile identity in the
// receipt; and a separate completed-game review operation over a bounded, host-supplied evidence
// pack whose citations are an enum of that pack's own references. Neither can alter a match, read
// memory or use tools. A participant may be an admitted Avatar or an admitted competition agent.
//
// v3 decisions / v2 reviews (Versus AI competition assignment 02): a decision may carry one strategy
// capsule — host-supplied text admitted only when its exact hash is on this owner's private approved
// list — and a review may return structured claims (statement, subject, owner, producer, action,
// cited refs) beside free interpretations, so the game host can validate the facts deterministically.
import {openSync,closeSync,fstatSync,readFileSync,constants} from 'node:fs';
import {exact,fail,hash,canonical,identifier} from './contract.mjs';
import {assertSecretFree} from './secret-boundary.mjs';
import {GameRequests,gameResponse} from './game-requests.mjs';
import {gameChatMessages} from './game-chat-prompts.mjs';

export const PARTICIPANT_VIEW=Object.freeze({schema:'hapa.participant-view/v1',mode:'participant-game',memory:'none',author_context:false,shared_context:false,tools:[],export:false,
 repair:false,max_model_requests_per_decision:1,admission:'game host validates and admits; this view only proposes',
 qualification:'bounded game decisions over a host-supplied option packet; not a persona, memory or conversation qualification'});
export const PARTICIPANT_POLICY='You choose moves for one seat in a board game for the named Avatar. Use only the decision packet in this message. Choose only among the option keys it lists, at most one per decision. You have no memory, tools or other authority. Reply with the JSON object the schema requires and nothing else.';
const REQUEST_SCHEMA='hapa.versus.decision-request/v1';
const REQUEST_SCHEMA_V2='hapa.versus.decision-request/v2';
const REVIEW_SCHEMA='hapa.versus.game-review-request/v1';
const REQUEST_SCHEMA_V3='hapa.versus.decision-request/v3';
const REVIEW_SCHEMA_V2='hapa.versus.game-review-request/v2';
export const CAPSULE_CLAUSE=' The game host also supplies one strategy capsule: a hypothesis to apply only where its conditions hold. It never adds options or authority; you still choose only among the listed keys and state your own reasons.';
export const REVIEW_POLICY_V2='You played one seat in a completed board game and now write your own post-mortem from the evidence pack only. Separate facts from interpretation. Each entry in claims is a factual statement about recorded events: name its subject, the owner seat, the action, and the producer exactly as the evidence labels it (by: model means your own model choice; heuristic, heuristic-fallback and rule-forced mean the host automation acted for your seat; rules means a game effect), and cite the pack IDs that show it. Put opinions, causes and counterfactuals in interpretations, not in claims. Changes and axioms must name the action kind they concern; use outside_model_scope for anything your model did not control. Reply with the JSON object the schema requires and nothing else.';
const CLAIM_PRODUCERS=['model','heuristic','heuristic-fallback','rule-forced','rules'];
const CLAIM_ACTIONS=['set_destination','hold','load_supply','burn_card','play_ability','response','pass','combat','casualty','outcome','other'];
const SCOPED_ACTIONS=['set_destination','hold','response','pass','outside_model_scope'];
export const EXPLAINED_POLICY='You choose moves for one seat in a board game. Use only the decision packet in this message. Choose only among the option keys it lists, at most one per decision. For each choice, state briefly and concretely, from the packet facts: why (the goal), expect (the benefit you expect) and risk (the main risk). Give a one-sentence summary of your plan this turn and, where useful, one alternative you considered and why you did not take it. These are your declared reasons, written before the result is known. You have no memory, tools or other authority. Reply with the JSON object the schema requires and nothing else.';
export const REVIEW_POLICY='You played one seat in a completed board game and now write your own post-mortem. Use only the evidence pack in this message: the verified result, statistics, your own decision notes written during the game, and the referenced events. Every factual claim must cite reference IDs from the pack; put anything you cannot support under uncertainties. Alternatives you did not play are hypotheses, not facts. Do not describe the opponent\'s private reasoning. Be concise and specific. Reply with the JSON object the schema requires and nothing else.';
const REFUSED_VIEW=['memory','memories','records','history','conversation','tools','instructions','system'];
const KEY=/^[a-z][a-z0-9_]{0,23}$/;
const REF=/^[A-Za-z0-9][A-Za-z0-9:._-]{0,63}$/;
const str=max=>({type:'string',maxLength:max});
const optTokens=(v,dflt,lo,hi)=>{if(v===undefined)return dflt;if(!Number.isSafeInteger(v)||v<lo||v>hi)fail('game_provider_invalid');return v;};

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

/** v2: the same enums, with a declared reason per choice, a plan summary and one alternative. */
export function explainedSchema(request){
 const decisions=request.decisions;
 const keys=[...new Set(decisions.flatMap(d=>d.options.map(o=>o.key)))];
 return {type:'object',additionalProperties:false,required:['summary','choices','alternative'],properties:{
  summary:str(200),
  choices:{type:'array',minItems:0,maxItems:decisions.length,items:{type:'object',additionalProperties:false,required:['decision','option','why','expect','risk'],properties:{
   decision:{type:'string',enum:decisions.map(d=>d.id)},option:{type:'string',enum:keys},why:str(160),expect:str(120),risk:str(120)}}},
  alternative:str(160)}};
}

/** The post-mortem schema: every reference is an enum of the evidence pack's own citation IDs. */
export function reviewSchema(request){
 const ref={type:'string',enum:request.citations};
 const refs={type:'array',minItems:1,maxItems:4,items:ref};
 const claim=(k,max)=>({type:'array',minItems:0,maxItems:5,items:{type:'object',additionalProperties:false,required:[k,'refs'],properties:{[k]:str(max),refs}}});
 return {type:'object',additionalProperties:false,required:['strategy','outcome','decisive_moments','worked','failed','expectation_gaps','changes','axioms','uncertainties'],properties:{
  strategy:str(500),outcome:str(300),
  decisive_moments:{type:'array',minItems:1,maxItems:6,items:{type:'object',additionalProperties:false,required:['ref','note'],properties:{ref,note:str(220)}}},
  worked:claim('claim',220),failed:claim('claim',220),expectation_gaps:claim('claim',220),
  changes:{type:'array',minItems:0,maxItems:5,items:{type:'object',additionalProperties:false,required:['change','assumption','refs'],properties:{change:str(220),assumption:str(180),refs}}},
  axioms:{type:'array',minItems:0,maxItems:4,items:{type:'object',additionalProperties:false,required:['claim','when','action','refs'],properties:{claim:str(200),when:str(180),action:str(180),refs}}},
  uncertainties:{type:'array',minItems:0,maxItems:5,items:str(200)}}};
}

/** Review v2: facts as structured claims (every enum bound to this pack), interpretation kept separate. */
export function reviewSchemaV2(request){
 const ref={type:'string',enum:request.citations};
 const refs=(min,max)=>({type:'array',minItems:min,maxItems:max,items:ref});
 return {type:'object',additionalProperties:false,required:['strategy','outcome','claims','interpretations','changes','axioms','uncertainties'],properties:{
  strategy:str(400),outcome:str(240),
  claims:{type:'array',minItems:1,maxItems:10,items:{type:'object',additionalProperties:false,required:['kind','statement','subject','owner','producer','action','refs'],properties:{
   kind:{type:'string',enum:['decisive','worked','failed','expectation_gap']},statement:str(200),subject:str(48),owner:{type:'string',enum:['A','B']},
   producer:{type:'string',enum:CLAIM_PRODUCERS},action:{type:'string',enum:CLAIM_ACTIONS},refs:refs(1,4)}}},
  interpretations:{type:'array',minItems:0,maxItems:5,items:{type:'object',additionalProperties:false,required:['note','refs'],properties:{note:str(220),refs:refs(0,3)}}},
  changes:{type:'array',minItems:0,maxItems:4,items:{type:'object',additionalProperties:false,required:['change','action','assumption','refs'],properties:{change:str(200),action:{type:'string',enum:SCOPED_ACTIONS},assumption:str(160),refs:refs(1,4)}}},
  axioms:{type:'array',minItems:0,maxItems:4,items:{type:'object',additionalProperties:false,required:['claim','when','action','suggested','refs'],properties:{claim:str(180),when:str(160),action:{type:'string',enum:SCOPED_ACTIONS},suggested:str(160),refs:refs(1,4)}}},
  uncertainties:{type:'array',minItems:0,maxItems:5,items:str(200)}}};
}

// A short UI review preserves the same fields/citation contract while bounding
// generation. Legacy competition reviews retain their full output contract.
export const COMPACT_REVIEW_POLICY=' Keep the whole object under 140 words. Use one short sentence per string, at most one entry per array except up to two uncertainties. Leave unsupported worked, failed, expectation_gaps, changes and axioms empty. State controller attribution and missing coverage explicitly; never claim a heuristic move was your model choice. A result is not evidence of an improved strategy.';
export function compactReviewSchema(schema){
 const copy=structuredClone(schema);
 const bound=node=>{if(node.type==='string'&&node.maxLength)node.maxLength=Math.min(node.maxLength,120);if(node.type==='array'){node.maxItems=Math.min(node.maxItems??1,1);bound(node.items);}if(node.properties)for(const [key,value] of Object.entries(node.properties)){bound(value);if(key==='uncertainties')value.maxItems=2;}};
 bound(copy);return copy;
}
function matchesReviewSchema(value,schema){
 if(schema.enum&&!schema.enum.includes(value))return false;
 if(schema.type==='string')return typeof value==='string'&&(!schema.maxLength||[...value].length<=schema.maxLength)&&(!schema.minLength||[...value].length>=schema.minLength);
 if(schema.type==='array')return Array.isArray(value)&&value.length>=(schema.minItems??0)&&value.length<=(schema.maxItems??Infinity)&&value.every(x=>matchesReviewSchema(x,schema.items));
 if(schema.type==='object')return value!==null&&typeof value==='object'&&!Array.isArray(value)&&(schema.required??[]).every(k=>Object.hasOwn(value,k))&&Object.keys(value).every(k=>schema.properties[k]&&matchesReviewSchema(value[k],schema.properties[k]));
 return false;
}

export class GameParticipant {
 constructor(configPath,runtime,{fetchImpl=globalThis.fetch,clock=()=>Date.now()}={}){
  const c=privateConfig(configPath);exact(c,['provider','providers','participant_providers','avatars','participants','approved_capsules','role_context']);
  // One default local model (`provider`) plus optional named models (`providers`) bound to admitted
  // participants or avatars (`participant_providers`); see docs/GAME_PARTICIPANT_MODELS.md.
  const named={default:c.provider,...(c.providers??{})};
  if(c.providers!==undefined&&(!c.providers||typeof c.providers!=='object'||Array.isArray(c.providers)||Object.hasOwn(c.providers,'default')))fail('game_provider_invalid');
  this.providers={};
  for(const [name,spec] of Object.entries(named)){
   if(!/^[a-z][a-z0-9-]{0,39}$/.test(name))fail('game_provider_invalid');
   exact(spec,['kind','url','model','reasoning_effort','max_tokens','explained_max_tokens','review_max_tokens']);
   const pu=new URL(spec.url);
   if(spec.kind!=='openai-compatible'||pu.protocol!=='http:'||pu.hostname!=='127.0.0.1'||typeof spec.model!=='string'||!spec.model)fail('game_provider_invalid','Only a loopback OpenAI-compatible local model is admitted.');
   if(!Number.isSafeInteger(spec.max_tokens)||spec.max_tokens<16||spec.max_tokens>1024)fail('game_provider_invalid');
   this.providers[name]={name,p:spec,explainedMax:optTokens(spec.explained_max_tokens,900,64,2048),reviewMax:optTokens(spec.review_max_tokens,2400,256,4096),
    digest:hash({kind:spec.kind,origin:pu.origin,model:spec.model,reasoning_effort:spec.reasoning_effort})};
  }
  const u=new URL(c.provider.url);
  if(!Array.isArray(c.avatars)||!c.avatars.length||c.avatars.some(a=>typeof a!=='string'))fail('game_avatars_invalid');
  if(c.participants!==undefined&&(!Array.isArray(c.participants)||c.participants.some(a=>typeof a!=='string')))fail('game_participants_invalid');
  if(c.approved_capsules!==undefined&&(!Array.isArray(c.approved_capsules)||c.approved_capsules.some(h=>!/^[a-f0-9]{64}$/.test(String(h)))))fail('game_capsules_invalid');
  this.explainedMax=optTokens(c.provider.explained_max_tokens,900,64,2048);this.reviewMax=optTokens(c.provider.review_max_tokens,2400,256,4096);
  if(c.participant_providers!==undefined){
   if(!c.participant_providers||typeof c.participant_providers!=='object'||Array.isArray(c.participant_providers))fail('game_provider_invalid');
   for(const [id,name] of Object.entries(c.participant_providers))if(!(c.avatars.includes(id)||(c.participants??[]).includes(id))||!this.providers[name])fail('game_provider_invalid','A participant model binding names an unadmitted participant or an unknown provider.');
  }
  this.config=c;this.rt=runtime;this.fetch=fetchImpl;this.clock=clock;this.active=new Map();this.requests=new GameRequests(runtime);
  this.providerDigest=hash({kind:c.provider.kind,origin:u.origin,model:c.provider.model,reasoning_effort:c.provider.reasoning_effort});
 }
 admitted(id){return this.config.avatars.includes(id)||(this.config.participants??[]).includes(id);}
 /** The local model bound to an admitted participant or avatar (the default provider otherwise). */
 providerFor(id){return this.providers[this.config.participant_providers?.[id]??'default'];}
 providerReceipt(sel){return {kind:sel.p.kind,model:sel.p.model,digest:sel.digest,name:sel.name};}
 // provider_health (docs/GAME_PARTICIPANT_MODELS.md): does each configured model endpoint answer now? A short
 // GET of its OpenAI-compatible /models list, cached 5 s; a busy model still answers. Never sends a prompt.
 async health(){const now=this.clock();if(this._health&&now-this._health.at<5000)return this._health.value;
  const value=Object.fromEntries(await Promise.all(Object.values(this.providers).map(async x=>{const ctl=new AbortController(),t=setTimeout(()=>ctl.abort(),1500);
   try{const r=await this.fetch(x.p.url.replace(/\/chat\/completions$/,'/models'),{method:'GET',redirect:'error',signal:ctl.signal});return [x.name,r.ok?{ok:true}:{ok:false,error:`http_${r.status}`}];}
   catch{return [x.name,{ok:false,error:ctl.signal.aborted?'timeout':'unreachable'}];}finally{clearTimeout(t);}})));
  this._health={at:now,value};return value;}
 status(){return {configured:true,view:PARTICIPANT_VIEW,view_digest:hash(PARTICIPANT_VIEW),provider:{kind:this.config.provider.kind,model:this.config.provider.model,digest:this.providerDigest},providers:Object.fromEntries(Object.values(this.providers).map(x=>[x.name,{kind:x.p.kind,model:x.p.model,digest:x.digest}])),participant_models:Object.fromEntries([...this.config.avatars,...(this.config.participants??[])].map(id=>{const x=this.providerFor(id);return [id,{provider:x.name,model:x.p.model,digest:x.digest}];})),avatars:this.config.avatars,participants:this.config.participants??[],active:this.active.size,consumed:this.requests.count('decision'),reviews_consumed:this.requests.count('review'),recovery:{durable_consumption:true,result_lookup:'game-result',unknown_replay:false,legacy:'recorded receipts fence replay; pre-upgrade in-flight IDs cannot be reconstructed'},
  operations:{'game-chat':{schema:'hapa.versus.playtest-chat/1',authority:'conversation only; no tools or memory',max_chars:2000},'game-decision':{schemas:[REQUEST_SCHEMA,REQUEST_SCHEMA_V2,REQUEST_SCHEMA_V3],capsules:{approved:[...(this.config.approved_capsules??[])],admission:'exact text hash on the owner\'s private approved list',max_chars:600,policy_hash_v3:hash(EXPLAINED_POLICY+CAPSULE_CLAUSE)},explanations:'v2: declared why/expect/risk per choice, a plan summary and one alternative, generated with the choice',deadline_ms_max:{v1:15000,v2:120000},max_tokens:{v1:this.config.provider.max_tokens,v2:this.explainedMax},policy_hash:{v1:hash(PARTICIPANT_POLICY),v2:hash(EXPLAINED_POLICY)}},
   'game-review':{schema:REVIEW_SCHEMA,schemas:[REVIEW_SCHEMA,REVIEW_SCHEMA_V2],policy_hash_v2:hash(REVIEW_POLICY_V2),deadline_ms_max:300000,max_tokens:this.reviewMax,evidence_bytes_max:24576,citations_max:160,policy_hash:hash(REVIEW_POLICY),authority:'none over any match; reads only the supplied evidence pack'}}};}

 /** Validate the immutable packet. Anything outside the participant view is refused, not dropped. */
 check(request){
  const v3=request?.schema===REQUEST_SCHEMA_V3;
  exact(request,v3?['schema','ref','view','decisions','capsule']:['schema','ref','view','decisions']);
  if(request.schema!==REQUEST_SCHEMA&&request.schema!==REQUEST_SCHEMA_V2&&!v3)fail('decision_schema_invalid');
  const v2=request.schema===REQUEST_SCHEMA_V2||v3,r=request.ref;
  if(v3){const c=request.capsule;exact(c,['id','revision','text','hash']);identifier(c.id);identifier(c.revision);
   if(typeof c.text!=='string'||!c.text.trim()||c.text.length>600||c.hash!==hash(c.text))fail('decision_capsule_invalid');
   if(!(this.config.approved_capsules??[]).includes(c.hash))fail('capsule_not_admitted','This strategy capsule is not on the owner\'s approved list.',403);}
  if(v2){exact(r,['run_id','match_id','session_epoch','seat','controller_binding_revision','participant_id','participant_revision','agent_instance_id','agent_config_hash','tick','phase_id','kind','request_id','choice_id','decision_state_hash','input_hash']);
   for(const k of ['run_id','match_id','controller_binding_revision','participant_id','participant_revision','agent_instance_id','phase_id','request_id'])identifier(r[k]);
   if(!/^[a-f0-9]{64}$/.test(String(r.agent_config_hash)))fail('decision_ref_invalid');}
  else{exact(r,['match_id','session_epoch','seat','controller_binding_revision','avatar_id','avatar_identity_revision','tick','phase_id','kind','request_id','choice_id','decision_state_hash','input_hash']);
   for(const k of ['match_id','controller_binding_revision','avatar_id','avatar_identity_revision','phase_id','request_id'])identifier(r[k]);}
  if(!['A','B'].includes(r.seat)||!['plan','response'].includes(r.kind)||!Number.isSafeInteger(r.tick)||!Number.isSafeInteger(r.session_epoch)||!/^[a-f0-9]{8,64}$/.test(String(r.decision_state_hash))||!/^[a-f0-9]{64}$/.test(String(r.input_hash)))fail('decision_ref_invalid');
  if(!this.admitted(v2?r.participant_id:r.avatar_id))fail('participant_avatar_not_admitted',undefined,403);
  if(!request.view||typeof request.view!=='object'||Array.isArray(request.view))fail('decision_view_invalid');
  for(const k of REFUSED_VIEW)if(Object.hasOwn(request.view,k))fail('participant_view_exceeded','The participant view carries only the game packet.',403);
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
  const v3=request?.schema===REQUEST_SCHEMA_V3,v2=request?.schema===REQUEST_SCHEMA_V2||v3;
  if(!Number.isSafeInteger(deadline_ms)||deadline_ms<100||deadline_ms>(v2?120000:15000))fail('decision_deadline_invalid');
  this.check(request);
  const rid=request.ref.request_id;
  const admission=this.requests.admit('decision',input,v2?request.ref.participant_id:request.ref.avatar_id);
  const started=this.clock(),abort=new AbortController(),timer=setTimeout(()=>abort.abort(Object.assign(new Error('deadline'),{code:'deadline'})),deadline_ms);
  this.active.set(admission.id,abort);
  const sel=this.providerFor(v2?request.ref.participant_id:request.ref.avatar_id),p=sel.p;
  const policy=v3?EXPLAINED_POLICY+CAPSULE_CLAUSE:v2?EXPLAINED_POLICY:PARTICIPANT_POLICY,schema=v2?explainedSchema(request):decisionSchema(request),maxTokens=v2?sel.explainedMax:p.max_tokens;
  const body={model:p.model,temperature:0,max_tokens:maxTokens,reasoning_effort:p.reasoning_effort,stream:false,
   messages:[{role:'system',content:policy},{role:'user',content:canonical(v3?{seat:request.ref.seat,tick:request.ref.tick,kind:request.ref.kind,strategy_capsule:{id:request.capsule.id,revision:request.capsule.revision,text:request.capsule.text},view:request.view,decisions:request.decisions}:v2?{seat:request.ref.seat,tick:request.ref.tick,kind:request.ref.kind,view:request.view,decisions:request.decisions}:{avatar:request.ref.avatar_id,seat:request.ref.seat,tick:request.ref.tick,kind:request.ref.kind,view:request.view,decisions:request.decisions})}],
   response_format:{type:'json_schema',json_schema:{name:'decision',strict:true,schema}}};
  let outcome='proposal',proposal=null,usage=null,error=null,raw=null,served=null;
  try{
   const res=await this.fetch(p.url,{method:'POST',redirect:'error',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal:abort.signal});
   if(!res.ok){outcome='provider_error';error=`http_${res.status}`;}
   else{const j=await gameResponse(res);usage=j.usage??null;raw=j.choices?.[0]?.message?.content??'';served={model:typeof j.model==='string'?j.model:null,system_fingerprint:typeof j.system_fingerprint==='string'?j.system_fingerprint:null,finish_reason:j.choices?.[0]?.finish_reason??null};
    try{proposal=JSON.parse(raw);if(v2){exact(proposal,['summary','choices','alternative']);if(!Array.isArray(proposal.choices)||proposal.choices.some(c=>!c||typeof c!=='object'||typeof c.why!=='string'))throw new Error('shape');}else exact(proposal,['choices','remark']);if(!Array.isArray(proposal.choices))throw new Error('shape');}catch{outcome='invalid_output';error='not the schema object';proposal=null;}}
  }catch(e){outcome=abort.signal.aborted?(abort.signal.reason?.code==='cancelled'?'cancelled':'deadline'):'provider_unavailable';error=e.cause?.code??e.code??e.message;}
  finally{clearTimeout(timer);this.active.delete(admission.id);}
  const base={request_id:rid,request_digest:admission.request_digest,match_id:request.ref.match_id,session_epoch:request.ref.session_epoch,seat:request.ref.seat,tick:request.ref.tick,kind:request.ref.kind,
   input_hash:request.ref.input_hash,decision_state_hash:request.ref.decision_state_hash,output_hash:raw==null?null:hash(raw),
   view_digest:hash(PARTICIPANT_VIEW),provider:this.providerReceipt(sel),model_requests:1,repair_attempts:0,
   outcome,error,deadline_ms,latency_ms:this.clock()-started,usage};
  const receipt=v2?{schema:'hapa.game-decision-receipt/v2',...base,run_id:request.ref.run_id,participant_id:request.ref.participant_id,participant_revision:request.ref.participant_revision,agent_instance_id:request.ref.agent_instance_id,agent_config_hash:request.ref.agent_config_hash,
    request_schema:request.schema,...(v3?{capsule:{id:request.capsule.id,revision:request.capsule.revision,hash:request.capsule.hash}}:{}),policy_hash:hash(policy),output_schema_hash:hash(schema),sampling:{temperature:0,max_tokens:maxTokens,reasoning_effort:p.reasoning_effort},served}
   :{schema:'hapa.game-decision-receipt/v1',...base,avatar_id:request.ref.avatar_id};
  const who=v2?request.ref.participant_id:request.ref.avatar_id;
  return this.requests.finish(admission,{proposal,receipt},{authority:`participant-game:${who}`,native:{author_kind:'model',worker:'participant-game:http/v1',profile:`participant-game:${p.model}`,profile_digest:sel.digest}});
 }

 /** Validate a completed-game review packet: bounded evidence, its own citation list, no memory. */
 checkReview(request){
  exact(request,['schema','ref','evidence','citations']);
  if(request.schema!==REVIEW_SCHEMA&&request.schema!==REVIEW_SCHEMA_V2)fail('review_schema_invalid');
  const r=request.ref;exact(r,['run_id','match_id','seat','participant_id','participant_revision','agent_instance_id','agent_config_hash','review_id','evidence_hash','verified_final_fingerprint','verified_result']);
  for(const k of ['run_id','match_id','participant_id','participant_revision','agent_instance_id','review_id'])identifier(r[k]);
  if(!['A','B'].includes(r.seat)||!/^[a-f0-9]{64}$/.test(String(r.agent_config_hash))||!/^[a-f0-9]{64}$/.test(String(r.evidence_hash))||!/^(sha256:)?[a-f0-9]{64}$/.test(String(r.verified_final_fingerprint))||typeof r.verified_result!=='string'||r.verified_result.length>40)fail('review_ref_invalid');
  if(!this.admitted(r.participant_id))fail('participant_avatar_not_admitted',undefined,403);
  if(!request.evidence||typeof request.evidence!=='object'||Array.isArray(request.evidence))fail('review_evidence_invalid');
  for(const k of REFUSED_VIEW)if(Object.hasOwn(request.evidence,k))fail('participant_view_exceeded','A review reads only the supplied evidence pack.',403);
  if(!Array.isArray(request.citations)||!request.citations.length||request.citations.length>160||request.citations.some(c=>typeof c!=='string'||!REF.test(c))||new Set(request.citations).size!==request.citations.length)fail('review_citations_invalid');
  if(hash(request.evidence)!==r.evidence_hash)fail('review_evidence_hash_mismatch',undefined,409);
  if(Buffer.byteLength(canonical(request.evidence))>24576)fail('review_evidence_limit',undefined,413);
  assertSecretFree(request);
 }

 /** One completed-game review: one model request, a strict cited schema, a journaled receipt. */
 async review(input,{templateVariables=null,ready=null,compact=false}={}){
  exact(input,['request','deadline_ms']);
  const {request,deadline_ms}=input;
  if(!Number.isSafeInteger(deadline_ms)||deadline_ms<1000||deadline_ms>300000)fail('review_deadline_invalid');
  this.checkReview(request);
  const rid=request.ref.review_id;
  const admission=this.requests.admit('review',input,request.ref.participant_id);
  const started=this.clock(),abort=new AbortController(),timer=setTimeout(()=>abort.abort(Object.assign(new Error('deadline'),{code:'deadline'})),deadline_ms);
  this.active.set(admission.id,abort);
  const v2=request.schema===REVIEW_SCHEMA_V2,sel=this.providerFor(request.ref.participant_id),p=sel.p,baseSchema=v2?reviewSchemaV2(request):reviewSchema(request),schema=compact?compactReviewSchema(baseSchema):baseSchema,policy=(v2?REVIEW_POLICY_V2:REVIEW_POLICY)+(compact?COMPACT_REVIEW_POLICY:'');
  const maxTokens=compact?Math.min(sel.reviewMax,768):sel.reviewMax;
  const effort=templateVariables?.enable_thinking===false?null:p.reasoning_effort;
  const body={model:p.model,temperature:0,max_tokens:maxTokens,...(effort?{reasoning_effort:effort}:{}),...(templateVariables?{chat_template_kwargs:templateVariables}:{}),stream:false,
   messages:[{role:'system',content:policy},{role:'user',content:canonical({seat:request.ref.seat,verified_result:request.ref.verified_result,evidence:request.evidence})}],
   response_format:{type:'json_schema',json_schema:{name:'post_mortem',strict:true,schema}}};
  let outcome='review',review=null,usage=null,error=null,raw=null,served=null,dispatched=0,readiness=null,responseShape=null;
  try{
   if(ready)readiness=await ready();dispatched=1;
   const res=await this.fetch(p.url,{method:'POST',redirect:'error',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal:abort.signal});
   if(!res.ok){outcome='provider_error';error=`http_${res.status}`;}
   else{const j=await gameResponse(res);usage=j.usage??null;raw=j.choices?.[0]?.message?.content??'';responseShape={content_bytes:typeof raw==='string'?Buffer.byteLength(raw):null,reasoning_bytes:typeof j.choices?.[0]?.message?.reasoning_content==='string'?Buffer.byteLength(j.choices[0].message.reasoning_content):null};served={model:typeof j.model==='string'?j.model:null,system_fingerprint:typeof j.system_fingerprint==='string'?j.system_fingerprint:null,finish_reason:j.choices?.[0]?.finish_reason??null};
    try{if(served.finish_reason==='length')throw new Error('incomplete');review=JSON.parse(raw);if(compact&&!matchesReviewSchema(review,schema))throw new Error('bounds');exact(review,Object.keys(schema.properties));for(const k of schema.required)if(!(k in review))throw new Error('shape');
     const cites=new Set(request.citations),refs=v2?['claims','interpretations','changes','axioms'].flatMap(k=>review[k].flatMap(x=>x.refs)):[...review.decisive_moments.map(m=>m.ref),...['worked','failed','expectation_gaps','changes','axioms'].flatMap(k=>review[k].flatMap(x=>x.refs))];
     if(refs.some(x=>!cites.has(x)))throw new Error('citation');}
    catch{outcome='invalid_output';error='not the cited schema object';review=null;}}
  }catch(e){outcome=abort.signal.aborted?(abort.signal.reason?.code==='cancelled'?'cancelled':'deadline'):'provider_unavailable';error=e.cause?.code??e.code??e.message;}
  finally{clearTimeout(timer);this.active.delete(admission.id);}
  const r=request.ref;
  const receipt={schema:'hapa.game-review-receipt/v1',review_id:rid,request_digest:admission.request_digest,run_id:r.run_id,match_id:r.match_id,seat:r.seat,participant_id:r.participant_id,participant_revision:r.participant_revision,agent_instance_id:r.agent_instance_id,agent_config_hash:r.agent_config_hash,
   evidence_hash:r.evidence_hash,verified_final_fingerprint:r.verified_final_fingerprint,citations:request.citations.length,output_hash:raw==null?null:hash(raw),view_digest:hash(PARTICIPANT_VIEW),request_schema:request.schema,policy_hash:hash(policy),output_schema_hash:hash(schema),
   provider:this.providerReceipt(sel),sampling:{temperature:0,max_tokens:maxTokens,reasoning_effort:effort},review_format:compact?'compact-v1':'full',template_variables:templateVariables,readiness,served,response_shape:responseShape,model_requests:dispatched,repair_attempts:0,outcome,error,deadline_ms,latency_ms:this.clock()-started,usage,match_authority:'none'};
  return this.requests.finish(admission,{review,receipt},{authority:`participant-game:${r.participant_id}`,native:{author_kind:'model',worker:'participant-game:http/v1',profile:`participant-game:${p.model}`,profile_digest:sel.digest}});
 }


 /** Public-demo chat is a separate bounded view; no native agent, memory or tools. */
 async chat(input){
  exact(input,['request','deadline_ms']);const {request:r,deadline_ms}=input;
  exact(r,['schema','ref','avatar','board','messages']);exact(r.ref,['request_id','participant_id','match_id']);
  for(const k of ['request_id','participant_id','match_id'])identifier(r.ref[k]);
  if(r.schema!=='hapa.versus.playtest-chat/1'||!this.admitted(r.ref.participant_id))fail('chat_not_admitted',undefined,403);
  if(!['Red','Thor','Leo'].includes(r.avatar)||!Number.isSafeInteger(deadline_ms)||deadline_ms<1000||deadline_ms>60000)fail('chat_invalid');
  if(!Array.isArray(r.messages)||!r.messages.length||r.messages.length>12||r.messages.some(m=>!m||Object.keys(m).some(k=>!['role','text'].includes(k))||!['user','assistant'].includes(m.role)||typeof m.text!=='string'||!m.text.trim()||m.text.length>2000))fail('chat_messages_invalid');
  if(!r.board||typeof r.board!=='object'||Buffer.byteLength(canonical(r))>24576)fail('chat_board_limit');assertSecretFree(r);
  const a=this.requests.admit('chat',input,r.ref.participant_id),started=this.clock(),ctl=new AbortController(),timer=setTimeout(()=>ctl.abort(),deadline_ms);this.active.set(a.id,ctl);
  const {prompt,messages}=gameChatMessages(r);
  const sel=this.providerFor(r.ref.participant_id),p=sel.p;let reply=null,outcome='reply';
  try{
   const res=await this.fetch(p.url,{method:'POST',redirect:'error',headers:{'Content-Type':'application/json'},signal:ctl.signal,body:JSON.stringify({model:p.model,temperature:0.3,max_tokens:384,reasoning_effort:'none',stream:false,messages})});
   if(!res.ok)throw Error('provider');const j=await gameResponse(res);reply=j.choices?.[0]?.message?.content;
   if(typeof reply!=='string'||!reply.trim()||reply.length>1200)throw Error('output');reply=reply.trim();assertSecretFree({reply});
  }catch{reply=null;outcome=ctl.signal.aborted?'deadline':'unavailable';}finally{clearTimeout(timer);this.active.delete(a.id);}
  return this.requests.finish(a,{reply,receipt:{schema:'hapa.game-chat-receipt/1',request_id:r.ref.request_id,request_digest:a.request_digest,match_id:r.ref.match_id,participant_id:r.ref.participant_id,model:p.model,outcome,latency_ms:this.clock()-started,match_authority:'none',avatar_id:prompt.avatar_id,prompt_revision:prompt.revision,prompt_digest:prompt.digest}},{authority:`participant-game:${r.ref.participant_id}`});
 }

 result(input){const saved=this.requests.read(input,{admitted:id=>this.admitted(id),capsules:this.config.approved_capsules??[],active:this.active});if(saved.result?.receipt.role_scope)fail('game_role_result_requires_current_scope','Use game-role-result with the original request and current role.',403);return saved;}

 cancel(input){
  exact(input,['request_id']);identifier(input.request_id);
  const requests=['decision','review','chat'].map(k=>this.active.get(this.requests.key(k,input.request_id))).filter(Boolean);
  for(const a of requests)a.abort(Object.assign(new Error('cancelled'),{code:'cancelled'}));
  return {request_id:input.request_id,cancelled:requests.length>0};
 }
}
