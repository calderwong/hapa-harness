import test from 'node:test';import assert from 'node:assert/strict';import {createServer} from 'node:http';
import {mkdtempSync,rmSync,readFileSync,existsSync,writeFileSync,readdirSync} from 'node:fs';import {join} from 'node:path';import {tmpdir} from 'node:os';
import {NativePi,PI_ROOT} from '../src/native-pi.mjs';import {hash} from '../src/contract.mjs';
const available=existsSync(PI_ROOT+'/package.json');
async function fixture(t,behavior){
 const root=mkdtempSync(join(tmpdir(),'hapa-native-pi-'));let calls=0;const payloads=[];
 const server=createServer(async(req,res)=>{let raw='';for await(const b of req)raw+=b;const body=JSON.parse(raw);payloads.push(body);calls++;
  res.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-cache'});
  const event=(delta,finish_reason=null)=>res.write('data: '+JSON.stringify({id:'fixture-'+calls,object:'chat.completion.chunk',created:1,model:'fixture-model',choices:[{index:0,delta,finish_reason}]})+'\n\n');
  const finish=()=>{res.write('data: [DONE]\n\n');res.end();};behavior({calls,body,event,finish,res});
 });await new Promise(r=>server.listen(0,'127.0.0.1',r));
 t.after(async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));rmSync(root,{recursive:true,force:true});});
 const messages=[{role:'system',content:'Synthetic native SDK lifecycle qualification. Use only supplied tools.'},{role:'user',content:'Write exactly qualified followed by a newline to result.txt, read it, and report.'}];
 const input={runId:'run-fixture-1',context:{fixture:true,messages,messages_digest:hash(messages),input_tokens:100},profile:{id:'fixture-model-profile',modelId:'fixture-model',baseUrl:`http://127.0.0.1:${server.address().port}/v1`,maxTokens:512,contextWindow:8192},fileTools:true,expectedText:'qualified\n'};
 return {root,input,payloads,get calls(){return calls;}};
}
function tool(event,name,args,id){event({role:'assistant',tool_calls:[{index:0,id,type:'function',function:{name,arguments:JSON.stringify(args)}}]});event({},'tool_calls');}
test('actual Pi SDK native tool loop has durable exact artifact, original result replay and confined tools',{skip:!available},async t=>{
 const f=await fixture(t,({calls,event,finish})=>{if(calls===1)tool(event,'write_result',{text:'qualified\n'},'call-write');else if(calls===2)tool(event,'read_result',{},'call-read');else {event({role:'assistant',content:'Created and read result.txt.'});event({},'stop');}finish();});
 const events=[];const w=new NativePi(f.root,{authorize:async()=>true,emit:(_r,type,payload)=>events.push({type,payload})});t.after(()=>w.close());
 const result=await w.run(f.input);assert.equal(result.state,'worker-finished',JSON.stringify(result));assert.equal(result.verification.status,'passed');assert.equal(result.tool_calls,2);assert.equal(f.calls,3);
 assert.deepEqual(f.payloads[0].tools.map(t=>t.function.name).sort(),['read_result','write_result']);assert.equal(f.payloads[0].chat_template_kwargs.enable_thinking,false);
 assert.equal(readFileSync(join(f.root,f.input.runId,'result.txt'),'utf8'),'qualified\n');assert(existsSync(result.native_checkpoint));
 assert(events.findIndex(e=>e.type==='tool_intent')<events.findIndex(e=>e.type==='tool_receipt'));
 assert.deepEqual(await w.run(f.input),result);assert.equal(f.calls,3);
 await assert.rejects(w.run({...f.input,expectedText:'changed'}),{code:'native_run_conflict'});
});
test('native stop aborts same SDK request, retains durable stopped result and does not retry',{skip:!available},async t=>{
 let observed;const waiting=new Promise(r=>observed=r);const f=await fixture(t,({event})=>{event({role:'assistant',content:'Beginning'});observed();});
 const w=new NativePi(f.root,{authorize:async()=>true,emit:()=>{},timeoutMs:3000});t.after(()=>w.close());
 const work=w.run({...f.input,fileTools:false});let deadline;try{await Promise.race([waiting,work.then(r=>{throw Error('run settled before dispatch: '+JSON.stringify(r));}),new Promise((_,reject)=>{deadline=setTimeout(()=>reject(Error('fixture dispatch deadline')),4000);})]);}finally{clearTimeout(deadline);}
 const start=Date.now();assert.equal(w.stop(f.input.runId),true);
 const result=await work;assert.equal(result.state,'stopped');assert(Date.now()-start<2500);assert.equal(f.calls,1);assert.equal(w.active,null);
});
test('grant revocation after native write prevents further reads and presentation; ambiguous intent never redispatches',{skip:!available},async t=>{
 let allowed=true;const f=await fixture(t,({event,finish})=>{tool(event,'write_result',{text:'qualified\n'},'call-write');finish();});
 const w=new NativePi(f.root,{authorize:async()=>allowed,emit:(_r,type)=>{if(type==='tool_receipt')allowed=false;}});t.after(()=>w.close());
 const result=await w.run(f.input);assert.notEqual(result.state,'worker-finished');assert.equal(f.calls,1);assert.equal(result.verification?.status,'passed');
 await assert.rejects(w.run(f.input),{code:'native_authority_revoked'});
 allowed=true;const next={...f.input,runId:'ambiguous'};const dir=join(f.root,'ambiguous');(await import('node:fs')).mkdirSync(dir,{mode:0o700});writeFileSync(join(dir,'intent.json'),JSON.stringify({input_digest:hash(next)}),{mode:0o600});
 await assert.rejects(w.run(next),{code:'native_outcome_unknown'});assert.equal(f.calls,1);
});
