import test from 'node:test';import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';import {tmpdir} from 'node:os';import {join} from 'node:path';
import {Runtime} from '../src/runtime.mjs';import {Application} from '../src/application.mjs';
import {OptimizerWorkflow,REVIEW_POLICY,proposalDiff} from '../src/optimizer-workflow.mjs';import {hash} from '../src/contract.mjs';
import {applyProposalProcedure} from '../src/optimizer-procedure.mjs';
function setup(t,{unconfigured=false}={}){
 const root=mkdtempSync(join(tmpdir(),'hapa-review-workflow-')),rt=new Runtime(root);t.after(()=>{rt.close();rmSync(root,{recursive:true,force:true});});
 const mount=rt.dispatch('mount',{avatar_id:'fixture-avatar-red'});let now=100000,watermark=hash('fixture-watermark'),foreground=false;const receipts=new Map(),calls=[];
 const reviewer={id:'fixture-reviewer',digest:hash('fixture-reviewer'),qualified:true};
 const manifest={version:1,integration:'disposable-fixture',evaluator_digest:hash('independent-fixture-evaluator'),policy_digest:hash(REVIEW_POLICY),grants_digest:hash('no-grants'),budget_digest:hash('fixture-limits'),
  proposal_ids:['proposal-1','proposal-2','proposal-3'],offline_ids:Array.from({length:200},(_,i)=>'validation-'+i),shadow_ids:['shadow-1','shadow-2','shadow-3','shadow-4'],holdout_ids:['held-1','held-2','held-3','held-4'],dataset_digest:hash('synthetic-dataset')};
 const host={manifest,revision:hash('host-v1'),reviewer,
  current:target=>({revision:rt.j.get('review-configuration',target+':'+mount.id)?.revision??0,watermark,policy_digest:hash('source-policy'),evidence:[{id:'source-1',body:'Synthetic task evidence'}],foreground_waiting:foreground,eligible:true,reviewer,settings:{selection_limit:10}}),
  review:async(packet,options)=>{calls.push({packet,options});return {candidates:[{hypothesis:'Test a smaller source selection',diff:{selection_limit:8},source_refs:['source-1'],expected_benefit:'Lower fixture cost with preserved quality',risks:'May omit required source; independent oracle checks this'}],usage:{input:100,output:50},call_receipt:{id:'fixture-review-1',profile_digest:reviewer.digest}};},
  evaluate:async({case_id},options)=>({case_id,receipt_id:options.unit_id,evaluator_digest:manifest.evaluator_digest,invariants:true,quality_baseline:1,quality_candidate:1,cost_baseline:100,cost_candidate:80,usage:{fixture:true}}),
  canaryReceipt:taskId=>receipts.get(taskId)};
 const workflow=new OptimizerWorkflow(rt,{host:unconfigured?null:host,clock:()=>now});
 const start=()=>workflow.admit({request_id:'review-start',mount_id:mount.id,target:'context-selection'});
 const canary=(job,taskId,extra={})=>{const candidate=workflow.require(job.id).candidates[0];receipts.set(taskId,{id:'receipt-'+taskId,task_id:taskId,job_id:job.id,candidate_id:candidate.id,evaluator_digest:manifest.evaluator_digest,invariants:true,quality_delta:0,objective_gain:0.2,completed_at:now,configuration_digest:hash({selection_limit:8}),...extra});return workflow.observe(job.id,taskId);};
 return {rt,root,mount,workflow,host,start,calls,receipts,canary,advance:ms=>now+=ms,stale:()=>watermark=hash('new-watermark'),foreground:v=>foreground=v,clock:()=>now};
}
async function toCanary(s){let job=s.start();for(let i=0;i<209;i++)job=await s.workflow.step({job_id:job.id});assert.equal(job.state,'canary');return job;}
function sampled(w,id,n=60){const tasks=[];for(let i=0;tasks.length<n&&i<2000;i++){const key='task-'+i;if(w.canaryLane(id,key))tasks.push(key);}assert.equal(tasks.length,n);return tasks;}
test('optimizer fails closed without a qualified host; public API cannot submit observations',async t=>{
 const s=setup(t,{unconfigured:true}),app=new Application(s.rt);app.optimizer=s.workflow;
 assert.equal((await app.execute('optimizer-status')).configured,false);
 await assert.rejects(app.execute('optimizer-start',{request_id:'start',mount_id:s.mount.id,target:'context-selection'}),{code:'qualified_optimizer_host_unavailable'});
 await assert.rejects(app.execute('optimizer-observe',{ok:true}),{code:'optimizer_operation_unknown'});
 assert.throws(()=>proposalDiff({evaluator:'self-score'},'context-selection'),{code:'invalid_fields'});
 assert.throws(()=>proposalDiff({selection_limit:0},'context-selection'),{code:'proposal_setting_bound'});
});
test('frozen independent manifests reject overlap, inadequate cohorts and changed policy',t=>{
 const s=setup(t);for(const mutate of [m=>m.holdout_ids.push('validation-0'),m=>m.offline_ids.pop(),m=>m.policy_digest=hash('lowered-policy')]){
  const host={...s.host,manifest:structuredClone(s.host.manifest)};mutate(host.manifest);assert.throws(()=>new OptimizerWorkflow(s.rt,{host}));
 }
});
test('one durable reviewer call stamps identity, excludes holdout packets and refuses model-supplied scores',async t=>{
 const s=setup(t),job=s.start();assert.equal(s.start().id,job.id);assert.equal((await s.workflow.step({job_id:job.id})).state,'offline');
 assert.equal(s.calls.length,1);assert(!JSON.stringify(s.calls[0].packet).includes('held-'));assert(!JSON.stringify(s.calls[0].packet).includes('independent-fixture-evaluator'));
 await s.workflow.step({job_id:job.id});assert.equal(s.rt.j.all('review-observation').length,1);assert.equal(s.calls.length,1);
 s.stale();assert.equal((await s.workflow.step({job_id:job.id})).reason,'optimizer_dependencies_changed');
 const s2=setup(t),original=s2.host.review;s2.host.review=async(...args)=>({...await original(...args),quality_score:1});const j2=s2.start();const out=await s2.workflow.step({job_id:j2.id});assert.equal(out.state,'held');assert.equal(out.candidates.length,0);
});
test('procedure use requires an exact application receipt and fences stale late replies including abstention',async t=>{
 for(const mode of ['missing-receipt','omitted-reference','changed-during-review']){
  const s=setup(t),settings={selection_limit:1,procedure_text:'Use recorded timings'};
  const procedure={job_id:'promoted-fixture',candidate_id:hash('candidate'),revision:1,manifest_digest:hash('manifest'),configuration_digest:hash(settings),settings};
  let selected=procedure;s.workflow.proposalProcedure=()=>selected;
  const original=s.host.current;s.host.current=(...args)=>({...original(...args),evidence:[{id:'source-1',body:'Recorded timing'},{id:'source-2',body:'Omitted timing'}]});
  s.host.review=async(packet,o)=>{
   assert.deepEqual(o.procedure,procedure);assert(await o.authorize());const applied=applyProposalProcedure(packet,o.procedure);
   if(mode==='changed-during-review'){selected=null;await assert.rejects(o.authorize(),{code:'optimizer_procedure_changed'});}
   return {candidates:mode==='omitted-reference'?[{hypothesis:'Test omitted evidence',diff:{selection_limit:8},source_refs:['source-2'],expected_benefit:'Fixture',risks:'Fixture'}]:[],usage:{input:123,output:8},call_receipt:{id:'result-'+mode,profile_digest:s.host.reviewer.digest,...(mode!=='missing-receipt'?{procedure_application_digest:hash(applied.application)}:{})}};
  };
  const job=s.start(),out=await s.workflow.step({job_id:job.id});assert.equal(out.state,'held');assert.equal(out.candidates.length,0);
  assert.equal(out.reason,{'missing-receipt':'optimizer_procedure_receipt_invalid','omitted-reference':'optimizer_proposal_source_invalid','changed-during-review':'optimizer_procedure_changed'}[mode]);
  assert.equal(s.rt.j.all('review-unit-account')[0].usage.input,123);assert.equal(out.model_calls,1);
 }
});
test('full synthetic stage engine preserves 200 validation plus disjoint shadow and acceptance receipts; promotion needs time and 50 unique tasks',async t=>{
 const s=setup(t),job=await toCanary(s),tasks=sampled(s.workflow,job.id);
 assert.equal(s.rt.j.all('review-observation').length,208);
 const stored=s.workflow.require(job.id);assert.equal(stored.candidates[0].acceptance.n,4);assert.equal(stored.candidates[0].offline.n,200);
 for(const task of tasks.slice(0,50)){const extra=task===tasks[0]?{objective_gain:-0.1}:{};s.canary(job,task,extra);s.canary(job,task,extra);}
 // A single slower sample is not an aggregate median regression.
 assert.equal(s.workflow.require(job.id).canary.completed,50);assert.equal(s.workflow.require(job.id).state,'canary');
 s.advance(3600000);s.canary(job,tasks[50]);assert.equal(s.workflow.require(job.id).state,'promoted');
 const config=s.rt.j.get('review-configuration','context-selection:'+s.mount.id);assert.equal(config.revision,1);assert.equal(config.settings.selection_limit,8);
 s.workflow.rollback({request_id:'rollback-1',job_id:job.id,reason:'Synthetic regression rollback'});
 assert.equal(s.rt.j.get('review-configuration','context-selection:'+s.mount.id).revision,0);assert.equal(s.rt.j.all('review-observation').length,208);
 assert.equal(s.workflow.require(job.id).state,'rolled-back');assert.equal(s.rt.j.reservations().bytes,0);
});
test('canary denies forged configuration receipt, rolls back on an invariant failure, and never activates the candidate',async t=>{
 const s=setup(t),job=await toCanary(s),[task]=sampled(s.workflow,job.id,1);
 assert.throws(()=>s.canary(job,task,{configuration_digest:hash('forged')}),{code:'optimizer_canary_receipt_invalid'});
 assert.equal(s.workflow.require(job.id).canary.completed,0);s.canary(job,task,{invariants:false});
 assert.equal(s.workflow.require(job.id).state,'rolled-back');assert.equal(s.rt.j.get('review-configuration','context-selection:'+s.mount.id),null);
});
test('foreground cancellation holds an unsettled host; late results cannot become a candidate or reset attempts',async t=>{
 const s=setup(t);let release;s.host.review=()=>new Promise(r=>{release=r;});const job=s.start();const pending=s.workflow.step({job_id:job.id});
 await Promise.resolve();s.workflow.foreground();const held=await pending;assert.equal(held.state,'held');assert.equal(held.reason,'host_settlement_unknown');
 assert(s.workflow.busy);assert(s.rt.j.reservations().bytes>0);assert.equal(s.workflow.require(job.id).model_calls,1);
 assert.throws(()=>s.workflow.admit({request_id:'second',mount_id:s.mount.id,target:'context-selection'}),{code:'optimizer_capacity'});
 release({candidates:[]});await Promise.resolve();await Promise.resolve();assert.equal(s.workflow.require(job.id).candidates.length,0);
 const recovered=new OptimizerWorkflow(s.rt,{host:s.host,clock:s.clock});assert.equal(recovered.require(job.id).state,'held');
 assert.equal((await recovered.step({job_id:job.id})).state,'held');assert.equal(recovered.require(job.id).model_calls,1);
});
test('restart converts persisted inflight work to held without replay; foreground and expired canary park',async t=>{
 const s=setup(t),job=s.start();s.foreground(true);assert.equal((await s.workflow.step({job_id:job.id})).parked_reason,'foreground_waiting');
 const persisted=s.workflow.require(job.id);persisted.state='reviewing';persisted.inflight={id:'intent-1',stage:'review',started_at:s.clock()};s.rt.j.put('review-job',persisted);
 const recovered=new OptimizerWorkflow(s.rt,{host:s.host,clock:s.clock});assert.equal(recovered.require(job.id).reason,'interrupted_unit_outcome_unknown');assert.equal(s.calls.length,0);
 const s2=setup(t),j2=await toCanary(s2);s2.advance(86400000);assert.equal((await s2.workflow.step({job_id:j2.id})).reason,'insufficient_canary_evidence');
});

test('reviewer abstention is a counted rejected experiment and unchanged settings cannot become a candidate',async t=>{
 const s=setup(t);s.host.review=async()=>({candidates:[],usage:{input:10,output:5},call_receipt:{id:'abstention',profile_digest:s.host.reviewer.digest}});const job=s.start();const settled=await s.workflow.step({job_id:job.id});assert.equal(settled.state,'rejected');assert.equal(settled.reason,'reviewer_abstained');assert.equal(settled.model_calls,1);assert.equal(s.rt.j.all('review-unit-account')[0].state,'settled');assert.equal(s.rt.j.reservations().bytes,0);
 assert.throws(()=>proposalDiff({selection_limit:10},'context-selection',{selection_limit:10}),{code:'optimizer_noop_proposal'});
});
test('explicit admission under a repaired host preserves old receipts and deduplicates the new revision',async t=>{
 const s=setup(t);s.host.review=async()=>{throw Object.assign(Error('user_token_limit'),{code:'user_token_limit'});};
 const first=s.start();assert.equal((await s.workflow.step({job_id:first.id})).reason,'user_token_limit');s.advance(60001);
 const input={request_id:'second-request',mount_id:s.mount.id,target:'context-selection'};
 assert.equal(s.workflow.admit(input).id,first.id);
 s.host.revision=hash('host-v2-repaired-evidence');
 const next=s.workflow.admit({...input,request_id:'repaired-request'});assert.notEqual(next.id,first.id);
 assert.equal(s.workflow.admit({...input,request_id:'repaired-request'}).id,next.id);
 assert.equal(s.workflow.require(first.id).state,'held');assert.equal(s.workflow.require(first.id).usage.length,1);
 assert.equal(s.calls.length,0);assert.equal(s.rt.j.all('review-job').length,2);
});
test('live acceptance requires frozen disjoint families and explicit canary cases',t=>{
 const s=setup(t),m={...structuredClone(s.host.manifest),integration:'live-owner',canary_ids:Array.from({length:50},(_,i)=>'canary-'+i)};m.shadow_ids.push('shadow-5');m.holdout_ids.push('held-5');
 m.case_families=Object.fromEntries(['proposal_ids','offline_ids','shadow_ids','holdout_ids','canary_ids'].flatMap(k=>m[k].map(id=>[id,'family-'+id])));
 assert.doesNotThrow(()=>new OptimizerWorkflow(s.rt,{host:{...s.host,manifest:m}}));
 m.case_families['held-1']=m.case_families['validation-0'];assert.throws(()=>new OptimizerWorkflow(s.rt,{host:{...s.host,manifest:m}}),{code:'optimizer_family_overlap'});
});
