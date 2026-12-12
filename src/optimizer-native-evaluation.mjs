import {readFileSync} from 'node:fs';import {join} from 'node:path';
import {NativePi} from './native-pi.mjs';import {CONTEXT_POLICY} from './model-context.mjs';
import {exact,hash,identifier,text,fail} from './contract.mjs';import {assertSecretFree} from './secret-boundary.mjs';import {captureInput} from './input-capture.mjs';
const registry=JSON.parse(readFileSync(new URL('../profiles/local.json',import.meta.url),'utf8'));
export const EVALUATION_GRANTS=Object.freeze({tools:[],file_tools:false,remote_export:false});
export function evaluationBoundary({owner,mount,profile}){
 const source=registry.profiles.find(p=>p.id===profile.id);if(!source||source.manual_only||source.served_id!==profile.modelId||source.context_window!==profile.contextWindow)fail('evaluation_profile_changed');
 if(mount.fixture||owner.namespace?.namespace_id!==mount.namespace_id||owner.namespace?.owner_avatar_id!==mount.avatar_id||owner.access_policy?.digest!==mount.policy_revision||owner.access_policy.view.mode!=='author'||owner.shared_contexts?.length)fail('evaluation_owner_boundary');
 if(!Array.isArray(owner.mandatory_records)||owner.mandatory_records.length>100)fail('evaluation_mandatory_bound');
 return {profile_digest:hash(source),policy_digest:owner.access_policy.digest,grants_digest:hash(EVALUATION_GRANTS),mandatory_digest:hash({identity:mount.identity,actor_instance:mount.actor_instance,policy:CONTEXT_POLICY,records:owner.mandatory_records.map(r=>({id:r.record_id,digest:r.digest,sequence:r.sequence})).sort((a,b)=>a.id.localeCompare(b.id))}),source_watermark:hash(owner.source_watermark)};
}

// Host-owned tools-disabled callback for FrozenOptimizerEvaluator. It never sees
// an expected answer, evaluator oracle or model-supplied authority. No automatic
// workflow/scheduler/HTTP enablement follows from constructing this adapter.
export class NativeEvaluationRunner {
 constructor({runtime,owner,compiler,mount,profile,boundary,reservationId,authorize,timeoutMs=14000,workerFactory=options=>new NativePi(join(runtime.j.root,'optimizer-native'),options)}){
  exact(profile,['id','baseUrl','modelId','contextWindow','maxTokens']);const source=registry.profiles.find(p=>p.id===profile.id);
  if(!source||source.manual_only||source.served_id!==profile.modelId||source.context_window!==profile.contextWindow||!Number.isSafeInteger(profile.maxTokens)||profile.maxTokens<1||profile.maxTokens>source.output_reserve)fail('evaluation_profile_binding');
  const u=new URL(profile.baseUrl);if(u.protocol!=='http:'||u.hostname!=='127.0.0.1'||!u.port||u.pathname!=='/v1'||u.username||u.password||u.search||u.hash)fail('evaluation_loopback_required');
  if(!Number.isSafeInteger(timeoutMs)||timeoutMs<100||timeoutMs>30000||typeof authorize!=='function')fail('evaluation_host_binding');
  exact(boundary,['profile_digest','policy_digest','grants_digest','mandatory_digest','source_watermark']);if(Object.keys(boundary).length!==5||Object.values(boundary).some(v=>typeof v!=='string'||!/^[a-f0-9]{64}$/.test(v))||boundary.profile_digest!==hash(source)||boundary.grants_digest!==hash(EVALUATION_GRANTS))fail('evaluation_boundary_binding');
  identifier(reservationId);if(mount.fixture)fail('evaluation_real_mount_required');
  this.rt=runtime;this.j=runtime.j;this.owner=owner;this.compiler=compiler;this.mount=structuredClone(mount);this.profile=structuredClone(profile);this.boundary=structuredClone(boundary);this.reservationId=reservationId;this.authorize=authorize;this.timeoutMs=timeoutMs;this.active=null;this.closed=false;
  this.worker=workerFactory({authorize:(run,action)=>this.guard(run,action),emit:(run,type,payload)=>this.capture(run,type,payload),timeoutMs});
 }
 charge(bytes=32768,events=0){this.j.capacity({reservationId:this.reservationId,bytes,events,control:true});}
 capture(run,type,payload){
  const a=this.active;if(!a||a.run!==run)fail('evaluation_capture_without_call');assertSecretFree(payload);const bytes=Buffer.byteLength(JSON.stringify(payload));if(bytes>98304||a.events>=24)fail('evaluation_capture_bound');if(type==='model_request'&&++a.modelCalls>1)fail('evaluation_model_call_bound');
  this.j.transaction(()=>{this.charge(bytes*3+16384,1);this.rt.event('optimizer_native_'+type,{evaluation_call_id:a.id,case_id:a.caseId,origin:'optimizer',automatic_trigger_eligible:false,...payload},{mount:this.mount,turn:{id:a.id,run_id:run},authority:'host-frozen independent evaluation; no effects',native:{profile:this.profile.id,profile_digest:this.boundary.profile_digest,session_id:payload.native_session_id??null,author_kind:type==='message_end'&&payload.message?.role==='assistant'?'model':'host'}});});a.events++;
 }
 async guard(run,action){
  const a=this.active;if(!a||a.run!==run||a.signal.aborted||this.closed||Date.now()>=a.deadline||!await this.authorize(run,action))return false;
  const page=await this.owner.page(0,1);return !a.signal.aborted&&!this.closed&&page.access_policy.digest===this.boundary.policy_digest&&hash(page.source_watermark)===this.boundary.source_watermark;
 }
 async runCase(input,{signal,call_id}){
  exact(input,['id','request','source_refs','settings']);identifier(input.id);identifier(call_id);text(input.request,'evaluation_request',8000);exact(input.settings,['selection_limit','retrieval_limit']);
  if(Object.keys(input.settings).length!==2||Object.values(input.settings).some(n=>!Number.isSafeInteger(n)||n<1||n>50)||!Array.isArray(input.source_refs)||!input.source_refs.length||input.source_refs.length>50||input.source_refs.some(x=>typeof x!=='string'||x.length>160))fail('evaluation_case_bound');assertSecretFree(input);
  if(this.active||this.closed)fail('evaluation_runner_unavailable');
  const digest=hash({input,mount:this.mount,profile:this.profile,boundary:this.boundary}),prior=this.j.get('native-evaluation-call',call_id);
  if(prior){if(prior.digest!==digest)fail('evaluation_call_conflict');if(prior.state==='complete'){if(signal.aborted||!await this.authorize(prior.run_id,'inspect'))fail('evaluation_cancelled');const page=await this.owner.page(0,1);if(page.access_policy.digest!==this.boundary.policy_digest||hash(page.source_watermark)!==this.boundary.source_watermark)fail('evaluation_owner_changed');return structuredClone(prior.observed);}fail('evaluation_call_outcome_held','Retained incomplete/failed native call cannot be replayed.',409);}
  if(signal.aborted)fail('evaluation_cancelled');
  const run='eval-'+hash(call_id),started=Date.now(),deadline=started+this.timeoutMs,record={id:call_id,case_id:input.id,run_id:run,digest,state:'intent',started_at:started,usage:null};
  this.j.transaction(()=>{this.charge();this.j.put('native-evaluation-call',record);});
  const stop=()=>this.worker.stop(run);this.active={id:call_id,caseId:input.id,run,signal,deadline,events:0,modelCalls:0};signal.addEventListener('abort',stop,{once:true});
  const cancelled=()=>{if(signal.aborted||this.closed||Date.now()>=deadline)fail('evaluation_cancelled');};
  try{
   cancelled();if(!await this.authorize(run,'prepare'))fail('evaluation_foreground_waiting');
   const owner=await this.owner.context(input.request,input.settings.retrieval_limit);cancelled();
   if(hash(evaluationBoundary({owner,mount:this.mount,profile:this.profile}))!==hash(this.boundary))fail('evaluation_boundary_changed');
   const selection={settings:input.settings,job_id:'evaluation-'+hash(this.boundary),candidate_id:hash(input.settings),revision:0,configuration_digest:hash(input.settings),stage:'canary'};
   const context=await this.compiler.compile({mount:this.mount,owner,request:input.request,profileId:this.profile.id,selection});cancelled();
   if(Buffer.byteLength(JSON.stringify(context))>131072)fail('evaluation_context_capture_bound');
   if(context.profile_digest!==this.boundary.profile_digest||context.policy_digest!==this.boundary.policy_digest||hash(context.source_watermark)!==this.boundary.source_watermark||context.shared_sources?.length)fail('evaluation_compiler_boundary');
   captureInput((type,payload)=>this.capture(run,type,payload),'context_compiled',context,{maxBytes:131072});
   const remaining=deadline-Date.now()-250;if(remaining<100)fail('evaluation_dispatch_lease_insufficient');
   record.state='dispatched';record.dispatch_started=true;this.j.transaction(()=>{this.charge();this.j.put('native-evaluation-call',record);});
   const result=await this.worker.run({runId:run,profile:this.profile,context,timeoutMs:remaining});
   record.usage=result.usage??null;record.result_digest=hash(result);record.native_state=result.state;record.backend_quiescence=result.backend_quiescence??'unverified';record.finished_at=Date.now();
   this.capture(run,'evaluation_receipt',{state:result.state,reason:result.reason??null,usage:record.usage,usage_status:record.usage?'reported':'unknown-reserved',result_digest:record.result_digest,backend_quiescence:record.backend_quiescence});
   cancelled();if(result.state!=='worker-finished'||result.backend_quiescence!=='response completed')fail('evaluation_native_unsettled');if(result.turns!==1||this.active.modelCalls!==1)fail('evaluation_model_call_bound');
   if(!await this.guard(run,'result'))fail('evaluation_owner_changed');
   if(typeof result.body!=='string'||Buffer.byteLength(result.body)>16384||![result.usage?.input,result.usage?.output].every(v=>Number.isSafeInteger(v)&&v>=0))fail('evaluation_usage_or_output_unknown');
   const observed={output:result.body,context:{...this.boundary,record_ids:context.dependencies.map(d=>d.id)},call_receipts:[{id:run,input_tokens:result.usage.input,output_tokens:result.usage.output,cached_tokens:Number.isSafeInteger(result.usage.cacheRead)&&result.usage.cacheRead>=0?result.usage.cacheRead:null,usage_status:'reported'}],model_calls:1,backend_quiescence:'response completed'};
   assertSecretFree(observed);record.state='complete';record.observed=observed;
   this.j.transaction(()=>{this.charge(65536);this.j.put('native-evaluation-call',record);});return structuredClone(observed);
  }catch(error){record.state='held';record.reason=error.code??'evaluation_failed';record.finished_at??=Date.now();this.j.transaction(()=>{this.charge();this.j.put('native-evaluation-call',record);});throw error;
  }finally{signal.removeEventListener('abort',stop);this.active=null;}
 }
 async close(){this.closed=true;if(this.active)this.worker.stop(this.active.run);await this.worker.close();}
}
