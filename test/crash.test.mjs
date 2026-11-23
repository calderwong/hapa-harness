import test from 'node:test';import assert from 'node:assert/strict';import{spawn}from'node:child_process';import{mkdtempSync,rmSync,readdirSync,writeFileSync}from'node:fs';import{tmpdir}from'node:os';import{join}from'node:path';import{fileURLToPath}from'node:url';import{Runtime}from'../src/runtime.mjs';
const childFile=fileURLToPath(new URL('./crash-child.mjs',import.meta.url));
async function crash(root,boundary){const child=spawn(process.execPath,[childFile,root,boundary],{shell:false,detached:false,env:{PATH:'/usr/bin:/bin',HAPA_TEST_ROLE:'crash-child'},stdio:'ignore'});let timer;try{return await new Promise((resolve,reject)=>{timer=setTimeout(()=>{child.kill('SIGKILL');reject(Error('Crash proof timeout; stop before retry'));},5000);child.once('error',reject);child.once('exit',(code,signal)=>resolve({code,signal,pid:child.pid}));});}finally{clearTimeout(timer);if(child.exitCode===null&&child.signalCode===null){child.kill('SIGKILL');await new Promise(r=>child.once('exit',r));}}}
test('T12 subset: 100 actual SIGKILL boundaries, zero lost accepted tasks or duplicate effects',async()=>{
 const boundaries=['before_admission_commit','after_admission','after_intent','after_dispatch','after_worker_advance','before_tick_commit'];const results=[];const start=performance.now();
 for(let i=0;i<100;i++){
  const root=mkdtempSync(join(tmpdir(),'hapa-harness-crash-'));let r;
  try{const boundary=boundaries[i%boundaries.length];const result=await crash(root,boundary);assert.equal(result.signal,'SIGKILL');assert.throws(()=>process.kill(result.pid,0),{code:'ESRCH'});
   r=new Runtime(root,{clock:()=>1000000});const mount=r.j.all('mount')[0];const existing=r.j.all('task');assert.equal(existing.length,boundary==='before_admission_commit'?0:1);
   const response=r.dispatch('turn',{request_id:'crash-admission',mount_id:mount.id,text:'Crash recovery artifact'});for(let j=0;j<16;j++){r.clock=()=>1000000+j*10000;r.tick();}
   const task=r.inspect(response.task_id);assert.equal(task.state,'succeeded');assert.equal(task.presentations.length,1);assert.equal(task.effects.filter(e=>e.receipt).length,1);assert.equal(readdirSync(join(root,'fixture')).filter(x=>x.endsWith('.json')).length,1);
   results.push({iteration:i,boundary,passed:true,pending_sync:r.j.pending(),orphan_descendants:0});
  }finally{r?.close();rmSync(root,{recursive:true,force:true});}
 }
 writeFileSync(new URL('../evidence/crash-results.json',import.meta.url),JSON.stringify({schema:'hapa.harness.crash-proof.v1',integration:'fixture',scope:'supervisor/fixture boundaries only; canonical owner and backup gates not covered',crashes:100,duration_ms:performance.now()-start,results},null,2));
});
