import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync,rmSync,readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Runtime } from '../src/runtime.mjs';
import { Application } from '../src/application.mjs';
import { id } from '../src/contract.mjs';
function setup(t,opts={}){const root=mkdtempSync(join(tmpdir(),'hapa-harness-test-'));let now=1000;const r=new Runtime(root,{clock:()=>now,...opts});t.after(()=>{r.close();rmSync(root,{recursive:true,force:true});});const m=r.dispatch('mount',{avatar_id:'fixture-avatar-red'});return {r,root,m,step:()=>{now+=10000;return r.tick();},start:(mode='normal')=>r.dispatch('turn',{request_id:id('request'),mount_id:m.id,text:'Create a blue result',fixture_mode:mode})};}
function drain(s){for(let i=0;i<16;i++)s.step();}
test('unsupported worker reports the missing contract and cannot silently dispatch',async t=>{
 const {r,m}=setup(t),app=new Application(r);
 const {workers,native_conversation,native_worker}=await app.execute('capabilities');
 const b=workers.bionic;
 assert.equal(b.version,'1.1.7+7');
 assert.equal(b.support,'unsupported-by-harness');
 assert.equal(b.enabled,false);
 assert.equal(b.inference_fallback,false);
 for(const key of ['start','observe','inspect','steer','cancel','resume','replay','artifacts'])
  assert.equal(b[key],'unverified');
 assert.equal(native_conversation.worker,'pi:0.80.2');
 assert.equal(native_worker.configured,false);
 const input={worker:'bionic',mount_id:m.id,request_id:'unsupported',text:'synthetic'};
 await assert.rejects(app.execute('native-task',input),{code:'native_conversation_unavailable'});
 await assert.rejects(app.execute('turn',input),{code:'invalid_fields'});
 assert.equal(r.j.all('task').length,0);
 assert.equal(r.j.all('chat-turn').length,0);
});
test('T09/T12 admission is atomic and exact retries return existing identity',t=>{const s=setup(t);const input={request_id:'stable-request',mount_id:s.m.id,text:'Hello'};const a=s.r.dispatch('turn',input);assert.deepEqual(s.r.dispatch('turn',input),a);assert.equal(s.r.j.all('task').length,1);assert.throws(()=>s.r.dispatch('turn',{...input,text:'Changed'}),{code:'request_conflict'});assert.equal(s.r.j.pending(),s.r.j.events().length);});
test('T21 worker finished is separate from verification and success',t=>{const s=setup(t),a=s.start();const states=[];for(let i=0;i<7;i++){s.step();states.push(s.r.task(a.task_id).state);}assert(states.includes('worker-finished'));assert(states.includes('verifying'));const result=s.r.inspect(a.task_id);assert.equal(result.state,'succeeded');assert.equal(result.presentations.length,1);assert(result.runs[0].verification.ok);});
for(const mode of ['bad-artifact','false-success'])test(`T21 ${mode} cannot pass verification`,t=>{const s=setup(t),a=s.start(mode);drain(s);assert.equal(s.r.task(a.task_id).state,'failed');assert.equal(s.r.inspect(a.task_id).presentations.length,0);});
test('T09 status does not cancel task; late completion is linked',t=>{const s=setup(t),a=s.start();s.step();s.r.dispatch('turn',{request_id:id('req'),mount_id:s.m.id,conversation_id:a.conversation_id,text:'How is it going?',kind:'status',task_id:a.task_id});assert.equal(s.r.task(a.task_id).generation,1);drain(s);const p=s.r.inspect(a.task_id).presentations;assert.equal(p.length,2);assert(p.some(x=>x.kind==='status'));assert(p.some(x=>x.kind==='linked-completion'));});
test('T10 steering preserves late receipts and only current intent presents',t=>{const s=setup(t),a=s.start();s.step();s.step();const run=s.r.j.get('run',s.r.task(a.task_id).active_run_id);s.r.worker.advance(run.id,100000); // receiver committed, host has not received
 s.r.dispatch('steer',{request_id:id('req'),task_id:a.task_id,expected_generation:1,text:'Make it green'});drain(s);const result=s.r.inspect(a.task_id);assert.equal(result.generation,2);assert.equal(result.state,'succeeded');assert.equal(result.effects.filter(x=>x.receipt).length,2);assert.equal(result.presentations.length,1);assert.match(result.presentations[0].body,/green/);assert.equal(result.guidance.applied,true);});
test('T11 queued cancellation prevents dispatch',t=>{const s=setup(t),a=s.start();s.r.dispatch('stop',{request_id:id('req'),task_id:a.task_id});drain(s);assert.equal(s.r.task(a.task_id).state,'cancelled');assert.equal(s.r.worker.db.prepare('SELECT count(*) n FROM jobs').get().n,0);});
test('T11 active stop reconciles authentic receipt without presenting',t=>{const s=setup(t),a=s.start();s.step();s.step();const run=s.r.j.get('run',s.r.task(a.task_id).active_run_id);s.r.worker.advance(run.id,100000);s.r.dispatch('stop',{request_id:id('req'),task_id:a.task_id});drain(s);const v=s.r.inspect(a.task_id);assert.equal(v.state,'cancelled');assert.equal(v.effects.filter(e=>e.receipt).length,1);assert.equal(v.presentations.length,0);});
test('T12 unknown effects remain unknown and are never repeated',t=>{const s=setup(t),a=s.start('unknown');drain(s);assert.equal(s.r.task(a.task_id).state,'outcome-unknown');assert.equal(s.r.inspect(a.task_id).runs[0].dispatch_attempts,1);});
test('T13 spool backpressure rejects before durable admission; Stop reserve remains',t=>{const s=setup(t),a=s.start();s.r.j.maxPending=s.r.j.pending();assert.throws(()=>s.start(),{code:'spool_full'});assert.equal(s.r.j.all('task').length,1);s.r.dispatch('stop',{request_id:id('req'),task_id:a.task_id});drain(s);assert.equal(s.r.task(a.task_id).state,'cancelled');});
test('T16 host provenance cannot be asserted by request payload',t=>{const s=setup(t);assert.throws(()=>s.r.dispatch('turn',{request_id:'spoof',mount_id:s.m.id,text:'hello',recorded_by:'human-admin'}),{code:'invalid_fields'});s.start();for(const e of s.r.j.events()){assert.match(e.provenance.recorded_by,/^os-user:/);assert.equal(e.provenance.producer_model.value,null);assert.equal(e.provenance.producer_model.reason,e.provenance.run_id?'not applicable: deterministic fixture':'not applicable: host operation');}});
test('T09 exact mounts; missing owner never becomes empty memory',t=>{const s=setup(t);assert.throws(()=>s.r.dispatch('mount',{avatar_id:'Red'}),{code:'exact_avatar_unavailable'});assert.equal(s.r.dispatch('memory',{mount_id:s.m.id}).records,null);});
test('T10 stale steering conflicts, duplicate control is idempotent',t=>{const s=setup(t),a=s.start();const control={request_id:'steer-once',task_id:a.task_id,expected_generation:1,text:'Green'};const first=s.r.dispatch('steer',control);assert.deepEqual(s.r.dispatch('steer',control),first);assert.throws(()=>s.r.dispatch('steer',{...control,request_id:'stale'}),{code:'generation_conflict'});});
test('T09 duplicate delivery produces one receipt and one final',t=>{const s=setup(t),a=s.start('duplicate');s.step();s.step();const run=s.r.j.get('run',s.r.task(a.task_id).active_run_id);let job=s.r.worker.advance(run.id,100000);job.events.push({...job.events.at(-1)});s.r.worker.save(job);drain(s);assert.equal(s.r.inspect(a.task_id).presentations.length,1);assert.equal(s.r.j.events().filter(e=>e.type==='worker_effect').length,1);});
test('T12 repeated recovery retains stable IDs, pending outbox and accepted effects',t=>{const s=setup(t),a=s.start();s.step();s.step();for(let i=0;i<2;i++){const run=s.r.j.get('run',s.r.task(a.task_id).active_run_id);s.r.worker.advance(run.id,100000+i*1000);const other=new Runtime(s.root,{clock:()=>200000+i*10000});try{other.tick();}finally{other.close();}}drain(s);assert.equal(s.r.task(a.task_id).state,'succeeded');assert.equal(s.r.inspect(a.task_id).effects.filter(x=>x.receipt).length,1);assert.equal(readdirSync(join(s.root,'fixture')).filter(x=>x.endsWith('.json')).length,1);});
