import test from 'node:test';import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,readFileSync} from 'node:fs';import {join} from 'node:path';import {tmpdir} from 'node:os';import {fileURLToPath} from 'node:url';import {execFile} from 'node:child_process';
import {Runtime} from '../src/runtime.mjs';import {Application} from '../src/application.mjs';import {startServer} from '../src/server.mjs';import {diagnosticBundle,DIAGNOSTIC_LIMITS} from '../src/diagnostics.mjs';import {hash} from '../src/contract.mjs';
const canary='UNLABELLED_PRIVATE_CANARY_8675309';
function setup(t){const root=mkdtempSync(join(tmpdir(),'hapa-diagnostics-')),rt=new Runtime(root);t.after(()=>{rt.close();rmSync(root,{recursive:true,force:true});});return {root,rt,app:new Application(rt)};}
test('diagnostics exports bounded reproducible versioned metadata without arbitrary secret bodies or paths',t=>{
 const {rt,app,root}=setup(t),mount=rt.dispatch('mount',{avatar_id:'fixture-avatar-red'});const task=rt.dispatch('turn',{request_id:'diagnostic-fixture',mount_id:mount.id,text:canary});
 rt.j.put('chat-turn',{id:canary,state:canary,input:canary,response:canary,native_checkpoint:root+'/'+canary,profile_id:canary,context_digest:'a'.repeat(64),policy_digest:'b'.repeat(64),reason:canary,run_id:canary});
 app.conversation={config:{profiles:{untrusted:{id:canary,modelId:canary,baseUrl:'http://'+canary,contextWindow:8192,maxTokens:512}},worker:{source:{path:root}}}};
 app.modelStatus={snapshot:()=>({observed_at:100,age_ms:0,stale:false,profiles:[{profile_id:canary,residency:canary,runtime_version:canary,memory:{model_allocation_bytes:123},queue:{active:1,waiting:null}}]}),refresh(){throw Error('No owner/network/model probe allowed');}};
 const options={now:()=>1234,memoryUsage:()=>({rss:1024,heapUsed:512,external:0})},before=rt.j.db.prepare('SELECT count(*) n FROM events').get().n;
 const a=diagnosticBundle(app,options),b=diagnosticBundle(app,options),body=JSON.stringify(a,null,2);assert.deepEqual(a,b);assert.equal(a.digest,hash(a.payload));assert(!body.includes(canary));assert(!body.includes(root));assert(!body.includes(task.task_id));assert.equal(a.payload.state.turns.records[0].context_digest,'a'.repeat(64));assert.equal(a.payload.models.profiles[0].residency,'unknown');assert.equal(a.payload.runtime.system_memory_pressure,null);assert.equal(a.payload.build.manifest.digest,a.payload.build.digest);assert(a.payload.build.ui_manifest.files.some(f=>f.path==='public/app.js'));assert.equal(rt.j.db.prepare('SELECT count(*) n FROM events').get().n,before);assert(Buffer.byteLength(body)+1<=DIAGNOSTIC_LIMITS.bytes);
});
test('diagnostics projects last pressure observation without probing or exporting arbitrary fields',t=>{
 const {app}=setup(t);app.modelStatus={snapshot:()=>({system_memory_pressure:{source:'macos-kern.memorystatus_vm_pressure_level',level:'warning',raw_code:2,observed_at:1000,age_ms:11000,stale:true,reason:null,raw_output:canary}}),refresh(){throw Error('probe forbidden');}};
 const d=diagnosticBundle(app);assert.deepEqual(d.payload.runtime.system_memory_pressure,{source:'macos-kern.memorystatus_vm_pressure_level',level:'warning',raw_code:2,observed_at:1000,age_ms:11000,stale:true,reason:null});assert(!JSON.stringify(d).includes(canary));
 app.modelStatus.snapshot=()=>({system_memory_pressure:{source:canary,level:canary,raw_code:canary,reason:canary}});const unknown=diagnosticBundle(app).payload.runtime.system_memory_pressure;assert.equal(unknown.level,'unknown');assert.equal(unknown.raw_code,null);assert.equal(unknown.stale,true);assert(!JSON.stringify(unknown).includes(canary));
});
test('diagnostic row limits report omitted records rather than silently implying complete coverage',t=>{
 const {rt,app}=setup(t);for(let i=0;i<125;i++)rt.j.put('chat-turn',{id:'turn-'+i,state:'failed',input:canary,reason:canary,context_digest:'c'.repeat(64)});
 const d=diagnosticBundle(app);assert.equal(d.payload.state.turns.total,125);assert.equal(d.payload.state.turns.records.length,100);assert.equal(d.payload.state.turns.omitted,25);assert.equal(d.payload.state.turns.counts.failed,125);assert.equal(d.payload.models.observed_at,null);assert.equal(d.payload.models.stale,true);
});
test('authenticated API, application and existing CLI share the diagnostic contract without launching another service',async t=>{
 const root=mkdtempSync(join(tmpdir(),'hapa-diagnostic-http-')),server=await startServer({root});t.after(async()=>{await server.close();rmSync(root,{recursive:true,force:true});});
 const url=server.url+'/v1/harness/diagnostics';assert.equal((await fetch(url)).status,401);const token=readFileSync(join(root,'operator.token'),'utf8');
 const response=await fetch(url,{headers:{Authorization:'Bearer '+token}});assert.equal(response.status,200);const report=await response.json();assert.equal(report.digest,hash(report.payload));assert(!JSON.stringify(report).includes(token));
 // One file-based CLI child, depth1, explicit args/minimal environment,10s lease,
 // SIGKILL cleanup owned by execFile; no shell, GUI, loader or retry inheritance.
 const child=execFile(process.execPath,[fileURLToPath(new URL('../src/cli.mjs',import.meta.url)),'diagnostics'],{shell:false,env:{PATH:'/usr/bin:/bin',HAPA_HARNESS_STATE:root},timeout:10000,killSignal:'SIGKILL',maxBuffer:1048576},()=>{});
 let output='';child.stdout.on('data',b=>{output+=b;});const result=await new Promise((resolve,reject)=>{child.once('error',reject);child.once('close',(code,signal)=>resolve({code,signal}));});assert.equal(result.code,0);assert.equal(result.signal,null);assert.throws(()=>process.kill(child.pid,0),{code:'ESRCH'});const cli=JSON.parse(output);assert.equal(cli.digest,hash(cli.payload));assert.equal(cli.payload.build.digest,report.payload.build.digest);assert.equal(cli.payload.state.journal.sequence,report.payload.state.journal.sequence);
 const app=new Application(server.rt);await assert.rejects(app.execute('diagnostics',{path:root}),{code:'invalid_fields'});assert((await app.execute('capabilities')).operations.includes('diagnostics'));
});
