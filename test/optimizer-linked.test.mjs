import test from 'node:test';import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';import {tmpdir} from 'node:os';import {join} from 'node:path';
import {Runtime} from '../src/runtime.mjs';import {OptimizerWorkflow,REVIEW_POLICY} from '../src/optimizer-workflow.mjs';
import {OptimizerController} from '../src/optimizer-controller.mjs';import {startServer} from '../src/server.mjs';
import {validateLinkedBinding,assertLinkedObservation,pairedLinkedInterval,LINKED_OBJECTIVE} from '../src/optimizer-linked.mjs';import {hash} from '../src/contract.mjs';
import {applyProposalProcedure} from '../src/optimizer-procedure.mjs';
function manifest(prefix){
 const m={version:1,integration:'disposable-fixture',evaluator_digest:hash('frozen-independent-evaluator'),oracle_contract_digest:hash('same-oracle-contract'),policy_digest:hash(REVIEW_POLICY),grants_digest:hash('same-grants'),budget_digest:hash('same-caps'),dataset_digest:hash(prefix),proposal_ids:[prefix+'-proposal'],offline_ids:Array.from({length:200},(_,i)=>prefix+'-offline-'+i),shadow_ids:Array.from({length:5},(_,i)=>prefix+'-shadow-'+i),holdout_ids:Array.from({length:5},(_,i)=>prefix+'-acceptance-'+i),canary_ids:Array.from({length:50},(_,i)=>prefix+'-canary-'+i)};
 const ids=['proposal_ids','offline_ids','shadow_ids','holdout_ids','canary_ids'].flatMap(k=>m[k]);
 m.case_families=Object.fromEntries(ids.map(id=>[id,'family-'+id]));m.task_fingerprints=Object.fromEntries(ids.map(id=>[id,hash('distinct task '+id)]));return m;
}
function measurement(id){return {objective:LINKED_OBJECTIVE,oracle_contract_digest:hash('same-oracle-contract'),baseline:{attempted_proposals:2,accepted_proposals:1,total_optimizer_ms:100,acceptance_receipt_ids:[id+'-base-accepted']},candidate:{attempted_proposals:2,accepted_proposals:1,total_optimizer_ms:75,acceptance_receipt_ids:[id+'-revised-accepted']}};}
function binding(){const first=manifest('original'),parent={id:'parent',manifest_digest:hash(first),reviewer:{id:'original',digest:hash('original')}};
 const next=manifest('fresh');next.linked={parent_job_id:parent.id,parent_manifest_digest:parent.manifest_digest,parent_trajectory_digest:hash('trajectory'),objective:LINKED_OBJECTIVE,resource_limits_digest:first.policy_digest};
 return {parent,parentManifest:first,manifest:next,reviewer:{id:'stronger',digest:hash('stronger'),tier:'stronger',stronger_than:parent.reviewer.digest},trajectoryDigest:hash('trajectory')};}
test('linked cohort rejects reused or renamed tasks/families and changed parent, oracle or authority',()=>{
 const valid=binding();assert.match(validateLinkedBinding(valid),/^[a-f0-9]{64}$/);
 const mutations=[x=>x.manifest.dataset_digest=x.parentManifest.dataset_digest,x=>x.manifest.task_fingerprints['fresh-offline-0']=x.parentManifest.task_fingerprints['original-offline-0'],x=>x.manifest.case_families['fresh-offline-0']=x.parentManifest.case_families['original-offline-0'],x=>delete x.parentManifest.task_fingerprints,x=>x.manifest.oracle_contract_digest=hash('new-grading-rules'),x=>x.manifest.grants_digest=hash('broader'),x=>x.manifest.linked.resource_limits_digest=hash('larger-caps'),x=>x.trajectoryDigest=hash('changed-parent'),x=>x.reviewer.digest=x.parent.reviewer.digest];
 for(const mutate of mutations){const x=structuredClone(valid);mutate(x);assert.throws(()=>validateLinkedBinding(x));}
});
test('linked metric includes failed proposal costs and refuses zero-yield or task-latency substitution',()=>{
 const m=manifest('fresh'),r={cost_baseline:100,cost_candidate:75,usage:{linked:measurement('pair')}};assertLinkedObservation(r,m);
 for(const alter of [x=>delete x.usage.linked,x=>x.usage.linked.baseline.accepted_proposals=0,x=>x.cost_candidate=1,x=>x.usage.linked.objective='task_wall_ms',x=>x.usage.linked.candidate.acceptance_receipt_ids=x.usage.linked.baseline.acceptance_receipt_ids,x=>x.cost_baseline=NaN]){const x=structuredClone(r);alter(x);assert.throws(()=>assertLinkedObservation(x,m));}
});
test('M25 uses total work per accepted proposal, preserves zero-yield overhead and paired family uncertainty',()=>{
 const rows=Array.from({length:5},(_,i)=>({family_id:'matched-'+i,measurement:measurement('matched-'+i)}));
 const passed=pairedLinkedInterval(rows);assert.equal(passed.relative_gain,0.25);assert(passed.low>0);assert.equal(passed.baseline.attempted_proposals,10);assert.equal(passed.baseline.accepted_proposals,5);
 const empty=structuredClone(rows);for(const r of empty){r.measurement.candidate.accepted_proposals=0;r.measurement.candidate.acceptance_receipt_ids=[];}
 const zero=pairedLinkedInterval(empty);assert.equal(zero.candidate.total_optimizer_ms,375);assert.equal(zero.candidate.wall_ms_per_accepted_proposal,null);assert.equal(zero.relative_gain,null);assert.equal(zero.qualified,false);
 const misleading=structuredClone(rows);for(let i=0;i<5;i++){const r=misleading[i];r.measurement.baseline.total_optimizer_ms=1000;r.measurement.baseline.attempted_proposals=10;r.measurement.baseline.accepted_proposals=10;r.measurement.baseline.acceptance_receipt_ids=Array.from({length:10},(_,n)=>'accepted-'+i+'-'+n);r.measurement.candidate.total_optimizer_ms=i===4?10000:50;}
 const aggregate=pairedLinkedInterval(misleading);assert(aggregate.relative_gain<0);assert(aggregate.low<0);assert.equal(aggregate.candidate.total_optimizer_ms,10200);
 const reused=structuredClone(rows);reused[1].measurement.candidate.acceptance_receipt_ids=reused[0].measurement.candidate.acceptance_receipt_ids;assert.throws(()=>pairedLinkedInterval(reused),{code:'optimizer_linked_acceptance_receipt_reused'});
 const changed=structuredClone(rows);changed[1].measurement.oracle_contract_digest=hash('different oracle');assert.throws(()=>pairedLinkedInterval(changed),{code:'optimizer_linked_metric_changed'});
});
async function attached(t){
 const root=mkdtempSync(join(tmpdir(),'hapa-linked-')),rt=new Runtime(root);t.after(()=>{rt.close();rmSync(root,{recursive:true,force:true});});
 const mount=rt.dispatch('mount',{avatar_id:'fixture-avatar-red'});let now=100000,calls=[];
 const first=manifest('original'),reviewer={id:'original',digest:hash('original'),qualified:true};
 const source={id:'ordinary-source',body:'Synthetic recorded context cost'};
 const host={manifest:first,revision:hash('host-original'),reviewer,current:()=>({revision:rt.j.get('review-configuration','context-selection:'+mount.id)?.revision??0,watermark:hash('source'),policy_digest:hash('owner-policy'),evidence:[source],foreground_waiting:false,eligible:true,reviewer,settings:{selection_limit:50,retrieval_limit:50}}),review:async()=>({candidates:[{hypothesis:'fixture lower optional cost',diff:{selection_limit:20,retrieval_limit:20},source_refs:[source.id],expected_benefit:'fixture',risks:'fixture'}],usage:{input:50,output:20},call_receipt:{id:'first-proposal',profile_digest:reviewer.digest}}),evaluate:async({case_id},o)=>({case_id,receipt_id:o.unit_id,evaluator_digest:first.evaluator_digest,invariants:true,quality_baseline:1,quality_candidate:1,cost_baseline:100,cost_candidate:75,usage:{fixture:true}}),canaryReceipt:(task,job)=>({id:'accepted-'+task,task_id:task,job_id:job.id,candidate_id:job.selected_candidate,evaluator_digest:first.evaluator_digest,invariants:true,quality_delta:0,objective_gain:0.25,completed_at:now,configuration_digest:hash({selection_limit:20,retrieval_limit:20}),cost_baseline:100,cost_candidate:75})};
 let w=new OptimizerWorkflow(rt,{host,clock:()=>now});let parent=w.admit({request_id:'start',mount_id:mount.id,target:'context-selection'});
 for(let i=0;i<211;i++)parent=await w.step({job_id:parent.id});assert.equal(parent.state,'canary');now+=3600000;
 for(let n=0;w.require(parent.id).state==='canary'&&n<2000;n++)if(w.canaryLane(parent.id,'first-task-'+n))w.observe(parent.id,'first-task-'+n);
 parent=w.require(parent.id);assert.equal(parent.state,'promoted');assert.equal(hash(w.parentManifest(parent)),parent.manifest_digest);
 const fresh=manifest('fresh'),stronger={id:'stronger',digest:hash('stronger'),qualified:true,tier:'stronger',stronger_than:reviewer.digest};
 fresh.linked={parent_job_id:parent.id,parent_manifest_digest:parent.manifest_digest,parent_trajectory_digest:hash(w.trajectory(parent)),objective:LINKED_OBJECTIVE,resource_limits_digest:first.policy_digest};
 const linked={manifest:fresh,revision:hash('host-linked'),reviewer:stronger,current:()=>({...host.current(),revision:rt.j.get('review-configuration','optimizer-selection:'+mount.id)?.revision??0,reviewer:stronger,settings:rt.j.get('review-configuration','optimizer-selection:'+mount.id)?.settings??{selection_limit:8,procedure_text:'Original evidence selection procedure'}}),review:async packet=>{calls.push(packet);assert.equal(packet.parent_trajectory.job_id,parent.id);assert(!JSON.stringify(packet).includes('fresh-offline'));return {candidates:[{hypothesis:'fixture procedure improvement',diff:{selection_limit:4,procedure_text:'Select measured relevant evidence before drafting'},source_refs:[source.id],expected_benefit:'fixture',risks:'fixture'}],usage:{input:70,output:30},call_receipt:{id:'second-proposal',profile_digest:stronger.digest}};},evaluate:async({case_id},o)=>{assert(case_id.startsWith('fresh-'));return {case_id,receipt_id:o.unit_id,evaluator_digest:fresh.evaluator_digest,invariants:true,quality_baseline:1,quality_candidate:1,cost_baseline:100,cost_candidate:75,usage:{linked:measurement(o.unit_id)}};},canaryReceipt:(task,job)=>({...host.canaryReceipt(task,job),configuration_digest:hash({...job.base_settings,...job.candidates[0].diff}),linked_measurement:measurement(task)})};
 linked.admission={mount_id:mount.id,target:'optimizer-selection',parent_job_id:parent.id,review_kind:'stronger'};
 host.linkedHost=linked;w=new OptimizerWorkflow(rt,{host,clock:()=>now});
 return {rt,w,host,linked,parent,mount,advance:ms=>now+=ms,calls,clock:()=>now};
}
test('fresh target runs the linked stage engine against its own corpus and retains the first promotion',async t=>{
 const s=await attached(t);let job=s.w.admit({request_id:'linked',mount_id:s.mount.id,target:'optimizer-selection',parent_job_id:s.parent.id,review_kind:'stronger'});
 assert.notEqual(job.manifest_digest,s.parent.manifest_digest);assert.equal(s.w.status().targets['optimizer-selection'].configured,true);
 for(let i=0;i<211;i++)job=await s.w.step({job_id:job.id});assert.equal(job.state,'canary');assert.equal(s.calls.length,1);assert.equal(s.rt.j.get('review-configuration','context-selection:'+s.mount.id).job_id,s.parent.id);
 s.advance(3600000);for(let n=0;s.w.require(job.id).state==='canary'&&n<2000;n++)if(s.w.canaryLane(job.id,'fresh-task-'+n))s.w.observe(job.id,'fresh-task-'+n);
 assert.equal(s.w.require(job.id).state,'promoted');assert.equal(s.rt.j.get('review-configuration','optimizer-selection:'+s.mount.id).job_id,job.id);
 assert.equal(s.w.require(s.parent.id).state,'promoted');assert.equal(s.rt.j.all('review-manifest').length,2);
 // The promotion must affect the next proposal, not just a configuration row.
 const procedure=s.w.proposalProcedure(s.mount.id);assert.equal(procedure.job_id,job.id);assert.equal(procedure.settings.selection_limit,4);
 let reviews=0,authorizations=0;
 s.host.review=async(packet,options)=>{reviews++;assert.deepEqual(options.procedure,procedure);assert(await options.authorize());authorizations++;
  const applied=applyProposalProcedure(packet,options.procedure);assert.equal(applied.application.procedure.settings.procedure_text,'Select measured relevant evidence before drafting');
  return {candidates:[],usage:{input:40,output:8},call_receipt:{id:'future-proposal',profile_digest:s.host.reviewer.digest,procedure_application_digest:hash(applied.application)}};};
 s.advance(60001);let future=s.w.admit({request_id:'future-with-procedure',mount_id:s.mount.id,target:'context-selection'});assert.deepEqual(future.proposal_procedure,procedure);
 for(let i=0;i<2;i++)s.w=new OptimizerWorkflow(s.rt,{host:s.host,clock:s.clock});
 future=await s.w.step({job_id:future.id});assert.equal(future.reason,'reviewer_abstained');assert.equal(reviews,1);assert.equal(authorizations,1);assert.equal(future.usage[0].receipt.procedure_application_digest.length,64);
 assert.equal((await s.w.step({job_id:future.id})).state,'rejected');assert.equal(reviews,1);
 // A stale host rolls back only the promoted optimizer procedure. Admission
 // restores the original path in a separate transaction, without nesting.
 s.linked.revision=hash('changed-linked-implementation');s.advance(60001);
 const fallback=s.w.admit({request_id:'future-after-invalidation',mount_id:s.mount.id,target:'context-selection'});
 assert.equal(fallback.proposal_procedure,undefined);assert.equal(s.w.require(job.id).state,'rolled-back');assert.equal(s.w.proposalProcedure(s.mount.id),null);assert.equal(s.w.require(s.parent.id).state,'promoted');
 await s.w.stop({request_id:'finish-fixture',job_id:fallback.id});
});
test('parent rollback fences the linked job before another native unit',async t=>{
 const s=await attached(t),input={request_id:'linked',mount_id:s.mount.id,target:'optimizer-selection',parent_job_id:s.parent.id,review_kind:'stronger'};
 const revision=s.host.revision;s.host.revision=hash('changed underlying host');assert.throws(()=>s.w.admit(input),{code:'optimizer_parent_unqualified'});s.host.revision=revision;
 const config=s.rt.j.get('review-configuration','context-selection:'+s.mount.id);s.rt.j.put('review-configuration',{...config,settings:{selection_limit:1,retrieval_limit:1}});assert.throws(()=>s.w.admit(input),{code:'optimizer_parent_unqualified'});s.rt.j.put('review-configuration',config);
 const job=s.w.admit(input);
 s.w.rollback({request_id:'rollback-parent',job_id:s.parent.id,reason:'fixture regression'});
 const out=await s.w.step({job_id:job.id});assert.equal(out.state,'held');assert.equal(out.reason,'optimizer_parent_unqualified');assert.equal(s.calls.length,0);
});
test('linked workflow gives each resumable trial unit its own lease and receipt without advancing the outer case early',async t=>{
 const s=await attached(t),evaluate=s.linked.evaluate;let progress=0,seen=[];
 s.linked.evaluationUnit=()=>({key:hash('trial-step-'+progress),kind:progress?'evaluation':'review',...(progress?{}:{review_kind:'stronger'})});
 s.linked.evaluate=async(input,options)=>{seen.push(options);if(progress===0){const key=hash('trial-step-'+progress++);return {pending:true,receipt_id:options.unit_id,progress:{key,next_key:hash('trial-step-'+progress)},usage:{input:30,output:20}};}return evaluate(input,options);};
 let job=s.w.admit({request_id:'linked-partial',mount_id:s.mount.id,target:'optimizer-selection',parent_job_id:s.parent.id,review_kind:'stronger'});
 job=await s.w.step({job_id:job.id});assert.equal(job.state,'offline');job=await s.w.step({job_id:job.id});assert.equal(job.cursors.offline,0);assert.equal(job.linked_trial_progress.units,1);assert.equal(seen[0].timeout_ms,REVIEW_POLICY.strongerMs);
 const accounts=s.rt.j.all('review-unit-account').filter(a=>a.job_id===job.id);assert.equal(accounts.length,2);assert(accounts.every(a=>a.state==='settled'));
 s.w=new OptimizerWorkflow(s.rt,{host:s.host,clock:s.clock});job=await s.w.step({job_id:job.id});assert.equal(job.cursors.offline,1);assert.equal(seen[1].timeout_ms,REVIEW_POLICY.unitMs);assert.notEqual(seen[0].unit_id,seen[1].unit_id);
 assert.equal(s.rt.j.all('review-observation').filter(r=>r.job_id===job.id).length,1);
});
test('independent controller selects the linked host only from eligible ordinary off-peak signals',async t=>{
 const s=await attached(t),c=new OptimizerController(s.w,{config:{enabled:true,timezone:'UTC',off_peak_start_minute:0,off_peak_end_minute:1439},clock:s.clock});s.w.controller=c;
 await c.tick();assert.equal(s.rt.j.all('review-controller-attempt').length,0);
 for(let n=0;n<5;n++){const turn={id:'new-ordinary-'+n,mount_id:s.mount.id};s.rt.j.put('chat-turn',turn);s.rt.event('conversation_admitted',{text:'Inspect measured context source '+n},{turn,mount:s.mount});}
 for(let n=0;n<12&&!s.rt.j.all('review-controller-attempt').length;n++){s.advance(1000);await c.tick();}
 const attempts=s.rt.j.all('review-controller-attempt');assert.equal(attempts.length,1);assert.equal(attempts[0].state,'admitted');assert.equal(attempts[0].target,'optimizer-selection');
 assert.equal(s.w.require(attempts[0].job_id).parent_job_id,s.parent.id);assert.equal(s.calls.length,0);await c.close();
});
test('supervisor closes both target hosts once and rejects recursive host graphs',async t=>{
 const s=await attached(t);assert.throws(()=>new OptimizerWorkflow(s.rt,{host:{...s.host,linkedHost:s.host}}),{code:'optimizer_host_recursion_denied'});
 const root=mkdtempSync(join(tmpdir(),'hapa-linked-server-'));let baseClosed=0,linkedClosed=0;
 const server=await startServer({root,optimizerHost:{...s.host,close:async()=>baseClosed++,linkedHost:{...s.linked,close:async()=>linkedClosed++}}});
 try{await server.close();assert.equal(baseClosed,1);assert.equal(linkedClosed,1);}finally{await server.close();rmSync(root,{recursive:true,force:true});}
 const invalidRoot=mkdtempSync(join(tmpdir(),'hapa-linked-invalid-'));let closed=0;const invalid={...s.host,close:async()=>closed++};invalid.linkedHost=invalid;
 try{await assert.rejects(startServer({root:invalidRoot,optimizerHost:invalid}),{code:'optimizer_host_recursion_denied'});assert.equal(closed,1);}finally{rmSync(invalidRoot,{recursive:true,force:true});}
});
