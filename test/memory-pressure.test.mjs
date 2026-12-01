import test from 'node:test';import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';import {PassThrough} from 'node:stream';
import {spawn} from 'node:child_process';
import {MemoryPressure,PRESSURE_SOURCE,pressureSnapshot} from '../src/memory-pressure.mjs';
import {ModelStatus} from '../src/model-status.mjs';

function fixture({output='1\n',exit=0,hang=false,ignoreTerm=false,ignoreKill=false}={}){
 const calls=[],kills=[],child=new EventEmitter();child.stdout=new PassThrough();child.stderr=new PassThrough();child.kill=signal=>{kills.push(signal);if((signal==='SIGTERM'&&!ignoreTerm)||(signal==='SIGKILL'&&!ignoreKill))queueMicrotask(()=>child.emit('close',null));return true;};
 return {calls,kills,child,spawnImpl:(...args)=>{calls.push(args);if(!hang)queueMicrotask(()=>{child.stdout.write(output);child.emit('close',exit);});return child;}};
}
test('pressure maps dispatch flags, bounds output, retains unknown and uses exact isolated command',async()=>{
 for(const [output,level,reason] of [['1\n','normal',null],['2\n','warning',null],['4\n','critical',null],['0\n','unknown','unmapped_level'],['3','unknown','unmapped_level'],['999','unknown','unmapped_level'],['secret','unknown','invalid_response'],['1\n2','unknown','invalid_response'],['4294967296','unknown','invalid_response'],['x'.repeat(4097),'unknown','output_bound']]){
  const f=fixture({output}),p=new MemoryPressure({platform:'darwin',spawnImpl:f.spawnImpl,now:()=>100});const value=await p.read();assert.equal(value.level,level);assert.equal(value.reason,reason);assert.equal(p.child,null);assert.equal(f.calls.length,1);
  assert.deepEqual(f.calls[0],['/usr/sbin/sysctl',['-n','kern.memorystatus_vm_pressure_level'],{shell:false,detached:false,windowsHide:true,stdio:['ignore','pipe','pipe'],env:{LC_ALL:'C',HAPA_HARNESS_PROCESS_ROLE:'memory-pressure-query'}}]);assert(!JSON.stringify(value).includes('secret'));await p.close();
 }
 const denied=fixture({output:'1',exit:1}),p=new MemoryPressure({platform:'darwin',spawnImpl:denied.spawnImpl});assert.equal((await p.read()).reason,'query_failed');await p.close();
 const failed=new MemoryPressure({platform:'darwin',spawnImpl:()=>{throw Error('private spawn error');}});assert.equal((await failed.read()).reason,'query_failed');await failed.close();assert.equal(failed.stop,null);
 const unsupported=new MemoryPressure({platform:'linux',spawnImpl:()=>{throw Error('must not spawn');}});assert.equal((await unsupported.read()).reason,'unsupported_platform');await unsupported.close();
});
test('pressure cancellation coalesces, waits for close and escalates one exact child without retry',async()=>{
 const f=fixture({hang:true,ignoreTerm:true}),p=new MemoryPressure({platform:'darwin',spawnImpl:f.spawnImpl}),controller=new AbortController();const a=p.read({signal:controller.signal});assert.equal(p.read(),a);controller.abort();assert.notEqual(p.child,null);const result=await a;assert.equal(result.reason,'cancelled');assert.equal(p.child,null);assert.deepEqual(f.kills,['SIGTERM','SIGKILL']);assert.equal(f.calls.length,1);await p.close();assert.equal((await p.read()).reason,'closed');
});
test('pressure timeout and unconfirmed cleanup stay unknown and prevent overlapping children',async()=>{
 const f=fixture({hang:true}),p=new MemoryPressure({platform:'darwin',spawnImpl:f.spawnImpl});assert.equal((await p.read()).reason,'timeout');assert.equal(p.child,null);await p.close();
 const stuck=fixture({hang:true,ignoreTerm:true,ignoreKill:true}),q=new MemoryPressure({platform:'darwin',spawnImpl:stuck.spawnImpl}),controller=new AbortController();const job=q.read({signal:controller.signal});controller.abort();assert.equal((await job).reason,'cleanup_unconfirmed');assert.equal((await q.read()).reason,'cleanup_unconfirmed');assert.equal(stuck.calls.length,1);assert.notEqual(q.child,null);stuck.child.emit('close',null);assert.equal(q.child,null);await q.close();
});
test('model status owns one explicit pressure query, ages it and shutdown cancels without refresh loops',async()=>{
 let now=1000;const f=fixture(),p=new MemoryPressure({platform:'darwin',spawnImpl:f.spawnImpl,now:()=>now}),m=new ModelStatus({}, {now:()=>now,pressure:p});assert.equal(m.snapshot().system_memory_pressure.reason,'not_observed');assert.equal(f.calls.length,0);
 const [a,b]=await Promise.all([m.refresh(),m.refresh()]);assert.deepEqual(a,b);assert.equal(a.system_memory_pressure.level,'normal');assert.equal(a.system_memory_pressure.raw_code,1);assert.equal(a.system_memory_pressure.stale,false);await m.refresh();assert.equal(f.calls.length,1);now=11000;assert.equal(m.snapshot().system_memory_pressure.stale,true);assert.equal(m.snapshot().system_memory_pressure.age_ms,10000);assert.equal(f.calls.length,1);await m.close();
 const slow=fixture({hang:true}),owner=new ModelStatus({}, {pressure:new MemoryPressure({platform:'darwin',spawnImpl:slow.spawnImpl})});const read=owner.refresh();await owner.close();assert.equal((await read).system_memory_pressure.reason,'cancelled');assert.equal(slow.calls.length,1);assert.deepEqual(slow.kills,['SIGTERM']);
 assert.equal(pressureSnapshot(null).raw_code,null);
});
test('actual macOS kernel query exits its sole native child without files or a watcher',{skip:process.platform!=='darwin'},async()=>{
 let child;const p=new MemoryPressure({spawnImpl:(...args)=>{child=spawn(...args);return child;}});const value=await p.read();await p.close();assert.equal(value.source,PRESSURE_SOURCE);assert(['normal','warning','critical'].includes(value.level),JSON.stringify(value));assert.equal(value.reason,null);assert.equal(p.child,null);assert.throws(()=>process.kill(child.pid,0),{code:'ESRCH'});
});
