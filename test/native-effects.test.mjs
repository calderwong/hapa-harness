import test from 'node:test';import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';import {createServer} from 'node:http';
import {mkdtempSync,mkdirSync,rmSync,writeFileSync,readFileSync,existsSync,symlinkSync,realpathSync} from 'node:fs';
import {join} from 'node:path';import {tmpdir} from 'node:os';import {fileURLToPath} from 'node:url';
import {NativePi,PI_ROOT} from '../src/native-pi.mjs';import {hash} from '../src/contract.mjs';
import {writeNativeResult,inspectNativeEffects} from '../src/native-effects.mjs';
const available=existsSync(PI_ROOT+'/package.json');
// One test owner -> one explicit file-based Node child -> no descendants.
// No inherited exec flags or NODE_OPTIONS, shell, GUI, restart or model server.
// Two serial crash units, 10s each plus 2s kill/exit reserve; <2MiB retained per
// temporary unit including native checkpoint, effect inode and metadata.
test('actual Pi process kill preserves atomic effects and repeatable inspection without tool replay',{skip:!available,timeout:25000},async t=>{
 if(process.env.HAPA_NATIVE_CRASH_CHILD)throw Error('Child may not enter orchestrator');
 const root=mkdtempSync(join(tmpdir(),'hapa-native-crash-'));let calls=0,child=null,exitPromise;
 const server=createServer(async(req,res)=>{for await(const _ of req){}calls++;res.writeHead(200,{'Content-Type':'text/event-stream'});
  for(const [delta,finish_reason] of [[{role:'assistant',tool_calls:[{index:0,id:'write-once',type:'function',function:{name:'write_result',arguments:JSON.stringify({text:'Preserved native artifact\n'})}}]},null],[{},'tool_calls']])res.write('data: '+JSON.stringify({id:'fixture',object:'chat.completion.chunk',created:1,model:'fixture',choices:[{index:0,delta,finish_reason}]})+'\n\n');res.end('data: [DONE]\n\n');
 });await new Promise(r=>server.listen(0,'127.0.0.1',r));
 t.after(async()=>{if(child&&child.exitCode===null&&child.signalCode===null){child.kill('SIGKILL');await exitPromise;}server.closeAllConnections();await new Promise(r=>server.close(r));rmSync(root,{recursive:true,force:true});});
 for(const boundary of ['tool_effect_prepared','tool_effect_published']){
  const unit=join(root,boundary);mkdirSync(unit,{mode:0o700});const messages=[{role:'system',content:'Synthetic native lifecycle fixture.'},{role:'user',content:'Write the assigned artifact.'}];
  const input={runId:'crash-run',fileTools:true,context:{fixture:true,messages,messages_digest:hash(messages),input_tokens:100},profile:{id:'fixture',modelId:'fixture',baseUrl:`http://127.0.0.1:${server.address().port}/v1`,maxTokens:128,contextWindow:8192}};
  const inputPath=join(unit,'input.json');writeFileSync(inputPath,JSON.stringify(input),{mode:0o600});
  child=spawn(process.execPath,[fileURLToPath(new URL('helpers/native-kill-child.mjs',import.meta.url)),unit,inputPath,boundary],{shell:false,env:{PATH:'/usr/bin:/bin:/opt/homebrew/bin',HOME:unit,TMPDIR:tmpdir(),HAPA_NATIVE_CRASH_CHILD:'1'},stdio:['ignore','pipe','pipe']});
  let output='';for(const stream of [child.stdout,child.stderr])stream.on('data',b=>{if(output.length<8192)output+=b;});
  exitPromise=new Promise((resolve,reject)=>{child.once('error',reject);child.once('close',(code,signal)=>resolve({code,signal}));});
  const timer=setTimeout(()=>child.kill('SIGKILL'),10000);let exit;try{exit=await exitPromise;}finally{clearTimeout(timer);}
  assert.equal(exit.signal,'SIGKILL',output);assert.equal(JSON.parse(readFileSync(join(unit,'injected-crash.json'))).boundary,boundary);
  assert.throws(()=>process.kill(child.pid,0),{code:'ESRCH'});assert(!existsSync(join(unit,'crash-run','result.json')));
  const recovered=new NativePi(unit,{authorize:async()=>true,emit:()=>{throw Error('No effect emission on inspection');}});
  const effects=recovered.inspectEffects('crash-run');assert.equal(effects.length,1);
  assert.equal(effects[0].state,boundary==='tool_effect_prepared'?'not_published':'published_receipt_missing');
  assert.equal(effects[0].body,boundary==='tool_effect_prepared'?null:'Preserved native artifact\n');
  assert.deepEqual(recovered.inspectEffects('crash-run'),effects);await assert.rejects(recovered.run(input),{code:'native_outcome_unknown'});await recovered.close();
  assert.equal(calls,boundary==='tool_effect_prepared'?1:2);
 }
});

test('native effect inspection refuses corruption and symlinks, preserves exclusive writes and exact retries',()=>{
 const base=realpathSync(mkdtempSync(join(tmpdir(),'hapa-effect-boundary-'))),root=join(base,'run');mkdirSync(root,{mode:0o700});
 try{
  const input={runId:'run',callId:'one',text:'durable\n'},events=[];
  const receipt=writeNativeResult(root,root,input,(type,payload)=>events.push({type,payload}));
  assert.equal(inspectNativeEffects(base,'run')[0].state,'committed');
  assert.deepEqual(writeNativeResult(root,root,input,()=>{throw Error('must not reemit');}),receipt);
  assert.throws(()=>writeNativeResult(root,root,{...input,text:'changed'},()=>{}),{code:'native_effect_conflict'});
  assert.throws(()=>writeNativeResult(root,root,{...input,callId:'other'},()=>{}),{code:'native_effect_already_exists'});
  const path=join(root,'result.txt');writeFileSync(path,'tampered');assert.throws(()=>inspectNativeEffects(base,'run'),{code:'native_effect_conflict'});
  rmSync(path);symlinkSync(join(base,'outside'),path);writeFileSync(join(base,'outside'),'durable\n',{mode:0o600});
  assert.throws(()=>inspectNativeEffects(base,'run'),{code:'native_effect_boundary'});
  assert.deepEqual(events.map(e=>e.type),['tool_intent','tool_effect_prepared','tool_effect_published','tool_receipt']);
 }finally{rmSync(base,{recursive:true,force:true});}
});
