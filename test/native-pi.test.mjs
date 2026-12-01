import test from 'node:test';import assert from 'node:assert/strict';import {createServer} from 'node:http';
import {mkdtempSync,rmSync,readFileSync,existsSync,writeFileSync,readdirSync,mkdirSync,symlinkSync} from 'node:fs';import {join} from 'node:path';import {tmpdir} from 'node:os';
import {NativePi,PI_ROOT} from '../src/native-pi.mjs';import {hash} from '../src/contract.mjs';
const available=existsSync(PI_ROOT+'/package.json');
async function fixture(t,behavior,{status=200}={}){
 const root=mkdtempSync(join(tmpdir(),'hapa-native-pi-'));let calls=0;const payloads=[];
 const server=createServer(async(req,res)=>{let raw='';for await(const b of req)raw+=b;const body=JSON.parse(raw);payloads.push(body);calls++;
  res.writeHead(status,{'Content-Type':'text/event-stream','Cache-Control':'no-cache'});
  const event=(delta,finish_reason=null)=>res.write('data: '+JSON.stringify({id:'fixture-'+calls,object:'chat.completion.chunk',created:1,model:'fixture-model',choices:[{index:0,delta,finish_reason}]})+'\n\n');
  const finish=usage=>{if(usage)res.write('data: '+JSON.stringify({id:'fixture-'+calls,object:'chat.completion.chunk',created:1,model:'fixture-model',choices:[],usage})+'\n\n');res.write('data: [DONE]\n\n');res.end();};behavior({calls,body,event,finish,res});
 });await new Promise(r=>server.listen(0,'127.0.0.1',r));
 t.after(async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));rmSync(root,{recursive:true,force:true});});
 const messages=[{role:'system',content:'Synthetic native SDK lifecycle qualification. Use only supplied tools.'},{role:'user',content:'Write exactly qualified followed by a newline to result.txt, read it, and report.'}];
 const input={runId:'run-fixture-1',context:{fixture:true,messages,messages_digest:hash(messages),input_tokens:100},profile:{id:'fixture-model-profile',modelId:'fixture-model',baseUrl:`http://127.0.0.1:${server.address().port}/v1`,maxTokens:512,contextWindow:8192},fileTools:true,expectedText:'qualified\n'};
 return {root,input,payloads,get calls(){return calls;}};
}
function tool(event,name,args,id){event({role:'assistant',tool_calls:[{index:0,id,type:'function',function:{name,arguments:JSON.stringify(args)}}]});event({},'tool_calls');}
test('native SDK result sums reported usage across the tool loop instead of the last response',{skip:!available},async t=>{
 const f=await fixture(t,({calls,event,finish})=>{if(calls===1)tool(event,'write_result',{text:'qualified\n'},'write');else{event({role:'assistant',content:'Saved.'});event({},'stop');}finish({prompt_tokens:calls===1?100:120,completion_tokens:calls===1?2:5,total_tokens:calls===1?102:125});});
 const w=new NativePi(f.root,{authorize:async()=>true,emit:()=>{}});t.after(()=>w.close());const result=await w.run(f.input);assert.equal(result.state,'worker-finished');assert.equal(result.usage_status,'reported');assert.equal(result.usage.input,220);assert.equal(result.usage.output,7);assert.equal(result.usage_calls.length,2);
});
test('actual Pi SDK native tool loop has durable exact artifact, original result replay and confined tools',{skip:!available},async t=>{
 const f=await fixture(t,({calls,event,finish})=>{if(calls===1)tool(event,'write_result',{text:'qualified\n'},'call-write');else if(calls===2)tool(event,'read_result',{},'call-read');else {event({role:'assistant',content:'Created and read result.txt.'});event({},'stop');}finish();});
 const events=[];const w=new NativePi(f.root,{authorize:async()=>true,emit:(_r,type,payload)=>events.push({type,payload})});t.after(()=>w.close());
 await assert.rejects(w.run({...f.input,timeoutMs:900001}),{code:'native_timeout_invalid'});
 const result=await w.run(f.input);assert.equal(result.state,'worker-finished',JSON.stringify(result));assert.equal(result.verification.status,'passed');assert.equal(result.tool_calls,2);assert.equal(f.calls,3);
 assert.equal(result.execution_timeout_ms,60000);assert.equal(result.backend_quiescence,'response completed');
 assert.deepEqual(f.payloads[0].tools.map(t=>t.function.name).sort(),['read_result','write_result']);assert.equal(f.payloads[0].chat_template_kwargs.enable_thinking,false);
 assert.equal(readFileSync(join(f.root,f.input.runId,'result.txt'),'utf8'),'qualified\n');assert(existsSync(result.native_checkpoint));
 assert(events.findIndex(e=>e.type==='tool_intent')<events.findIndex(e=>e.type==='tool_receipt'));
 assert.equal(result.capture_completeness.mode,'limited');assert.equal(result.capture_completeness.full_audit,false);for(const [type,count] of Object.entries(result.capture_completeness.captured))assert.equal(count,events.filter(e=>e.type===type).length);assert.equal(result.capture_completeness.captured.model_request,3);assert.equal(result.capture_completeness.captured.native_result,undefined);assert.deepEqual(result.capture_completeness.failures,{});
 assert.deepEqual(await w.run(f.input),result);assert.equal(f.calls,3);
 await assert.rejects(w.run({...f.input,expectedText:'changed'}),{code:'native_run_conflict'});
});
test('native stop aborts same SDK request, retains durable stopped result and does not retry',{skip:!available},async t=>{
 let observed;const waiting=new Promise(r=>observed=r);const f=await fixture(t,({event})=>{event({role:'assistant',content:'Beginning'});observed();});
 const w=new NativePi(f.root,{authorize:async()=>true,emit:()=>{},timeoutMs:3000});t.after(()=>w.close());
 const work=w.run({...f.input,fileTools:false});let deadline;try{await Promise.race([waiting,work.then(r=>{throw Error('run settled before dispatch: '+JSON.stringify(r));}),new Promise((_,reject)=>{deadline=setTimeout(()=>reject(Error('fixture dispatch deadline')),4000);})]);}finally{clearTimeout(deadline);}
 const start=Date.now();assert.equal(w.stop(f.input.runId),true);
 const result=await work;assert.equal(result.state,'stopped');assert(Date.now()-start<2500);assert.equal(f.calls,1);assert.equal(w.active,null);
 assert.equal(result.usage,null);assert.equal(result.usage_status,'unknown');assert.equal(result.usage_calls.length,1);
});
test('native steering fences the old generation before a stale write and delivers guidance through Pi',{skip:!available},async t=>{
 let ready,release;const waiting=new Promise(r=>ready=r);
 const f=await fixture(t,({calls,body,event,finish})=>{
  if(calls===1){release=()=>{tool(event,'write_result',{text:'obsolete\n'},'old-write');finish();};ready();return;}
  if(calls===2){assert(JSON.stringify(body.messages).includes('Use the corrected value'));tool(event,'write_result',{text:'qualified\n'},'new-write');}
  else if(calls===3)tool(event,'read_result',{},'read');else{event({role:'assistant',content:'Read corrected artifact.'});event({},'stop');}finish();
 });const events=[];const w=new NativePi(f.root,{authorize:async()=>true,emit:(_r,type,payload)=>events.push({type,payload}),timeoutMs:3000});t.after(()=>w.close());
 const work=w.run(f.input);let timer;try{await Promise.race([waiting,work.then(r=>{throw Error('premature result '+JSON.stringify(r));}),new Promise((_,reject)=>timer=setTimeout(()=>reject(Error('dispatch deadline')),4000))]);}finally{clearTimeout(timer);}
 assert.equal(w.canSteer(f.input.runId),true);assert.equal((await w.steer(f.input.runId,'Use the corrected value',2)).status,'queued_in_native_session');release();
 const result=await work;assert.equal(result.state,'worker-finished',JSON.stringify(result));assert.equal(result.verification.status,'passed');assert.equal(result.generation,2);
 assert.equal(events.filter(e=>e.type==='tool_intent').length,1);assert.deepEqual(events.filter(e=>e.type==='model_request').map(e=>e.payload.generation),[1,2,2,2]);
 assert.equal(readFileSync(join(f.root,f.input.runId,'result.txt'),'utf8'),'qualified\n');
});
test('terminal capture failure preserves original native completion and holds replay without redispatch',{skip:!available},async t=>{
 const f=await fixture(t,({event,finish})=>{event({role:'assistant',content:'Saved native answer.'});event({},'stop');finish();});
 let terminalAttempts=0;const w=new NativePi(f.root,{authorize:async()=>true,emit:(_run,type)=>{if(type==='native_result'){terminalAttempts++;throw Error('capture unavailable');}}});t.after(()=>w.close());
 const input={...f.input,fileTools:false};const result=await w.run(input);
 assert.equal(result.state,'held');assert.equal(result.worker_state,'worker-finished');assert.equal(result.body,'Saved native answer.');
 const durable=JSON.parse(readFileSync(join(f.root,input.runId,'result.json'),'utf8'));
 assert.equal(durable.state,'worker-finished');assert.equal(durable.body,result.body);assert.deepEqual(durable.verification,result.verification);
 assert.equal(result.capture.result_digest,hash(durable));assert(existsSync(durable.native_checkpoint));
 assert.deepEqual(await w.run(input),result);assert.equal(f.calls,1);assert.equal(terminalAttempts,1);
});
test('grant revocation after native write prevents further reads and presentation; ambiguous intent never redispatches',{skip:!available},async t=>{
 let allowed=true;const f=await fixture(t,({event,finish})=>{tool(event,'write_result',{text:'qualified\n'},'call-write');finish();});
 const w=new NativePi(f.root,{authorize:async()=>allowed,emit:(_r,type)=>{if(type==='tool_receipt')allowed=false;}});t.after(()=>w.close());
 const result=await w.run(f.input);assert.notEqual(result.state,'worker-finished');assert.equal(f.calls,1);assert.equal(result.verification?.status,'passed');
 await assert.rejects(w.run(f.input),{code:'native_authority_revoked'});
 allowed=true;const next={...f.input,runId:'ambiguous'};const dir=join(f.root,'ambiguous');(await import('node:fs')).mkdirSync(dir,{mode:0o700});writeFileSync(join(dir,'intent.json'),JSON.stringify({input_digest:hash(next)}),{mode:0o600});
 await assert.rejects(w.run(next),{code:'native_outcome_unknown'});assert.equal(f.calls,1);
});
test('SDK cleanup failure holds saved completion instead of losing evidence or reopening dispatch',{skip:!available},async t=>{
 const f=await fixture(t,({event,finish})=>{event({role:'assistant',content:'Completed before cleanup fault.'});event({},'stop');finish();});
 const sdk=join(f.root,'fault-sdk');mkdirSync(join(sdk,'dist'),{recursive:true});symlinkSync(join(PI_ROOT,'node_modules'),join(sdk,'node_modules'));
 writeFileSync(join(sdk,'package.json'),JSON.stringify({type:'module',version:'0.80.2'}));
 writeFileSync(join(sdk,'dist/index.js'),`export * from '${PI_ROOT}/dist/index.js';import {createAgentSession as create} from '${PI_ROOT}/dist/index.js';export async function createAgentSession(o){const r=await create(o);const dispose=r.session.dispose.bind(r.session);r.session.dispose=()=>{dispose();throw Error('fixture cleanup fault');};return r;}`);
 const w=new NativePi(join(f.root,'worker'),{sdkRoot:sdk,authorize:async()=>true,emit:()=>{}});t.after(()=>w.close());
 const input={...f.input,fileTools:false};const result=await w.run(input);
 assert.equal(result.state,'held');assert.equal(result.reason,'native_cleanup_failed');assert.equal(result.body,'Completed before cleanup fault.');assert.equal(w.active,null);
 assert.deepEqual(await w.run(input),result);assert.equal(f.calls,1);
});
test('native resume survives two settled interruptions without repeating an artifact or resetting budgets',{skip:!available},async t=>{
 const f=await fixture(t,({calls,body,event,finish})=>{
  if(calls===1)tool(event,'write_result',{text:'qualified\n'},'write-once');
  else if(calls===3||calls===5){assert(JSON.stringify(body.messages).includes('write-once'));assert(JSON.stringify(body.messages).includes('Continue preserved progress'));tool(event,'read_result',{},'read-'+calls);}
  else{event({role:'assistant',content:calls===6?'Finished preserved work.':'Interrupted after durable progress.'});event({},calls===6?'stop':'length');}finish();
 });const events=[];const w=new NativePi(f.root,{authorize:async()=>true,emit:(_r,type,payload)=>events.push({type,payload})});t.after(()=>w.close());
 const first=await w.run(f.input);assert.equal(first.state,'failed',JSON.stringify(first));assert.equal(first.tool_calls,1);const original=readFileSync(first.native_checkpoint);const artifactBefore=readFileSync(join(f.root,f.input.runId,'result.txt'));
 const secondInput={...f.input,runId:'resume-one',resumeFrom:f.input.runId,resumeInstruction:'Continue preserved progress',generation:2};
 const second=await w.run(secondInput);assert.equal(second.state,'failed',JSON.stringify(second));assert.equal(second.native_session_id,first.native_session_id,JSON.stringify(second));assert.equal(second.run_consumption.attempts,2);assert.equal(second.run_consumption.turns,4);assert.equal(second.run_consumption.tools,2);assert.deepEqual(readFileSync(first.native_checkpoint),original);
 assert.deepEqual(await w.run(secondInput),second);assert.equal(f.calls,4);
 const branch=await w.run({...secondInput,runId:'duplicate-branch'});assert.equal(branch.state,'failed');assert.equal(f.calls,4);
 const third=await w.run({...secondInput,runId:'resume-two',resumeFrom:'resume-one',generation:3});assert.equal(third.state,'worker-finished',JSON.stringify(third));assert.equal(third.verification.status,'passed');assert.equal(third.run_consumption.attempts,3);assert.equal(third.run_consumption.tools,3);
 assert.equal(w.readArtifact('resume-two').body,'qualified\n');assert.deepEqual(readFileSync(join(f.root,f.input.runId,'result.txt')),artifactBefore);assert.equal(events.filter(e=>e.type==='tool_intent').length,1);assert.equal(events.filter(e=>e.type==='native_resume').length,2);
});
test('resume refuses changed bindings, ambiguous tools and exhausted lifetime before inference',{skip:!available},async t=>{
 const {assertNoPendingTools}=await import('../src/native-resume.mjs');assert.throws(()=>assertNoPendingTools([{role:'assistant',content:[{type:'toolCall',id:'unknown'}]}]),{code:'native_resume_effect_reconciliation_required'});
 const f=await fixture(t,({event,finish})=>{event({role:'assistant',content:'Incomplete'});event({},'length');finish();});const w=new NativePi(f.root,{authorize:async()=>true,emit:()=>{}});t.after(()=>w.close());
 const first=await w.run(f.input);assert.equal(first.state,'failed');
 const changed=await w.run({...f.input,runId:'changed-profile',resumeFrom:f.input.runId,resumeInstruction:'Continue',profile:{...f.input.profile,maxTokens:256}});assert.equal(changed.reason,'native_resume_binding_changed');assert.equal(f.calls,1);
 const path=join(f.root,f.input.runId,'result.json');writeFileSync(path,JSON.stringify({...first,run_consumption:{attempts:3,turns:4,tools:0,duration_ms:100}}));
 const exhausted=await w.run({...f.input,runId:'exhausted',resumeFrom:f.input.runId,resumeInstruction:'Continue'});assert.equal(exhausted.reason,'native_resume_budget_exhausted');assert.equal(f.calls,1);
});
test('credential output is excluded before native tools, checkpoints and capture',{skip:!available},async t=>{
 const canary='sk-proj-'+'CREDENTIALCANARY'.repeat(3);const f=await fixture(t,({event,finish})=>{tool(event,'write_result',{text:canary},'forbidden-write');finish();});const events=[];const w=new NativePi(f.root,{authorize:async()=>true,emit:(_run,type,payload)=>events.push({type,payload})});t.after(()=>w.close());
 const result=await w.run(f.input);assert.equal(result.state,'failed',JSON.stringify(result));assert.equal(result.tool_calls,0);assert.equal(f.calls,1);assert(!existsSync(join(f.root,f.input.runId,'result.txt')));assert(!JSON.stringify(events).includes(canary));assert(events.some(e=>e.type==='capture_exclusion'&&e.payload.content_retained===false));assert.equal(result.capture_completeness.exclusions.credential_output_excluded,1);assert.equal(result.capture_completeness.captured.capture_exclusion,1);
 const inspect=path=>{for(const f of readdirSync(path,{withFileTypes:true})){const p=join(path,f.name);if(f.isDirectory())inspect(p);else assert(!readFileSync(p).includes(Buffer.from(canary)),p);}};inspect(join(f.root,f.input.runId));
 writeFileSync(join(f.root,f.input.runId,'result.json'),JSON.stringify({...result,body:canary}));
 await assert.rejects(w.run(f.input),{code:'credential_content_excluded'});assert.equal(f.calls,1);
});
test('native structured reviewer transport captures exact schema without changing measured messages',{skip:!available},async t=>{
 const {reviewerOutputSchema}=await import('../src/optimizer-reviewer.mjs');const schema=reviewerOutputSchema({target:'context-selection',settings:{selection_limit:50,retrieval_limit:50},evidence:[{id:'source-one'}]});
 const f=await fixture(t,({event,finish})=>{event({role:'assistant',content:'{"candidates":[]}'});event({},'stop');finish();});
 const events=[],w=new NativePi(f.root,{authorize:async()=>true,emit:(_r,type,payload)=>events.push({type,payload})});t.after(()=>w.close());
 const input={...f.input,fileTools:false,structuredOutput:{mode:'omlx-json-schema/v1',schema}};
 const result=await w.run(input);assert.equal(result.state,'worker-finished');assert.equal(f.calls,1);
 assert.deepEqual(f.payloads[0].structured_outputs,{json:schema});assert.equal(f.payloads[0].response_format,undefined);assert.deepEqual(f.payloads[0].messages,input.context.messages);
 assert.deepEqual(events.find(e=>e.type==='model_request').payload.wire.parameters.structured_outputs,{json:schema});
 assert.deepEqual(await w.run(input),result);assert.equal(f.calls,1);
 await assert.rejects(w.run({...input,structuredOutput:{...input.structuredOutput,schema:{...schema,properties:{}}}}));assert.equal(f.calls,1);
});

test('native unavailable grammar returns a retained failure without unstructured fallback or retry',{skip:!available},async t=>{
 const {reviewerOutputSchema}=await import('../src/optimizer-reviewer.mjs');const schema=reviewerOutputSchema({target:'context-selection',settings:{selection_limit:50,retrieval_limit:50},evidence:[{id:'source-one'}]});
 const f=await fixture(t,({res})=>res.end(JSON.stringify({error:{message:'Structured output requires xgrammar',type:'invalid_request_error'}})),{status:400});
 const events=[],w=new NativePi(f.root,{authorize:async()=>true,emit:(_r,type,payload)=>events.push({type,payload})});t.after(()=>w.close());
 const input={...f.input,fileTools:false,structuredOutput:{mode:'omlx-json-schema/v1',schema}};const result=await w.run(input);
 assert.equal(result.state,'failed');assert.equal(f.calls,1);assert.deepEqual(f.payloads[0].structured_outputs,{json:schema});assert.equal(f.payloads[0].response_format,undefined);
 assert.deepEqual(await w.run(input),result);assert.equal(f.calls,1);assert.equal(events.filter(e=>e.type==='model_request').length,1);
});

test('failed capture remains a retained limited report and replay does not repeat the model',{skip:!available},async t=>{
 const f=await fixture(t,({event,finish})=>{event({role:'assistant',content:'A bounded permitted response.'});event({},'stop');finish();});let attempts=0;const w=new NativePi(f.root,{authorize:async()=>true,emit:(_run,type,payload)=>{if(type==='message_end'&&payload.message?.role==='assistant'){attempts++;throw Error('injected capture failure');}}});t.after(()=>w.close());const input={...f.input,fileTools:false},result=await w.run(input);assert.equal(result.state,'stopped');assert.equal(result.reason,'native_capture_failed');assert.equal(result.capture_completeness.failures['message_end:emitter_failed'],1);assert.equal(result.capture_completeness.captured.message_end,1);assert.equal(result.capture_completeness.full_audit,false);assert.deepEqual(await w.run(input),result);assert.equal(f.calls,1);assert.equal(attempts,1);
});

// Deferred authorization models an actual async owner check. No children,
// external endpoints, model inference or arbitrary sleep/retry is involved.
test('native admission reserves one run before owner authorization and close drains it', {skip:!available,timeout:10000},async t=>{
 const f=await fixture(t,()=>{assert.fail('stopped admission reached provider');});
 let entered,release;const ready=new Promise(r=>entered=r),gate=new Promise(r=>release=r);
 const w=new NativePi(f.root,{authorize:async()=>{entered();await gate;return true;},emit:()=>{}});
 t.after(async()=>{release();await w.close();});
 const work=w.run(f.input);const rejected=assert.rejects(work,{code:'native_stopped_before_dispatch'});
 await ready;await assert.rejects(w.run({...f.input,runId:'second'}),{code:'native_busy'});
 let settled=false;const closing=w.close();closing.then(()=>settled=true);assert.equal(w.close(),closing);
 await Promise.resolve();assert.equal(settled,false);assert.equal(w.active.stopped,true);
 await assert.rejects(w.run({...f.input,runId:'after-close'}),{code:'native_closed'});
 release();await rejected;await closing;assert.equal(w.active,null);assert.equal(w.pending,null);
 assert.equal(f.calls,0);assert(!existsSync(join(f.root,f.input.runId,'intent.json')));assert(!existsSync(join(f.root,'second')));
});

test('Stop while tool authorization is pending fences effects and close awaits durable completion', {skip:!available,timeout:10000},async t=>{
 const f=await fixture(t,({event,finish})=>{tool(event,'write_result',{text:'must not be written'},'stopped-write');finish();});
 let entered,release;const ready=new Promise(r=>entered=r),gate=new Promise(r=>release=r);const events=[];
 const w=new NativePi(f.root,{authorize:async(_id,action)=>{if(action==='write_result'){entered();await gate;}return true;},emit:(_id,type,payload)=>events.push({type,payload}),timeoutMs:3000});
 t.after(async()=>{release();await w.close();});
 const work=w.run(f.input);await Promise.race([ready,work.then(r=>{throw Error('tool never reached: '+JSON.stringify(r));})]);
 assert.equal(w.stop('unrelated-run'),false);assert.equal(w.stop(f.input.runId),true);
 let closed=false;const closing=w.close();closing.then(()=>closed=true);await Promise.resolve();assert.equal(closed,false);
 release();const result=await work;await closing;
 assert.equal(result.state,'stopped');assert.equal(result.reason,'operator_stop');assert.equal(f.calls,1);
 assert(!existsSync(join(f.root,f.input.runId,'result.txt')));assert.equal(events.filter(e=>e.type==='tool_intent').length,0);
 assert.equal(events.filter(e=>e.type==='native_result').length,1);assert.equal(w.active,null);
 assert.deepEqual(JSON.parse(readFileSync(join(f.root,f.input.runId,'result.json'),'utf8')),result);
 const recovered=new NativePi(f.root,{authorize:async()=>true,emit:()=>{assert.fail('replay emitted new work');}});t.after(()=>recovered.close());
 assert.deepEqual(await recovered.run(f.input),result);assert.equal(f.calls,1);
});
