// Explicit native Pi SDK qualification. No built-in filesystem/shell tools,
// extensions, project/global context, packages, remote credentials or retries.
import {mkdirSync,readdirSync,existsSync,readFileSync,writeFileSync,statSync,openSync,closeSync,constants} from 'node:fs';
import {resolve,join} from 'node:path';import {createRequire} from 'node:module';import {createHash} from 'node:crypto';
const sdkRoot=process.env.HAPA_PI_SDK_ROOT;
if(!sdkRoot||resolve(sdkRoot)!==sdkRoot)throw Error('absolute private Pi SDK root required');
const port=Number(process.env.HAPA_PI_QUALIFICATION_PORT);
if(!Number.isSafeInteger(port)||port<1||port>65535)throw Error('private loopback provider port required');
const {AuthStorage,ModelRegistry,SessionManager,SettingsManager,DefaultResourceLoader,createAgentSession,defineTool}=await import(sdkRoot+'/dist/index.js');
const require=createRequire(sdkRoot+'/package.json');const {Type}=require('typebox');
const choice=process.argv[3]??'qwen27';
const profiles={qwen27:{id:'hapa-harness-qwen27-4bit'},nano:{id:'KRAFTON/Raon-1-nano-mlx'},mini:{id:'Raon-1-mini-preview-mlx'}};
const profile=profiles[choice];if(!profile)throw Error('unknown exact qualification profile');
profile.baseUrl='http://127.0.0.1:'+port+'/v1';
const root=resolve(process.argv[2]);if(existsSync(root)){if(readdirSync(root).length)throw Error('existing qualification must be reconciled');}else mkdirSync(root,{mode:0o700,recursive:false});
const source=readFileSync(new URL(import.meta.url));const sourceDigest=createHash('sha256').update(source).digest('hex');writeFileSync(join(root,'qualifier-source.mjs'),source,{mode:0o600});
const artifact=join(root,'result.txt'),expected='local-native-worker-qualified\n',events=[];
let session,timer,forceTimer,stopped=false,turns=0,toolCalls=0,bytes=0;
const stop=()=>{if(stopped)return;stopped=true;void session?.abort();forceTimer=setTimeout(()=>process.exit(124),2500);};
process.once('SIGTERM',stop);process.once('SIGINT',stop);
const auth=AuthStorage.inMemory();auth.setRuntimeApiKey('hapa-local','local-no-secret');
const registry=ModelRegistry.inMemory(auth);registry.registerProvider('hapa-local',{api:'openai-completions',apiKey:'local-no-secret',baseUrl:profile.baseUrl,authHeader:false,models:[{id:profile.id,name:choice,reasoning:false,input:['text'],contextWindow:8192,maxTokens:512,cost:{input:0,output:0,cacheRead:0,cacheWrite:0},compat:{supportsStore:false,supportsDeveloperRole:false,supportsReasoningEffort:false,maxTokensField:'max_tokens'}}]});
const model=registry.find('hapa-local',profile.id);if(!model)throw Error('exact_local_model_unavailable');
const settings=SettingsManager.inMemory({compaction:{enabled:false},retry:{enabled:false,maxRetries:0},enableInstallTelemetry:false,enableAnalytics:false,packages:[],extensions:[],skills:[],prompts:[],themes:[]});
const loader=new DefaultResourceLoader({cwd:root,agentDir:join(root,'agent'),settingsManager:settings,noExtensions:true,noSkills:true,noPromptTemplates:true,noThemes:true,noContextFiles:true,systemPrompt:'You are a bounded local worker being qualified. Use only the supplied tools. Follow the user task exactly. Never claim an artifact exists before checking it. Do not delegate or run background work.'});
await loader.reload();
const bound=()=>{if(stopped||++toolCalls>4)throw Error('tool_budget_or_stop_fence');};
const tools=[defineTool({name:'write_result',label:'Write result',description:'Write the task result.txt once in the isolated authorized workspace. No path selection.',parameters:Type.Object({text:Type.String({maxLength:4096})},{additionalProperties:false}),execute:async(_id,args)=>{bound();if(typeof args.text!=='string'||Buffer.byteLength(args.text)>4096)throw Error('content_bound');writeFileSync(artifact,args.text,{flag:'wx',mode:0o600});return {content:[{type:'text',text:JSON.stringify({written:true,bytes:Buffer.byteLength(args.text)})}],details:{artifact:'result.txt'}};}}),defineTool({name:'read_result',label:'Read result',description:'Read result.txt in the isolated workspace to verify its actual content.',parameters:Type.Object({},{additionalProperties:false}),execute:async()=>{bound();const fd=openSync(artifact,constants.O_RDONLY|constants.O_NOFOLLOW);try{if(statSync(artifact).size>4096)throw Error('artifact_bound');return {content:[{type:'text',text:readFileSync(fd,'utf8')}],details:{artifact:'result.txt'}};}finally{closeSync(fd);}}})];
const started=Date.now();
try{
 ({session}=await createAgentSession({cwd:root,agentDir:join(root,'agent'),authStorage:auth,modelRegistry:registry,model,thinkingLevel:'off',scopedModels:[{model,thinkingLevel:'off'}],tools:['write_result','read_result'],customTools:tools,resourceLoader:loader,settingsManager:settings,sessionManager:SessionManager.create(root,join(root,'sessions'))}));
 const nativeStream=session.agent.streamFn;session.agent.streamFn=(m,c,o)=>nativeStream(m,c,{...o,maxTokens:512,temperature:0,onPayload:payload=>({...payload,chat_template_kwargs:{enable_thinking:false,truncate_history_thinking:false}})});
 session.subscribe(event=>{if(event.type==='turn_start'&&++turns>4)stop();const captured=event.type==='message_update'?{type:event.type,assistantMessageEvent:event.assistantMessageEvent}:event;const serialized=JSON.stringify(captured);bytes+=Buffer.byteLength(serialized);if(bytes>524288){stop();return;}events.push({at:Date.now(),event:captured});});
 timer=setTimeout(stop,60000);
 await session.prompt('Use write_result to create result.txt containing exactly the text local-native-worker-qualified followed by one newline. Then use read_result to check the actual content. Finally report completion in one short sentence.',{expandPromptTemplates:false});
 const body=readFileSync(artifact,'utf8');const didRead=events.some(e=>e.event.type==='tool_execution_end'&&e.event.toolName==='read_result'&&!e.event.isError);
 const passed=!stopped&&body===expected&&didRead;
 const result={schema:'hapa.native-worker-qualification/v1',worker:'pi',version:'0.80.2',qualifier_source_sha256:sourceDigest,native_session_id:session.sessionId,native_session_file:session.sessionFile,model:model.id,status:passed?'passed':'failed',turns,tool_calls:toolCalls,artifact_sha256:createHash('sha256').update(body).digest('hex'),artifact_bytes:Buffer.byteLength(body),independent_verifier:'host-exact-file-content-and-native-tool-event/v1',duration_ms:Date.now()-started,capture_bytes:bytes,scope:'single useful file write and native tool read; not full lifecycle, game or release qualification'};
 writeFileSync(join(root,'events.json'),JSON.stringify(events),{mode:0o600});writeFileSync(join(root,'result.json'),JSON.stringify(result,null,2),{mode:0o600});console.log(JSON.stringify(result));if(!passed)process.exitCode=1;
}catch(error){writeFileSync(join(root,'events.json'),JSON.stringify(events),{mode:0o600});console.error(JSON.stringify({status:'failed',error:error.message,turns,tool_calls:toolCalls}));process.exitCode=1;}
finally{clearTimeout(timer);clearTimeout(forceTimer);await session?.abort();session?.dispose();}
