import {readFileSync,openSync,closeSync,fstatSync,constants} from 'node:fs';import {join} from 'node:path';
import {NativePi} from './native-pi.mjs';import {exact,identifier,text,hash,id,fail} from './contract.mjs';
const settled=new Set(['answered','failed','stopped','outcome-unknown','held']);

export class Conversation {
 constructor(runtime,avatarOwner,modelContext,configPath){
  this.rt=runtime;this.owner=avatarOwner;this.compiler=modelContext;this.active=null;this.closed=false;
  const fd=openSync(configPath,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
  try{const st=fstatSync(fd);if(!st.isFile()||st.size>8192||(st.mode&0o077)||st.uid!==process.getuid())fail('private_native_config_required');this.config=JSON.parse(readFileSync(fd,'utf8'));}finally{closeSync(fd);}
  exact(this.config,['profiles']);
  const manifest=JSON.parse(readFileSync(new URL('../profiles/local.json',import.meta.url),'utf8'));
  for(const [pid,p] of Object.entries(this.config.profiles)){
   exact(p,['id','baseUrl','modelId','contextWindow','maxTokens']);const source=manifest.profiles.find(v=>v.id===pid);
   if(!source||pid!==p.id||p.modelId!==source.served_id||p.contextWindow!==source.context_window||!Number.isSafeInteger(p.maxTokens)||p.maxTokens<1||p.maxTokens>source.output_reserve)fail('native_profile_binding_mismatch');
  }
  this.worker=new NativePi(join(runtime.j.root,'native'),{authorize:(run,action)=>this.authorize(run,action),emit:(run,type,payload)=>this.capture(run,type,payload)});
  this.rt.j.transaction(()=>{for(const turn of this.rt.j.all('chat-turn'))if(['compiling','running','stopping'].includes(turn.state)){turn.state='outcome-unknown';turn.reason='supervisor_interrupted; native checkpoint retained, no blind replay';this.rt.j.put('chat-turn',turn);this.event(turn,'conversation_recovery_hold',{reason:turn.reason});}});
 }
 event(turn,type,payload,native=null){const mount=this.rt.mount(turn.mount_id);return this.rt.event(type,payload,{mount,turn,authority:`owner-policy:${mount.policy_revision}`,native});}
 inspect(turnId){identifier(turnId);const t=this.rt.j.get('chat-turn',turnId);if(!t)fail('conversation_turn_not_found',undefined,404);return t;}
 admit(input){
  exact(input,['request_id','mount_id','conversation_id','profile_id','text','correction']);identifier(input.request_id);text(input.text,'text',8000);if(input.correction!==undefined)text(input.correction,'correction',8000);
  return this.rt.j.transaction(()=>this.rt.j.once(input.request_id,hash({operation:'chat',...input}),()=>{
   if(!this.config.profiles[input.profile_id])fail('native_profile_unavailable',undefined,503);
   const mount=this.rt.mount(input.mount_id);if(mount.fixture||mount.avatar_id!==this.owner.config.avatarId)fail('real_owner_mount_required');
   const cid=input.conversation_id??id('red-conversation');identifier(cid);let conversation=this.rt.j.get('red-conversation',cid);
   if(conversation&&conversation.mount_id!==mount.id)fail('conversation_mount_conflict',undefined,409);
   if(this.rt.j.all('chat-turn').some(t=>t.conversation_id===cid&&!settled.has(t.state)))fail('conversation_busy',undefined,409);
   if(this.rt.j.all('chat-turn').filter(t=>!settled.has(t.state)).length>=8)fail('conversation_queue_full',undefined,503);
   this.rt.j.capacity({events:100,bytes:2097152});
   conversation??={id:cid,mount_id:mount.id,avatar_id:mount.avatar_id,created_at:Date.now()};this.rt.j.put('red-conversation',conversation);
   const turn={id:id('chat-turn'),run_id:id('pi-run'),conversation_id:cid,mount_id:mount.id,profile_id:input.profile_id,input:input.text,correction:input.correction??null,state:'queued',created_at:Date.now(),attempts:0};
   this.rt.j.put('chat-turn',turn);const seq=this.event(turn,'conversation_admitted',{text:input.text,correction:turn.correction,profile:turn.profile_id,conversation_id:cid,durable:true,canonical_sync:'pending'});
   return {turn_id:turn.id,conversation_id:cid,state:'queued',admission_sequence:seq,canonical_sync:'pending',fixture:false,qualification:'experimental; not F01 or human accepted'};
  }));
 }
 stop(input){exact(input,['turn_id','request_id']);identifier(input.request_id);return this.rt.j.transaction(()=>this.rt.j.once(input.request_id,hash({operation:'chat-stop',...input}),()=>{
  const turn=this.inspect(input.turn_id);if(settled.has(turn.state))return {turn_id:turn.id,state:turn.state};
  this.rt.j.capacity({control:true});turn.stop_requested=true;turn.state=this.active?.turnId===turn.id?'stopping':'stopped';this.rt.j.put('chat-turn',turn);this.event(turn,'conversation_stop_fence',{state:turn.state});this.worker.stop(turn.run_id);return {turn_id:turn.id,state:turn.state,dispatch_fenced:true};
 }));}
 async authorize(runId,_action){
  const turn=this.rt.j.all('chat-turn').find(t=>t.run_id===runId);
  if(this.closed||!turn||turn.stop_requested||!this.active?.context)return false;
  try{const current=await this.owner.page(0,1);return current.access_policy.digest===this.active.context.policy_digest&&hash(current.source_watermark)===hash(this.active.context.source_watermark);}catch{return false;}
 }
 capture(runId,type,payload){
  const turn=this.rt.j.all('chat-turn').find(t=>t.run_id===runId);if(!turn)fail('native_turn_missing');
  this.rt.j.transaction(()=>{this.rt.j.capacity({control:true,events:1,bytes:131072});this.event(turn,`pi_${type}`,payload,{profile:turn.profile_id,profile_digest:this.active?.context?.profile_digest??null,session_id:payload.native_session_id??null,author_kind:type==='message_end'&&payload.message?.role==='assistant'?'model':'host'});});
 }
 async tick(){
  if(this.active||this.closed)return;
  const turn=this.rt.j.all('chat-turn').find(t=>t.state==='queued');if(!turn)return;
  this.active={turnId:turn.id,context:null};
  try{
   this.rt.j.transaction(()=>{turn.state='compiling';turn.attempts++;this.rt.j.put('chat-turn',turn);this.event(turn,'conversation_context_started',{profile:turn.profile_id});});
   const mount=this.rt.mount(turn.mount_id),owner=await this.owner.context(turn.input);
   const previous=this.rt.j.all('chat-turn').filter(t=>t.conversation_id===turn.conversation_id&&t.id!==turn.id&&t.state==='answered');
   // Retain the complete current conversation or refuse its mandatory budget.
   // A semantic compactor must be separately qualified; never silently crop it.
   const history=previous.map(t=>({turn_id:t.id,user:t.input,assistant:t.response,producer_profile:t.profile_id,correction:t.correction,verification:'model-generated; not independently fact-checked'}));
   const context=await this.compiler.compile({mount,owner,request:turn.input,profileId:turn.profile_id,correction:turn.correction,history});this.active.context=context;
   let current=this.inspect(turn.id);if(current.stop_requested){this.finish(current,{state:'stopped',reason:'stopped_before_dispatch'});return;}
   this.rt.j.transaction(()=>{current.state='running';current.context_digest=context.messages_digest;current.owner_revision=context.owner_revision;current.policy_digest=context.policy_digest;this.rt.j.put('chat-turn',current);this.event(current,'conversation_dispatch_intent',{run_id:current.run_id,profile:current.profile_id,context_digest:context.messages_digest,input_tokens:context.input_tokens,tool_grants:[]});});
   const result=await this.worker.run({runId:current.run_id,context,profile:this.config.profiles[current.profile_id],fileTools:false});
   this.finish(this.inspect(turn.id),result);
  }catch(e){this.finish(this.inspect(turn.id),{state:e.code==='native_outcome_unknown'?'outcome-unknown':'failed',reason:e.code??'conversation_failed'});}
  finally{this.active=null;}
 }
 pump(){if(!this.pending&&!this.closed)this.pending=this.tick().finally(()=>{this.pending=null;});return this.pending;}
 finish(turn,result){
  this.rt.j.transaction(()=>{
   this.rt.j.capacity({control:true});
   turn.state=turn.stop_requested?'stopped':result.state==='worker-finished'&&result.body?'answered':result.state==='worker-finished'?'failed':result.state;
   turn.reason=result.reason??null;turn.native_session_id=result.native_session_id??null;turn.native_checkpoint=result.native_checkpoint??null;turn.finished_at=Date.now();turn.usage=result.usage??null;turn.verification=result.verification??null;
   turn.native_capture=result.capture??null;
   if(turn.state==='answered')turn.response=result.body;
   this.rt.j.put('chat-turn',turn);
   this.event(turn,turn.state==='answered'?'conversation_answered':'conversation_settled',{turn_id:turn.id,conversation_id:turn.conversation_id,state:turn.state,body:turn.response??null,reason:turn.reason,content_acceptance:'not independently evaluated',canonical_sync:'pending'},{profile:turn.profile_id,profile_digest:this.active?.context?.profile_digest??null,session_id:turn.native_session_id,author_kind:turn.state==='answered'?'model':'host'});
  });
 }
 async close(){this.closed=true;await this.worker.close();await this.pending;}
}
