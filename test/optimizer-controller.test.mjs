import test from 'node:test';import assert from 'node:assert/strict';import {mkdtempSync,rmSync} from 'node:fs';import {tmpdir} from 'node:os';import {join} from 'node:path';
import {Runtime} from '../src/runtime.mjs';import {OptimizerWorkflow,REVIEW_POLICY} from '../src/optimizer-workflow.mjs';import {OptimizerController,substantive} from '../src/optimizer-controller.mjs';import {hash} from '../src/contract.mjs';
function setup(t,{enabled=true,host=true}={}){
 let now=Date.UTC(2026,10,23,10),waiting=false,dispatches=0;const root=mkdtempSync(join(tmpdir(),'hapa-review-controller-')),rt=new Runtime(root,{clock:()=>now}),mount=rt.dispatch('mount',{avatar_id:'fixture-avatar-red'});
 t.after(()=>{rt.close();rmSync(root,{recursive:true,force:true});});
 const cheap={id:'cheap-fixture',digest:hash('cheap'),qualified:true},strong={id:'strong-fixture',digest:hash('strong'),qualified:true,tier:'stronger'};
 const manifest={version:1,integration:'disposable-fixture',evaluator_digest:hash('oracle'),policy_digest:hash(REVIEW_POLICY),grants_digest:hash('grants'),budget_digest:hash('caps'),proposal_ids:['proposal'],offline_ids:Array.from({length:200},(_,i)=>'case-'+i),shadow_ids:['shadow'],holdout_ids:['acceptance'],dataset_digest:hash('dataset')};
 const owner={manifest,revision:hash('host'),reviewer:cheap,current:(target,id,options)=>({revision:0,watermark:hash('same-revision'),policy_digest:hash('owner-policy'),evidence:[{id:'evidence',body:'Fixture source'}],foreground_waiting:waiting,eligible:true,reviewer:options?.review_kind==='stronger'?strong:cheap,settings:{selection_limit:10}}),
 review:async(p,{reviewer})=>{dispatches++;now+=20;return {candidates:[{hypothesis:'smaller context',diff:{selection_limit:5},source_refs:['evidence'],expected_benefit:'less cost',risks:'missing evidence'}],call_receipt:{id:'call-'+dispatches,profile_digest:reviewer.digest},usage:{input:100,output:20}};},
 evaluate:async()=>{throw Object.assign(new Error('provider lost'),{code:'provider_lost'});},canaryReceipt:()=>null};
 const w=new OptimizerWorkflow(rt,{host:host?owner:null,clock:()=>now}),config={enabled,timezone:'America/Los_Angeles',off_peak_start_minute:180,off_peak_end_minute:240};
 let c=new OptimizerController(w,{config,clock:()=>now,foreground:()=>waiting});w.controller=c;
 const signal=(type,text,index)=>{const turn={id:'chat-turn-'+index,mount_id:mount.id};rt.j.transaction(()=>{rt.j.put('chat-turn',turn);rt.event(type,{text,state:type==='conversation_settled'?'failed':undefined},{turn,mount});});};
 return {root,rt,mount,w,owner,signal,get c(){return c;},advance:n=>now+=n,waiting:v=>waiting=v,calls:()=>dispatches,now:()=>now,
 restart:()=>{c=new OptimizerController(w,{config,clock:()=>now,foreground:()=>waiting});w.controller=c;return c;}};
}
test('controller ignores acknowledgments and optimizer output, persists dedupe, coalesces three actual source turns',async t=>{
 const s=setup(t);for(const x of ['ok','Thanks!','got it','status'])assert(!substantive(x));assert(substantive('Use the new calibration file.'));
 s.signal('conversation_admitted','ok',1);s.signal('optimizer_proposal','Change the route',2);await s.c.tick();assert.equal(s.rt.j.all('review-trigger-signal').length,0);
 for(let i=3;i<6;i++)s.signal('conversation_admitted','Use revised input '+i,i);
 s.advance(1000);await s.c.tick();let a=s.rt.j.all('review-controller-attempt');assert.equal(a.length,1);assert.equal(a[0].state,'admitted');assert.equal(s.calls(),0);
 s.restart();await s.c.tick();assert.equal(s.calls(),1);assert.equal(s.rt.j.all('review-job').length,1);assert.equal(s.c.accounting().settled,1);
 s.advance(1000);await s.c.tick();assert.equal(s.rt.j.all('review-unit-account').length,2);assert.equal(s.c.accounting().unknown_usage_units,1);assert.equal(s.w.require(a[0].job_id).state,'held');
 s.advance(120000);await s.c.tick();assert.equal(s.rt.j.all('review-controller-attempt').length,1);assert.equal(s.calls(),1);
});
test('idle starts from the last substantive input; unchanged timer ticks do not dispatch again',async t=>{
 const s=setup(t);s.signal('conversation_admitted','Read the current task source',1);await s.c.tick();s.advance(119000);await s.c.tick();assert.equal(s.rt.j.all('review-job').length,0);
 s.signal('conversation_admitted','Use a different source file',2);s.advance(1000);await s.c.tick();assert.equal(s.rt.j.all('review-job').length,0);
 s.advance(120000);await s.c.tick();assert.equal(s.rt.j.all('review-job').length,1);assert.equal(s.calls(),0);
});
test('stronger review is host-qualified, daily and off-peak; failure evidence does not recursively retrigger',async t=>{
 const s=setup(t);s.signal('conversation_settled',null,1);await s.c.tick();assert.equal(s.rt.j.all('review-job').length,0);
 s.advance(3600000);await s.c.tick();let a=s.rt.j.all('review-controller-attempt');assert.equal(a.length,1);assert.equal(a[0].kind,'stronger');const job=s.w.require(a[0].job_id);assert.equal(job.reviewer.id,'strong-fixture');
 s.advance(1000);await s.c.tick();assert.equal(s.rt.j.all('review-unit-account')[0].lease_ms,300000);
 s.w.stop({request_id:'stop-strong',job_id:job.id});s.signal('conversation_settled',null,2);s.advance(60000);await s.c.tick();assert.equal(s.rt.j.all('review-controller-attempt').length,1);
 s.advance(86400000);await s.c.tick();assert.equal(s.rt.j.all('review-controller-attempt').length,2);
});
test('foreground prevents admission; rolling duty uses conservative occupancy and survives controller restart',async t=>{
 const s=setup(t);for(let i=1;i<=3;i++)s.signal('conversation_admitted','Inspect source '+i,i);s.waiting(true);await s.c.tick();assert.equal(s.rt.j.all('review-job').length,0);
 s.waiting(false);s.advance(1000);await s.c.tick();const now=s.now();s.rt.j.put('review-unit-account',{id:'old-unit',state:'settled',started_at:now-7000,finished_at:now,elapsed_ms:7000,usage:null});
 s.restart();await s.c.tick();assert.equal(s.calls(),0);assert.equal(s.c.reason,'foreground_gpu_duty_reserved');
 s.advance(61000);await s.c.tick();assert.equal(s.calls(),1);
});
test('unsettled or interrupted calls reserve duty indefinitely; no automatic replay after restart',async t=>{
 const s=setup(t);s.rt.j.put('review-unit-account',{id:'unknown',state:'unknown',started_at:s.now(),finished_at:null,elapsed_ms:12,usage:null});
 s.advance(86400000);assert.equal(s.c.unitBudget(20000).allowed,false);s.restart();assert.equal(s.c.unitBudget(20000).reason,'optimizer_call_settlement_unknown');
 s.rt.j.put('review-controller-attempt',{id:'uncertain',request_id:'uncertain',state:'intent',avatar_key:'avatar',at:s.now()});s.restart();await s.c.tick();assert.equal(s.c.reason,'interrupted_controller_admission');assert.equal(s.calls(),0);
});
test('disabled or absent host never scans or starts work; explicit close prevents future ticks',async t=>{
 for(const options of [{enabled:false},{host:false}]){const s=setup(t,options);for(let i=1;i<=5;i++)s.signal('conversation_admitted','Read source '+i,i);await s.c.tick();assert.equal(s.rt.j.all('review-trigger-signal').length,0);assert.equal(s.calls(),0);}
 const s=setup(t);await s.c.close();s.signal('conversation_admitted','Read source',1);await s.c.tick();assert.equal(s.c.status().state,'closed');assert.equal(s.rt.j.all('review-trigger-signal').length,0);
});
test('unknown scheduler faults latch durably rather than retrying every timer tick',async t=>{
 const s=setup(t);let scans=0;s.c.scan=()=>{scans++;throw Object.assign(new Error('unavailable owner'),{code:'owner_unavailable'});};await s.c.tick();s.advance(1000);await s.c.tick();assert.equal(scans,1);
 s.restart();await s.c.tick();assert.equal(s.c.status().reason,'owner_unavailable');assert.equal(s.c.status().state,'parked');assert.equal(s.calls(),0);
});
