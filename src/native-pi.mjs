import {mkdirSync,realpathSync,chmodSync,readFileSync,writeFileSync,openSync,closeSync,fsyncSync,fstatSync,lstatSync,existsSync,constants,renameSync} from 'node:fs';
import {join,resolve} from 'node:path';import {createRequire} from 'node:module';
import {hash,identifier,fail,canonical} from './contract.mjs';
import {assertSecretFree,secretKinds,guardedNativeResponse} from './secret-boundary.mjs';
import {BUILD_REFERENCE,SOURCE_BUILD} from './build-provenance.mjs';
import {captureInput} from './input-capture.mjs';
import {structuredOutputParameters} from './structured-output.mjs';
import {prepareNativeResume,assertNoPendingTools} from './native-resume.mjs';
import {writeNativeResult,inspectNativeEffects} from './native-effects.mjs';
import {nativeUsage} from './native-usage.mjs';
import {captureLedger} from './capture-profile.mjs';
import {nativeTransport} from './native-transport.mjs';

export const PI_VERSION='0.80.2';
export const PI_ROOT='/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent';
const expectedFile='result.txt';
const adapterDigest=SOURCE_BUILD.files.find(f=>f.path==='src/native-pi.mjs').sha256;
function durable(path,value){const next=path+'.pending';writeFileSync(next,canonical(value),{mode:0o600});const fd=openSync(next,'r');try{fsyncSync(fd);}finally{closeSync(fd);}renameSync(next,path);const dir=openSync(resolve(path,'..'),'r');try{fsyncSync(dir);}finally{closeSync(dir);}}
function privateRoot(path){mkdirSync(path,{recursive:true,mode:0o700});const st=lstatSync(path);if(!st.isDirectory()||st.isSymbolicLink()||(st.mode&0o077)||st.uid!==process.getuid())fail('private_native_root_required');}
function artifact(path){const fd=openSync(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);try{const st=fstatSync(fd);if(!st.isFile()||st.size>16384)fail('native_artifact_bound');return readFileSync(fd,'utf8');}finally{closeSync(fd);}}

export function inspectNativeSource(source){
 if(!source||typeof source.path!=='string'||!source.path.startsWith('/')||!/^[a-f0-9]{64}$/.test(source.sha256))fail('native_source_binding');identifier(source.id);
 const body=artifact(source.path);assertSecretFree(body);if(hash(body)!==source.sha256)fail('native_source_changed');return {source_id:source.id,digest:source.sha256,bytes:Buffer.byteLength(body)};
}

// One SDK session, no child processes and no built-in shell, filesystem,
// package, extension, delegation or discovery tools. Native Pi owns its loop.
export class NativePi {
 constructor(root,{sdkRoot=PI_ROOT,authorize,emit,measureWire=null,timeoutMs=60000}={}){
  this.root=resolve(root);privateRoot(this.root);this.root=realpathSync(this.root);this.sdkRoot=sdkRoot;
  if(typeof authorize!=='function'||typeof emit!=='function')fail('native_host_callbacks_required');
  if(!Number.isSafeInteger(timeoutMs)||timeoutMs<100||timeoutMs>120000)fail('native_timeout_invalid');
  this.authorize=authorize;this.emit=emit;this.measureWire=measureWire;this.timeoutMs=timeoutMs;this.active=null;this.pending=null;this.closed=false;this.closing=null;
 }
 run(input){
  if(this.closed)return Promise.reject(Object.assign(Error('native_closed'),{code:'native_closed'}));
  if(this.pending)return Promise.reject(Object.assign(Error('native_busy'),{code:'native_busy',status:503}));
  const active={runId:input?.runId,session:null,stopped:false,reason:null,events:0,turns:0,tools:0,modelRequests:0,generation:input?.generation??1,requestGeneration:input?.generation??1,steers:0};
  // Reserve synchronously, including authorization and SDK initialization.
  this.active=active;
  const pending=Promise.resolve().then(()=>this.#runAdmitted(input,active)).finally(()=>{if(this.active===active)this.active=null;if(this.pending===pending)this.pending=null;});
  this.pending=pending;return pending;
 }
 async #runAdmitted(input,active){
  assertSecretFree(input);identifier(input.runId);
  const admissionFence=()=>{if(active.stopped||this.closed)fail('native_stopped_before_dispatch',undefined,409);};
  const admission=async action=>{admissionFence();const allowed=await this.authorize(input.runId,action);admissionFence();if(!allowed)fail('native_authority_revoked',undefined,403);};
  const structuredParameters=structuredOutputParameters(input.structuredOutput,{fileTools:input.fileTools});
  let executionTimeout=input.timeoutMs??this.timeoutMs;
  if(!Number.isSafeInteger(executionTimeout)||executionTimeout<100||executionTimeout>900000)fail('native_timeout_invalid');
  const root=join(this.root,input.runId);privateRoot(root);
  const intentPath=join(root,'intent.json'),resultPath=join(root,'result.json'),captureHoldPath=join(root,'capture-hold.json');
  const withCaptureHold=value=>{
   assertSecretFree(value);
   if(!existsSync(captureHoldPath))return value;
   const hold=JSON.parse(readFileSync(captureHoldPath,'utf8'));if(hold.result_digest!==hash(value))fail('native_capture_hold_mismatch');
   return {...value,worker_state:value.state,state:'held',reason:hold.reason,capture:hold};
  };
  const intent={run_id:input.runId,harness_build:BUILD_REFERENCE,input_digest:hash(input),profile:input.profile,context_digest:input.context.messages_digest,worker:`pi:${PI_VERSION}`};
  await admission('inspect');admissionFence();
  if(existsSync(intentPath)){
   const old=JSON.parse(readFileSync(intentPath,'utf8'));if(old.input_digest!==intent.input_digest)fail('native_run_conflict',undefined,409);
   if(existsSync(resultPath))return withCaptureHold(JSON.parse(readFileSync(resultPath,'utf8')));
   fail('native_outcome_unknown','Existing intent has no durable completion. Inspect its native checkpoint before explicit recovery.',409);
  }
  if(JSON.parse(readFileSync(join(this.sdkRoot,'package.json'),'utf8')).version!==PI_VERSION)fail('native_sdk_changed');
  const url=new URL(input.profile.baseUrl);if(url.protocol!=='http:'||url.hostname!=='127.0.0.1'||url.username||url.password||url.pathname!=='/v1'||url.search||url.hash)fail('native_loopback_profile_required');
  if(input.context.messages?.length!==2||input.context.messages[0].role!=='system'||input.context.messages[1].role!=='user')fail('native_context_shape');
  if(hash(input.context.messages)!==input.context.messages_digest)fail('native_context_digest_mismatch');
  if(input.fileTools&&!input.context.fixture&&typeof this.measureWire!=='function')fail('native_tool_context_unqualified');
  if(!Number.isSafeInteger(input.context.input_tokens)||input.context.input_tokens+input.profile.maxTokens>input.profile.contextWindow)fail('native_context_budget');
  if(Buffer.byteLength(canonical(input))>524288)fail('native_input_bound');
  if(!Number.isSafeInteger(input.profile.maxTokens)||input.profile.maxTokens<1||input.profile.maxTokens>1024)fail('native_output_bound');
  await admission('dispatch');admissionFence();
  durable(intentPath,intent);
  let timer;let result;let transport=null;let resumed=null;let maxTurns=4,maxTools=8;const resumeBinding={profile:input.profile,source:input.source??null,context_digest:input.context.messages_digest};let completionHoldReason=null;const started=Date.now();
  const capture=captureLedger();
  const send=(type,payload)=>{
   if(++active.events>100){capture.failed(type,'event_bound');throw Error('native_event_bound');}
   try{assertSecretFree(payload);}catch(error){capture.failed(type,error.code==='credential_content_excluded'?'credential_excluded':'content_scan_failed');throw error;}
   try{this.emit(input.runId,type,payload);capture.captured(type);}catch(error){capture.failed(type,'emitter_failed');throw error;}
  };
  const assertActive=()=>{if(active.stopped||this.closed)throw Error('native_authority_revoked');};
  const guard=async action=>{assertActive();const allowed=await this.authorize(input.runId,action);assertActive();if(!allowed)throw Error('native_authority_revoked');};
  const stop=reason=>{active.stopped=true;active.reason=reason;void Promise.resolve(active.session?.abort()).catch(()=>{});};
  try{
   if(input.resumeFrom&&(!input.fileTools||typeof input.resumeInstruction!=='string'||Buffer.byteLength(input.resumeInstruction)>8000))fail('native_resume_requires_worker');
   resumed=input.resumeFrom?prepareNativeResume(this.root,input.resumeFrom,root,resumeBinding):null;
   if(resumed){maxTurns=Math.min(4,12-resumed.consumed.turns);maxTools=Math.min(8,24-resumed.consumed.tools);executionTimeout=Math.min(executionTimeout,2700000-resumed.consumed.duration_ms);if(executionTimeout<100)fail('native_resume_budget_exhausted');}
   const effectRoot=resumed?.artifactRoot??root;privateRoot(effectRoot);
   const {AuthStorage,ModelRegistry,SessionManager,SettingsManager,DefaultResourceLoader,createAgentSession,defineTool}=await import(join(this.sdkRoot,'dist/index.js'));
   const require=createRequire(join(this.sdkRoot,'package.json'));const {Type}=require('typebox');
   transport=await nativeTransport({baseUrl:url.toString(),timeoutMs:executionTimeout,authorize:async()=>{await guard('model_transport');return true;},emit:send});
   const auth=AuthStorage.inMemory();auth.setRuntimeApiKey('hapa-local','local-no-secret');
   const registry=ModelRegistry.inMemory(auth);registry.registerProvider('hapa-local',{api:'openai-completions',apiKey:'local-no-secret',baseUrl:transport.baseUrl,authHeader:false,models:[{id:input.profile.modelId,name:input.profile.id,reasoning:false,input:['text'],contextWindow:input.profile.contextWindow,maxTokens:input.profile.maxTokens,cost:{input:0,output:0,cacheRead:0,cacheWrite:0},compat:{supportsStore:false,supportsDeveloperRole:false,supportsReasoningEffort:false,maxTokensField:'max_tokens'}}]});
   const model=registry.find('hapa-local',input.profile.modelId);
   const settings=SettingsManager.inMemory({compaction:{enabled:false},retry:{enabled:false,maxRetries:0},enableInstallTelemetry:false,enableAnalytics:false,packages:[],extensions:[],skills:[],prompts:[],themes:[]});
   const loader=new DefaultResourceLoader({cwd:root,agentDir:join(root,'agent'),settingsManager:settings,noExtensions:true,noSkills:true,noPromptTemplates:true,noThemes:true,noContextFiles:true,systemPrompt:input.context.messages[0].content});await loader.reload();
   const effectFence=()=>{assertActive();if(active.requestGeneration!==active.generation)throw Error('native_generation_superseded');};
   const toolGuard=async action=>{await guard(action);effectFence();if(active.tools>=maxTools)throw Error('native_tool_budget');active.tools++;};
   const customTools=input.fileTools?[
    defineTool({name:'write_result',label:'Write result',description:'Write result.txt once in the authorized isolated workspace. No arbitrary paths.',parameters:Type.Object({text:Type.String({maxLength:16384})},{additionalProperties:false}),execute:async(callId,args)=>{
     await toolGuard('write_result');effectFence();assertSecretFree(args);if(typeof args.text!=='string'||Buffer.byteLength(args.text)>16384)throw Error('native_artifact_bound');
     const receipt=writeNativeResult(root,effectRoot,{runId:input.runId,callId,text:args.text},send);
     return {content:[{type:'text',text:canonical(receipt)}],details:receipt};
    }}),
    defineTool({name:'read_result',label:'Read result',description:'Read only result.txt in the isolated authorized workspace.',parameters:Type.Object({},{additionalProperties:false}),execute:async()=>{await toolGuard('read_result');effectFence();const body=artifact(join(effectRoot,expectedFile));assertSecretFree(body);return {content:[{type:'text',text:body}],details:{artifact:expectedFile,digest:hash(body)}};}})
   ]:[];
   if(input.fileTools&&input.source){
    const source=input.source;if(typeof source.path!=='string'||!source.path.startsWith('/')||!/^[a-f0-9]{64}$/.test(source.sha256))fail('native_source_binding');identifier(source.id);
    customTools.push(defineTool({name:'read_source',label:'Read assigned source',description:'Read the single host-assigned, hash-pinned source. No path or network access is exposed.',parameters:Type.Object({},{additionalProperties:false}),execute:async()=>{
     await toolGuard('read_source');effectFence();const body=artifact(source.path);assertSecretFree(body);if(hash(body)!==source.sha256)throw Error('native_source_changed');
     const receipt={source_id:source.id,digest:source.sha256,bytes:Buffer.byteLength(body)};send('source_read',receipt);return {content:[{type:'text',text:body}],details:receipt};
    }}));
   }
   const manager=resumed?SessionManager.open(resumed.checkpoint,join(root,'sessions'),root):SessionManager.create(root,join(root,'sessions'));
   if(resumed){assertNoPendingTools(manager.buildSessionContext().messages);send('native_resume',resumed.receipt);}
   const {session}=await createAgentSession({cwd:root,agentDir:join(root,'agent'),authStorage:auth,modelRegistry:registry,model,thinkingLevel:'off',scopedModels:[{model,thinkingLevel:'off'}],tools:customTools.map(t=>t.name),customTools,resourceLoader:loader,settingsManager:settings,sessionManager:manager});active.session=session;
   const sdkSystem=session.systemPrompt;
   if(!input.fileTools){
    const suffix=sdkSystem.slice(input.context.messages[0].content.length);
    if(!sdkSystem.startsWith(input.context.messages[0].content)||!/^\nCurrent date: \d{4}-\d{2}-\d{2}\nCurrent working directory: /.test(suffix)||suffix.split('\nCurrent working directory: ')[1]!==root.replaceAll('\\','/'))throw Error('native_system_envelope_changed');
   }
   send('native_session',{id:session.sessionId,checkpoint:session.sessionFile,worker:`pi:${PI_VERSION}`});
   const nativeStream=session.agent.streamFn;let wireBase=null;
   session.agent.streamFn=async(m,c,o)=>guardedNativeResponse(await nativeStream(m,c,{...o,headers:transport.headers,maxRetries:0,maxTokens:input.profile.maxTokens,temperature:0,onPayload:async payload=>{
    const requestGeneration=active.generation;if(active.turns>maxTurns)throw Error('native_turn_budget');
    if(!input.fileTools){
     // Pi represents a user text message as one typed text block. Normalize
     // that losslessly to the exact string measured by the pinned tokenizer.
     const messages=payload.messages.map(v=>({role:v.role,content:Array.isArray(v.content)&&v.content.length===1&&v.content[0].type==='text'?v.content[0].text:v.content}));
     // Pi's pinned prompt builder adds only date/cwd here. This tool-free
     // transport profile deliberately uses the already measured host envelope.
     if(messages[0]?.role==='system'&&messages[0].content===sdkSystem)messages[0].content=input.context.messages[0].content;
     if(hash(messages)!==input.context.messages_digest)throw Error('native_wire_context_mismatch');
     payload={...payload,messages};
    }
    payload={...payload,...structuredParameters,chat_template_kwargs:{enable_thinking:false,preserve_thinking:false}};
    let measurement=null;
    if(input.fileTools&&this.measureWire){
     measurement=await this.measureWire({profileId:input.profile.id,messages:payload.messages,tools:payload.tools??[],maxTokens:input.profile.maxTokens});
     if(measurement.wire_context_digest!==hash({messages:payload.messages,tools:payload.tools??[]})||measurement.input_tokens+input.profile.maxTokens>input.profile.contextWindow)throw Error('native_wire_measurement_mismatch');
    }
    const {messages:wireMessages,...wireParameters}=payload;
    if(input.fileTools&&!wireBase){wireBase={messages:wireMessages.slice(0,2)};wireBase.manifest=captureInput(send,'wire_base',wireBase.messages);}
    if(input.fileTools&&hash(wireMessages.slice(0,2))!==hash(wireBase.messages))throw Error('native_wire_base_changed');
    const wire={parameters:wireParameters,messages:input.fileTools?{captured_base:wireBase.manifest,tail:wireMessages.slice(2)}:{base_digest:input.context.messages_digest,tail:wireMessages.slice(2)}};
    if(Buffer.byteLength(canonical(wire))>65536)throw Error('native_wire_capture_bound');
    await guard('model_request');assertActive();active.requestGeneration=requestGeneration;send('model_request',{profile:input.profile.id,generation:requestGeneration,payload_digest:hash(payload),wire,measurement,message_count:payload.messages.length,tools:payload.tools?.map(t=>t.function?.name)??[],max_tokens:input.profile.maxTokens,adapter:input.fileTools?'native-tool-qualification':'exact-host-context; SDK date/cwd footer omitted'});
    transport.permit(payload);active.modelRequests++;return payload;
   }}),receipt=>{active.responseExcluded=true;capture.excluded(receipt.reason);send('capture_exclusion',receipt);},()=>{void Promise.resolve(active.session?.abort()).catch(()=>{});});
   session.subscribe(event=>{
    try{
     if(event.type==='turn_start'&&++active.turns>maxTurns){stop('native_turn_budget');return;}
     if(['message_end','tool_execution_start','tool_execution_end'].includes(event.type)){
      if(Buffer.byteLength(canonical(event))>65536){capture.failed(event.type,'payload_bound');stop('native_event_payload_bound');return;}
      send(event.type,event);
     }
    }catch{stop('native_capture_failed');}
   });
   timer=setTimeout(()=>stop('native_timeout'),executionTimeout);
   const initialMessageCount=session.messages.length;
   await guard('prompt');assertActive();await session.prompt(resumed?'Resume the preserved task from its native checkpoint. Completed effects must not be repeated. Operator instruction:\n'+input.resumeInstruction:input.context.messages[1].content,{expandPromptTemplates:false});
   const last=session.messages.filter(m=>m.role==='assistant').at(-1);
   const body=last?.content?.filter(c=>c.type==='text').map(c=>c.text).join('')??'';
   const bad=last?.stopReason==='error'||last?.stopReason==='aborted'||last?.stopReason==='length';
   let verification={status:'not_evaluated',reason:'Model response needs independent content evaluation'};
   if(input.fileTools&&typeof input.expectedText==='string'){
    const actual=existsSync(join(effectRoot,expectedFile))?artifact(join(effectRoot,expectedFile)):null;
    verification={status:actual===input.expectedText?'passed':'failed',method:'independent-exact-artifact/v1',actual_digest:actual===null?null:hash(actual),expected_digest:hash(input.expectedText)};
   }else if(input.fileTools){
    const actual=existsSync(join(effectRoot,expectedFile))?artifact(join(effectRoot,expectedFile)):null;
    verification={status:actual===null?'missing_artifact':'artifact_readback_verified',method:'host-bounded-artifact-readback/v1',actual_digest:actual===null?null:hash(actual),bytes:actual===null?null:Buffer.byteLength(actual),semantic_acceptance:'not_evaluated'};
   }
   const allowed=await this.authorize(input.runId,'presentation')&&active.requestGeneration===active.generation;
   result={run_id:input.runId,harness_build:BUILD_REFERENCE,adapter_digest:adapterDigest,native_session_id:session.sessionId,native_checkpoint:session.sessionFile,worker:`pi:${PI_VERSION}`,profile:input.profile.id,context_digest:input.context.messages_digest,
    resume_binding:hash(resumeBinding),state:active.stopped?'stopped':bad?'failed':!allowed?'held':'worker-finished',body,verification,generation:active.generation,artifact_root_run_id:resumed?.artifactRun??input.runId,native_resume:resumed?.receipt??null,
    run_consumption:{attempts:(resumed?.consumed.attempts??0)+1,turns:(resumed?.consumed.turns??0)+Math.min(active.turns,maxTurns),tools:(resumed?.consumed.tools??0)+active.tools,duration_ms:(resumed?.consumed.duration_ms??0)+Date.now()-started},
    reason:active.reason??(bad?last?.stopReason:!allowed?'authority_changed':null),turns:active.turns,tool_calls:active.tools,...nativeUsage(session.messages.slice(initialMessageCount),active.modelRequests),duration_ms:Date.now()-started,execution_timeout_ms:executionTimeout,backend_quiescence:active.stopped||active.responseExcluded||bad?'unverified; SDK transport ended only':'response completed'};
   if(session.sessionFile){chmodSync(session.sessionFile,0o600);const fd=openSync(session.sessionFile,'r');try{fsyncSync(fd);}finally{closeSync(fd);}}
   result.capture_completeness=capture.snapshot();durable(resultPath,result);
  }catch(error){
   // A completion file may already exist if a post-rename durability operation
   // failed. Never replace its body/verification with a generic failure record.
   if(existsSync(resultPath)){result=JSON.parse(readFileSync(resultPath,'utf8'));completionHoldReason='completion_durability_unknown';}
   else{result={run_id:input.runId,harness_build:BUILD_REFERENCE,adapter_digest:adapterDigest,state:active.stopped?'stopped':'failed',reason:active.reason??error.code??'native_execution_failed',diagnostic:typeof error.message==='string'?(secretKinds(error.message).length?'Credential-bearing diagnostic excluded':error.message.slice(0,300)):'unknown',duration_ms:Date.now()-started,capture_completeness:capture.snapshot()};durable(resultPath,result);}
  }finally{
   clearTimeout(timer);
   try{await active.session?.abort();}catch{completionHoldReason='native_cleanup_failed';}
   try{active.session?.dispose();}catch{completionHoldReason='native_cleanup_failed';}
   try{await transport?.close();}catch{completionHoldReason='native_transport_cleanup_failed';}
  }
  try{if(completionHoldReason)throw Error(completionHoldReason);send('native_result',result);}catch{
   // Terminal capture can fail after the native work and checkpoint succeeded.
   // Keep that accepted evidence immutable and hold presentation/replay through
   // a separate receipt; do not repeat the model or terminal emission.
   durable(captureHoldPath,{status:'held',reason:completionHoldReason??'terminal_event_capture_failed',result_digest:hash(result)});
   return withCaptureHold(result);
  }
  return result;
 }
 stop(runId){if(this.active?.runId!==runId)return false;this.active.stopped=true;this.active.reason='operator_stop';void Promise.resolve(this.active.session?.abort()).catch(()=>{});return true;}
 canSteer(runId){return Boolean(this.active?.runId===runId&&!this.active.stopped&&this.active.session?.isStreaming&&this.active.steers<3);}
 async steer(runId,text,generation){
  assertSecretFree(text);
  if(!this.canSteer(runId))fail('native_steer_unavailable',undefined,409);const active=this.active;
  if(generation!==active.generation+1||typeof text!=='string'||Buffer.byteLength(text)>8000)fail('native_steer_conflict',undefined,409);
  active.generation=generation;active.steers++;
  try{await active.session.steer('Operator steering for generation '+generation+':\n'+text);return {generation,status:'queued_in_native_session'};}
  catch(error){this.stop(runId);throw error;}
 }
 readArtifact(runId){identifier(runId);const result=JSON.parse(readFileSync(join(this.root,runId,'result.json'),'utf8'));const artifactRun=result.artifact_root_run_id??runId;identifier(artifactRun);const body=artifact(join(this.root,artifactRun,expectedFile));assertSecretFree(body);return {name:expectedFile,body,digest:hash(body),bytes:Buffer.byteLength(body)};}
 inspectEffects(runId){if(this.active)fail('native_busy',undefined,409);return inspectNativeEffects(this.root,runId);}
 close(){
  if(this.closing)return this.closing;this.closed=true;
  if(this.active)this.stop(this.active.runId);
  // The run owns result publication, SDK disposal and transport teardown.
  // An admission refusal has no dispatched work; other run errors remain visible
  // to their caller. Waiting here prevents callbacks after the host journal closes.
  this.closing=(this.pending??Promise.resolve()).then(()=>undefined,()=>undefined);return this.closing;
 }
}
