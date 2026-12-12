import {readFileSync,openSync,closeSync,fstatSync,constants} from 'node:fs';import {join} from 'node:path';
import {NativePi,inspectNativeSource} from './native-pi.mjs';import {exact,identifier,text,hash,id,fail} from './contract.mjs';
import {assertSecretFree} from './secret-boundary.mjs';
import {routeTurn} from './routing.mjs';
import {captureInput} from './input-capture.mjs';
import {recoverNativeReceipt} from './native-effects.mjs';
import {ModelStatus} from './model-status.mjs';
const settled=new Set(['answered','worker-finished','failed','stopped','outcome-unknown','held']);

export class Conversation {
 constructor(runtime,avatarOwner,modelContext,configPath){
  this.rt=runtime;this.owner=avatarOwner;this.compiler=modelContext;this.active=null;this.closed=false;
  const fd=openSync(configPath,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
  try{const st=fstatSync(fd);if(!st.isFile()||st.size>8192||(st.mode&0o077)||st.uid!==process.getuid())fail('private_native_config_required');this.config=JSON.parse(readFileSync(fd,'utf8'));}finally{closeSync(fd);}
  exact(this.config,['profiles','worker','routing']);
  if(this.config.routing){exact(this.config.routing,['default_profile','retrieval_profile','deep_profile']);for(const profile of Object.values(this.config.routing))if(!this.config.profiles[profile])fail('route_profile_unavailable');}
  const manifest=JSON.parse(readFileSync(new URL('../profiles/local.json',import.meta.url),'utf8'));
  this.profileDigests=new Map(manifest.profiles.map(p=>[p.id,hash(p)]));
  this.manualProfiles=new Set(manifest.profiles.filter(p=>p.manual_only===true).map(p=>p.id));
  for(const [pid,p] of Object.entries(this.config.profiles)){
   exact(p,['id','baseUrl','modelId','contextWindow','maxTokens']);const source=manifest.profiles.find(v=>v.id===pid);
   if(this.manualProfiles.has(pid)&&(Object.values(this.config.routing??{}).includes(pid)||this.config.worker?.profile_id===pid))
    fail('manual_conversation_only');
   if(!source||pid!==p.id||p.modelId!==source.served_id||p.contextWindow!==source.context_window||!Number.isSafeInteger(p.maxTokens)||p.maxTokens<1||p.maxTokens>source.output_reserve)fail('native_profile_binding_mismatch');
  }
  if(this.config.worker){exact(this.config.worker,['profile_id','skill_ids','source','timeout_ms']);if(!this.config.profiles[this.config.worker.profile_id]||!Array.isArray(this.config.worker.skill_ids)||!this.config.worker.skill_ids.length)fail('native_worker_binding');exact(this.config.worker.source,['id','path','sha256']);if(this.config.worker.timeout_ms!==undefined&&(!Number.isSafeInteger(this.config.worker.timeout_ms)||this.config.worker.timeout_ms<100||this.config.worker.timeout_ms>900000))fail('native_timeout_invalid');}
  this.worker=new NativePi(join(runtime.j.root,'native'),{authorize:(run,action)=>this.authorize(run,action),emit:(run,type,payload)=>this.capture(run,type,payload),measureWire:args=>this.compiler.measure(args)});
  this.rt.j.transaction(()=>{for(const turn of this.rt.j.all('chat-turn'))if(['compiling','running','stopping'].includes(turn.state)){turn.state='outcome-unknown';turn.reason='supervisor_interrupted; native checkpoint retained, no blind replay';this.rt.j.put('chat-turn',turn);this.event(turn,'conversation_recovery_hold',{reason:turn.reason});}});
  this.rt.j.transaction(()=>{for(const command of this.rt.j.all('native-control'))if(command.state==='queued'){command.state='outcome-unknown';command.reason='supervisor_interrupted; do not repeat native queue submission';this.rt.j.put('native-control',command);}});
 }
 event(turn,type,payload,native=null){const mount=this.rt.mount(turn.mount_id);return this.rt.event(type,payload,{mount,turn,authority:`owner-policy:${mount.policy_revision}`,native});}
 inspect(turnId){identifier(turnId);const t=this.rt.j.get('chat-turn',turnId);if(!t)fail('conversation_turn_not_found',undefined,404);return t;}
 fileGrant(){
  const {avatarId,namespaceId,principalId}=this.owner.config;
  return hash({avatarId,namespaceId,principalId,worker:this.config.worker});
 }
 verifyEffectIntent(turn,effect){
  const rows=this.rt.j.db.prepare(`SELECT json_extract(body,'$.type') AS type,json_extract(body,'$.payload') AS payload FROM events
   WHERE json_extract(body,'$.type') IN ('pi_tool_intent','pi_tool_effect_prepared','pi_tool_receipt')
   AND json_extract(body,'$.provenance.turn_id')=? AND json_extract(body,'$.provenance.run_id')=?
   AND json_extract(body,'$.payload.operation_id')=? ORDER BY seq LIMIT 4`)
   .all(turn.id,turn.run_id,effect.operation_id);
  const pin=rows[0]?.type==='pi_tool_intent'&&JSON.parse(rows[0].payload);
  if(pin?.tool!=='write_result'||pin.content_digest!==effect.content_digest||pin.effect_intent_digest!==effect.intent_digest||
     rows[1]?.type!=='pi_tool_effect_prepared'||JSON.parse(rows[1].payload).content_digest!==effect.content_digest)
   fail('native_effect_intent_unverified',undefined,409);
  if(rows.length===2)return Boolean(turn.file_grant_digest)&&!turn.receipt_recovery;
  if(rows.length!==3||rows[2].type!=='pi_tool_receipt'||hash(JSON.parse(rows[2].payload))!==hash(effect.receipt))
   fail('native_effect_conflict',undefined,409);
  return false;
 }
 async reconcileEffects(input){
  input=structuredClone(input);
  exact(input,['turn_id','request_id','recover_operation_id','expected_intent_digest']);identifier(input.request_id);
  const recover='recover_operation_id' in input||'expected_intent_digest' in input;
  if(recover&&![input.recover_operation_id,input.expected_intent_digest].every(v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v)))
   fail('native_recovery_pin_required');
  const turn=this.inspect(input.turn_id);
  if(turn.kind!=='worker'||!['outcome-unknown','held','failed','stopped'].includes(turn.state))fail('native_reconciliation_state',undefined,409);
  if(this.active||this.rt.j.all('chat-turn').some(t=>!settled.has(t.state)))fail('native_busy',undefined,409);
  const mount=this.rt.mount(turn.mount_id);
  if(!turn.policy_digest||mount.fixture||mount.avatar_id!==this.owner.config.avatarId||mount.policy_revision!==turn.policy_digest||
    (this.owner.config.namespaceId&&this.owner.config.namespaceId!==mount.namespace_id)||
    ((recover||turn.file_grant_digest)&&turn.file_grant_digest!==this.fileGrant()))fail('artifact_authority_changed',undefined,403);
  const current=await this.owner.page(0,1);
  if(current.access_policy.digest!==turn.policy_digest||hash(current.source_watermark)!==hash(turn.source_watermark??turn.owner_revision))fail('artifact_authority_changed',undefined,403);
  for(const source of turn.shared_sources??[]){const page=await this.owner.sharedPage(source.namespace_id,0,1);if(page.access_policy.digest!==source.policy_digest||hash(page.source_watermark)!==hash(source.source_watermark))fail('artifact_authority_changed',undefined,403);}
  if(this.closed||this.active||this.rt.j.all('chat-turn').some(t=>!settled.has(t.state))||hash(this.inspect(turn.id))!==hash(turn))
   fail('native_busy',undefined,409);
  let effects=this.worker.inspectEffects(turn.run_id);
  const recoverable=effects.filter(e=>e.body!==null&&this.verifyEffectIntent(turn,e));
  const target=effects.find(e=>e.operation_id===input.recover_operation_id);
  if(recover&&(!target||target.body===null||target.intent_digest!==input.expected_intent_digest))
   fail('native_recovery_mismatch',undefined,409);
  const receipt=this.rt.j.transaction(()=>this.rt.j.once(input.request_id,hash({operation:'native-reconcile',...input}),()=>{
   this.rt.j.capacity({control:true,events:1,bytes:32768});
   if(recover){
    if(turn.receipt_recovery)return turn.receipt_recovery;
    // A prior attempt can have linked the file receipt just before a crash
    // rolled back this transaction. Never replace a recorded Pi receipt.
    if(!recoverable.includes(target))fail('native_receipt_not_missing',undefined,409);
    recoverNativeReceipt(this.worker.root,turn.run_id,target);
    effects=this.worker.inspectEffects(turn.run_id);
    const checked=effects.find(e=>e.operation_id===target.operation_id);
    if(checked?.state!=='committed'||checked.intent_digest!==target.intent_digest)fail('native_effect_conflict',undefined,409);
   }
   const metadata=effects.map(({body,...effect})=>effect);
   const observation={turn_id:turn.id,run_id:turn.run_id,effects:metadata,observation_digest:hash(metadata),backend_quiescence:'unverified',resume_allowed:false,state:turn.state,observed_at:Date.now()};
   if(recover){
    observation.recovered_operation_id=target.operation_id;
    turn.receipt_recovery=observation;
   }
   turn.effect_reconciliation=observation;
   this.rt.j.put('chat-turn',turn);this.event(turn,recover?'native_effect_receipt_recovered':'native_effects_reconciled',observation);return observation;
  }));
  if(receipt.observation_digest!==hash(effects.map(({body,...effect})=>effect))||
     (recover&&receipt.recovered_operation_id!==input.recover_operation_id))fail('native_effect_observation_changed',undefined,409);
  return {...receipt,effects,recoverable_operation_id:recover?null:recoverable[0]?.operation_id??null,
   semantic_acceptance:'not_evaluated',notice:'Artifact facts only. No model dispatch, tool replay, completion or backend-quiescence claim.'};
 }
 async readArtifact(input){exact(input,['turn_id']);const turn=this.inspect(input.turn_id);if(turn.kind!=='worker'||turn.state!=='worker-finished')fail('native_artifact_unavailable',undefined,409);
  if(this.active)fail('owner_busy',undefined,503);const current=await this.owner.page(0,1);
  if(current.access_policy.digest!==turn.policy_digest||hash(current.source_watermark)!==hash(turn.source_watermark??turn.owner_revision))fail('artifact_authority_changed',undefined,403);
  for(const source of turn.shared_sources??[]){const page=await this.owner.sharedPage(source.namespace_id,0,1);if(page.access_policy.digest!==source.policy_digest||hash(page.source_watermark)!==hash(source.source_watermark))fail('artifact_authority_changed',undefined,403);}
  const result=this.worker.readArtifact(turn.run_id);if(result.digest!==turn.verification?.actual_digest)fail('native_artifact_changed',undefined,409);return {...result,semantic_acceptance:'not_evaluated'};
 }
 admit(input,kind='chat'){
  assertSecretFree(input);
  exact(input,['request_id','mount_id','conversation_id','profile_id','text','correction','shared_namespace_ids','intent']);identifier(input.request_id);text(input.text,'text',8000);if(input.correction!==undefined)text(input.correction,'correction',8000);
  if(input.shared_namespace_ids!==undefined&&(!Array.isArray(input.shared_namespace_ids)||input.shared_namespace_ids.length>2||new Set(input.shared_namespace_ids).size!==input.shared_namespace_ids.length))fail('shared_namespace_selection_invalid');input.shared_namespace_ids?.forEach(identifier);
  if(kind==='worker'){if(!this.config.worker)fail('native_worker_unavailable',undefined,503);if(input.conversation_id)fail('worker_conversation_not_supported');}
  return this.rt.j.transaction(()=>this.rt.j.once(input.request_id,hash({operation:kind,...input}),()=>{
   if(kind==='worker')inspectNativeSource(this.config.worker.source);
   const route=routeTurn({input,kind,config:this.config});
   const mount=this.rt.mount(input.mount_id);if(mount.fixture||mount.avatar_id!==this.owner.config.avatarId)fail('real_owner_mount_required');
   const cid=input.conversation_id??id('red-conversation');identifier(cid);let conversation=this.rt.j.get('red-conversation',cid);
   if(conversation&&conversation.mount_id!==mount.id)fail('conversation_mount_conflict',undefined,409);
   if(this.rt.j.all('chat-turn').some(t=>t.conversation_id===cid&&!settled.has(t.state)))fail('conversation_busy',undefined,409);
   if(this.rt.j.all('chat-turn').filter(t=>!settled.has(t.state)).length>=8)fail('conversation_queue_full',undefined,503);
   this.rt.j.capacity({events:100,bytes:2097152});
   conversation??={id:cid,kind,mount_id:mount.id,avatar_id:mount.avatar_id,created_at:Date.now()};if((conversation.kind??'chat')!==kind)fail('conversation_kind_conflict');this.rt.j.put('red-conversation',conversation);
   const turn={id:id('chat-turn'),run_id:id('pi-run'),kind,generation:1,conversation_id:cid,mount_id:mount.id,profile_id:route.profile_id,route,input:input.text,...(input.shared_namespace_ids?.length?{shared_namespace_ids:input.shared_namespace_ids}:{}),correction:input.correction??null,state:'queued',created_at:Date.now(),attempts:0};
   turn.trace_source=this.owner.config.integration==='live-owner'?'journal':'fixture';
   turn.trace_profile_digest=this.profileDigests.get(turn.profile_id);
   this.rt.j.reserve(turn.id,{bytes:32*1024*1024,events:160});turn.reservation_id=turn.id;this.rt.j.put('chat-turn',turn);const seq=this.event(turn,'conversation_admitted',{text:input.text,correction:turn.correction,profile:turn.profile_id,conversation_id:cid,route,durable:true,canonical_sync:'pending'});
   return {turn_id:turn.id,conversation_id:cid,state:'queued',route,admission_sequence:seq,canonical_sync:'pending',fixture:false,qualification:'experimental; not F01 or human accepted'};
  }));
 }
 stop(input){exact(input,['turn_id','request_id']);identifier(input.request_id);return this.rt.j.transaction(()=>this.rt.j.once(input.request_id,hash({operation:'chat-stop',...input}),()=>{
  const turn=this.inspect(input.turn_id);if(settled.has(turn.state))return {turn_id:turn.id,state:turn.state};
  this.rt.j.capacity({control:true});turn.stop_requested=true;turn.state=this.active?.turnId===turn.id?'stopping':'stopped';this.rt.j.put('chat-turn',turn);this.event(turn,'conversation_stop_fence',{state:turn.state});this.worker.stop(turn.run_id);if(turn.state==='stopped'&&turn.reservation_id)this.rt.j.release(turn.reservation_id);return {turn_id:turn.id,state:turn.state,dispatch_fenced:true};
 }));}
 resume(input){
  assertSecretFree(input);
  exact(input,['request_id','turn_id','text']);identifier(input.request_id);text(input.text,'text',8000);
  return this.rt.j.transaction(()=>this.rt.j.once(input.request_id,hash({operation:'native-resume',...input}),()=>{
   const parent=this.inspect(input.turn_id);
   if(parent.kind!=='worker'||!['stopped','failed'].includes(parent.state)||!parent.native_checkpoint||!parent.resume_binding)fail('native_resume_state_unqualified',undefined,409);
   if(parent.resume_successor)fail('native_resume_already_admitted',undefined,409);
   if(this.rt.j.all('chat-turn').some(t=>t.conversation_id===parent.conversation_id&&!settled.has(t.state)))fail('conversation_busy',undefined,409);
   if(this.rt.j.all('chat-turn').filter(t=>!settled.has(t.state)).length>=8)fail('conversation_queue_full',undefined,503);
   this.rt.j.capacity({events:100,bytes:2097152});
   const turn={id:id('chat-turn'),run_id:id('pi-run'),kind:'worker',generation:(parent.generation??1)+1,conversation_id:parent.conversation_id,mount_id:parent.mount_id,profile_id:parent.profile_id,input:parent.input,...(parent.shared_namespace_ids?{shared_namespace_ids:parent.shared_namespace_ids}:{}),correction:parent.correction,state:'queued',created_at:Date.now(),attempts:0,resume_parent:parent.id,resume_instruction:input.text};
   turn.trace_source=this.owner.config.integration==='live-owner'?'journal':'fixture';
   turn.trace_profile_digest=this.profileDigests.get(turn.profile_id);
   this.rt.j.reserve(turn.id,{bytes:32*1024*1024,events:160});turn.reservation_id=turn.id;parent.resume_successor=turn.id;this.rt.j.put('chat-turn',parent);this.rt.j.put('chat-turn',turn);
   const seq=this.event(turn,'native_resume_admitted',{parent_turn_id:parent.id,parent_run_id:parent.run_id,instruction:input.text,generation:turn.generation,canonical_sync:'pending'});
   return {turn_id:turn.id,parent_turn_id:parent.id,conversation_id:turn.conversation_id,state:turn.state,admission_sequence:seq,canonical_sync:'pending',fixture:false};
  }));
 }
 async steer(input){
  assertSecretFree(input);
  exact(input,['turn_id','request_id','expected_generation','text']);identifier(input.request_id);text(input.text,'text',8000);let fresh=false;
  const receipt=this.rt.j.transaction(()=>this.rt.j.once(input.request_id,hash({operation:'native-steer',...input}),()=>{
   const turn=this.inspect(input.turn_id);if(turn.kind!=='worker'||turn.state!=='running'||!this.worker.canSteer(turn.run_id))fail('native_steer_unavailable',undefined,409);
   if(input.expected_generation!==(turn.generation??1))fail('generation_conflict',undefined,409);
   this.rt.j.capacity({control:true,events:2,bytes:32768});const command={id:id('native-control'),turn_id:turn.id,generation:(turn.generation??1)+1,text:input.text,state:'queued'};
   turn.generation=command.generation;turn.guidance={command_id:command.id,text:input.text,delivery:'queued'};this.rt.j.put('chat-turn',turn);this.rt.j.put('native-control',command);
   this.event(turn,'native_steer_intent',{command_id:command.id,generation:command.generation,text:input.text});fresh=true;return {turn_id:turn.id,command_id:command.id,generation:command.generation,durable:true};
  }));
  if(fresh){const turn=this.inspect(receipt.turn_id),command=this.rt.j.get('native-control',receipt.command_id);try{
    await this.worker.steer(turn.run_id,command.text,command.generation);command.state='native-queued';
   }catch(error){command.state='outcome-unknown';command.reason=error.code??'native_steer_delivery_unknown';this.worker.stop(turn.run_id);}
   this.rt.j.transaction(()=>{this.rt.j.put('native-control',command);const current=this.inspect(turn.id);current.guidance.delivery=command.state;this.rt.j.put('chat-turn',current);this.event(current,'native_steer_delivery',{command_id:command.id,generation:command.generation,state:command.state,reason:command.reason??null});});
  }
  return {...receipt,delivery:this.rt.j.get('native-control',receipt.command_id).state};
 }
 async checkManual(turn){
  const profile=this.config.profiles[turn.profile_id];
  if(!profile||turn.kind!=='chat'||turn.route?.mode!=='explicit-profile'||turn.route.profile_id!==profile.id)
   fail('manual_conversation_only');
  // One fresh identity check on this bound loopback origin. No pressure
  // process, cached operator snapshot, model text, loading or fallback.
  const probe=new ModelStatus([profile],{pressure:{read:async()=>null,close:async()=>{}}});
  try{
   const [row]=(await probe.refresh()).profiles;
   if(row.residency!=='loaded'||row.context_compatible!==true)fail('manual_model_unavailable',undefined,503);
  }finally{await probe.close();}
 }
 async authorize(runId,action){
  const turn=this.rt.j.all('chat-turn').find(t=>t.run_id===runId);
  if(this.closed||!turn||turn.stop_requested||!this.active?.context)return false;
  // The endpoint may change while Pi builds its request. Recheck at the
  // actual forwarding boundary, which also checks the current owner grant.
  if(action==='model_transport'&&this.manualProfiles.has(turn.profile_id))await this.checkManual(turn);
  try{const current=await this.owner.page(0,1);if(current.access_policy.digest!==this.active.context.policy_digest||hash(current.source_watermark)!==hash(this.active.context.source_watermark))return false;for(const source of this.active.context.shared_sources??[]){const page=await this.owner.sharedPage(source.namespace_id,0,1);if(page.access_policy.digest!==source.policy_digest||hash(page.source_watermark)!==hash(source.source_watermark))return false;}return true;}catch{return false;}
 }
 capture(runId,type,payload){
  const turn=this.rt.j.all('chat-turn').find(t=>t.run_id===runId);if(!turn)fail('native_turn_missing');
  this.rt.j.transaction(()=>{this.rt.j.capacity({control:true,events:1,bytes:131072,reservationId:turn.reservation_id??null});this.event(turn,`pi_${type}`,payload,{profile:turn.profile_id,profile_digest:this.active?.context?.profile_digest??null,session_id:payload.native_session_id??null,author_kind:type==='message_end'&&payload.message?.role==='assistant'?'model':'host'});});
 }
 async tick(){
  if(this.active||this.closed)return;
  const turn=this.rt.j.all('chat-turn').find(t=>t.state==='queued');if(!turn)return;
  this.active={turnId:turn.id,context:null};
  try{
   this.rt.j.transaction(()=>{turn.state='compiling';turn.attempts++;this.rt.j.put('chat-turn',turn);this.event(turn,'conversation_context_started',{profile:turn.profile_id});});
   const mount=this.rt.mount(turn.mount_id),selection=await this.selectionProvider?.(mount.id,turn.id)??null,owner=await this.owner.context(turn.input,selection?.settings.retrieval_limit??50,turn.shared_namespace_ids??[]);
   const previous=this.rt.j.all('chat-turn').filter(t=>t.conversation_id===turn.conversation_id&&t.id!==turn.id&&t.state==='answered');
   // Retain the complete current conversation or refuse its mandatory budget.
   // A semantic compactor must be separately qualified; never silently crop it.
   const history=previous.map(t=>({turn_id:t.id,user:t.input,assistant:t.response,producer_profile:t.profile_id,correction:t.correction,verification:'model-generated; not independently fact-checked'}));
   const fileTools=turn.kind==='worker',toolGrants=fileTools?['read_source: exactly the host-pinned source','write_result: create result.txt once, at most 16384 bytes, in this isolated run','read_result: read that run artifact']:[];
   const context=await this.compiler.compile({mount,owner,request:turn.input,profileId:turn.profile_id,correction:turn.correction,history,selection,skillIds:fileTools?this.config.worker.skill_ids:[],toolGrants});this.active.context=context;
   if(this.manualProfiles.has(turn.profile_id)&&!this.closed&&!this.inspect(turn.id).stop_requested)
    await this.checkManual(turn);
   if(turn.resume_parent){const parent=this.inspect(turn.resume_parent);if(parent.policy_digest!==context.policy_digest||hash(parent.owner_revision)!==hash(context.owner_revision)||parent.context_digest!==context.messages_digest)fail('native_resume_context_changed',undefined,409);}
   let current=this.inspect(turn.id);if(current.stop_requested){this.finish(current,{state:'stopped',reason:'stopped_before_dispatch'});return;}
   // Keep the exact effective context once, including source dependencies and
   // tokenizer/profile pins. Later wire receipts reference its message digest;
   // a digest alone would not preserve the actual model input for audit.
   this.rt.j.transaction(()=>{this.rt.j.capacity({control:true,events:12,bytes:1048576,reservationId:current.reservation_id??null});captureInput((type,payload)=>this.event(current,type,payload),'conversation_context_compiled',context);});
   this.rt.j.transaction(()=>{current.state='running';current.context_digest=context.messages_digest;current.owner_revision=context.owner_revision;current.source_watermark=context.source_watermark;current.policy_digest=context.policy_digest;current.shared_sources=context.shared_sources??[];if(fileTools)current.file_grant_digest=this.fileGrant();this.rt.j.put('chat-turn',current);this.event(current,'conversation_dispatch_intent',{run_id:current.run_id,profile:current.profile_id,context_digest:context.messages_digest,input_tokens:context.input_tokens,tool_grants:toolGrants});});
   const result=await this.worker.run({runId:current.run_id,generation:current.generation??1,...(current.resume_parent?{resumeFrom:this.inspect(current.resume_parent).run_id,resumeInstruction:current.resume_instruction}:{}),context,profile:this.config.profiles[current.profile_id],fileTools,...(fileTools?{source:this.config.worker.source,timeoutMs:this.config.worker.timeout_ms??120000}:{})});
   this.finish(this.inspect(turn.id),result);
  }catch(e){this.finish(this.inspect(turn.id),{state:e.code==='native_outcome_unknown'?'outcome-unknown':'failed',reason:e.code??'conversation_failed'});}
  finally{this.active=null;}
 }
 pump(){if(!this.pending&&!this.closed)this.pending=this.tick().finally(()=>{this.pending=null;});return this.pending;}
 finish(turn,result){
  this.rt.j.transaction(()=>{
   this.rt.j.capacity({control:true});
   turn.state=turn.stop_requested?'stopped':result.state==='worker-finished'&&turn.kind==='worker'?'worker-finished':result.state==='worker-finished'&&result.body?'answered':result.state==='worker-finished'?'failed':result.state;
   turn.reason=result.reason??null;turn.native_session_id=result.native_session_id??null;turn.native_checkpoint=result.native_checkpoint??null;turn.finished_at=Date.now();turn.usage=result.usage??null;turn.usage_status=result.usage_status??'unknown';turn.known_usage=result.known_usage??null;turn.usage_calls=result.usage_calls??null;turn.verification=result.verification??null;
   turn.native_capture=result.capture??null;turn.capture_completeness=result.capture_completeness??null;turn.resume_binding=result.resume_binding??null;turn.run_consumption=result.run_consumption??null;turn.native_resume=result.native_resume??null;
   turn.backend_quiescence=result.backend_quiescence??'unverified';turn.execution_timeout_ms=result.execution_timeout_ms??null;
   if(['answered','worker-finished'].includes(turn.state))turn.response=result.body;
   this.rt.j.put('chat-turn',turn);
   if(turn.reservation_id)this.rt.j.release(turn.reservation_id);
   this.event(turn,turn.state==='answered'?'conversation_answered':'conversation_settled',{turn_id:turn.id,conversation_id:turn.conversation_id,state:turn.state,body:turn.response??null,reason:turn.reason,content_acceptance:'not independently evaluated',canonical_sync:'pending'},{profile:turn.profile_id,profile_digest:this.active?.context?.profile_digest??null,session_id:turn.native_session_id,author_kind:turn.state==='answered'?'model':'host'});
  });
 }
 async close(){this.closed=true;await this.worker.close();await this.pending;}
}
