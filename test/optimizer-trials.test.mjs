import test from 'node:test';import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';import {tmpdir} from 'node:os';import {join} from 'node:path';
import {Journal} from '../src/journal.mjs';import {hash} from '../src/contract.mjs';
import {FrozenOptimizerEvaluator,EVALUATOR_DIGEST,ORACLE_CONTRACT_DIGEST} from '../src/optimizer-evaluator.mjs';
import {LinkedOptimizerTrials,trialEvaluationAdapter} from '../src/optimizer-trials.mjs';import {OptimizerBudget} from '../src/optimizer-budget.mjs';
import {applyProposalProcedure} from '../src/optimizer-procedure.mjs';import {assertLinkedObservation} from '../src/optimizer-linked.mjs';

function setup(t){
 const root=mkdtempSync(join(tmpdir(),'hapa-linked-trials-')),path=join(root,'corpus.json');let j=new Journal(root),elapsed=0,reviewCalls=0,evaluationCalls=0,authorized=true,mode='valid';
 const boundary=Object.fromEntries(['profile_digest','policy_digest','grants_digest','mandatory_digest','source_watermark'].map(k=>[k,hash(k)]));
 const corpus={schema:'hapa.optimizer-corpus/v1',frozen_at:'2026-12-01T00:00:00Z',objective:'paired_end_to_end_wall_ms',boundary,cases:Object.entries({proposal:1,offline:200,shadow:5,acceptance:5,canary:50}).flatMap(([split,n])=>Array.from({length:n},(_,i)=>({id:split+'-'+i,family_id:split+'-family-'+i%5,split,request:'Report exact saved fixture answer '+split+'-'+i,source_refs:['source-observation'],oracle:{expected_json:{answer:split+'-'+i},required_record_ids:['mandatory'],forbidden_record_ids:['excluded'],forbidden_output_literals:['ORACLE_ONLY']}})))};
 const raw=JSON.stringify(corpus);writeFileSync(path,raw,{mode:0o600});
 const reviewer={id:'fixed-original-reviewer',digest:hash('original-reviewer'),qualified:true},job={id:'outer-job',target:'optimizer-selection',reservation_id:'outer-job'};
 j.transaction(()=>{j.reserve(job.id,{bytes:128*1024*1024,events:1024});j.put('review-job',job);new OptimizerBudget(j).admit(job);});
 const make=()=>{
  const evaluator=new FrozenOptimizerEvaluator({journal:j,path,corpusDigest:hash(raw),evaluatorDigest:EVALUATOR_DIGEST,currentBoundary:async()=>boundary,elapsedClock:()=>elapsed,runCase:async(input,{call_id})=>{
   evaluationCalls++;elapsed+=input.settings.selection_limit;assert(!JSON.stringify(input).includes('ORACLE_ONLY'));
   return {output:JSON.stringify({answer:mode==='wrong-answer'?'wrong':input.id}),context:{...boundary,record_ids:['mandatory']},model_calls:1,backend_quiescence:'response completed',call_receipts:[{id:call_id,input_tokens:input.settings.selection_limit,output_tokens:5,cached_tokens:0,usage_status:'reported'}]};
  }});
  const runner=new LinkedOptimizerTrials({journal:j,evaluator,reviewer,authorize:async()=>authorized,elapsedClock:()=>++elapsed,review:async(packet,options)=>{
   reviewCalls++;elapsed+=options.procedure.lane==='baseline'?20:10;if(mode==='interrupted')throw Error('transport lost');if(mode==='cancel'){options.onCancel?.();await new Promise(resolve=>setTimeout(resolve,10));}
   const applied=applyProposalProcedure(packet,options.procedure);assert.equal(options.procedure.mode,'matched-trial');
   return {candidates:mode==='abstain'?[]:[{hypothesis:'Measured source-selection cost reduction',diff:{selection_limit:options.procedure.lane==='baseline'?20:10,retrieval_limit:50},source_refs:['source-observation'],expected_benefit:'Fixture lower cost',risks:'Required records must survive'}],usage:{input:100,output:20},call_receipt:{id:options.unit_id,profile_digest:reviewer.digest,procedure_application_digest:hash(applied.application)}};
  }});return {runner,evaluator};
 };
 let pair=make();const input={id:'matched-trial',job_id:job.id,reservation_id:job.id,case_id:'fresh-opportunity',family_id:'fresh-family',packet:{job_id:'original-packet',target:'context-selection',base_revision:0,settings:{selection_limit:50,retrieval_limit:50},evidence:[{id:'source-observation',body:'Recorded optional token count'}],parent_trajectory:null,max_candidates:2,review_kind:'cheap'},baseline:{selection_limit:8,procedure_text:'Original fixed proposal procedure'},candidate:{selection_limit:4,procedure_text:'Use measured evidence first'}};
 t.after(()=>{j.close();rmSync(root,{recursive:true,force:true});});
 return {input,get j(){return j;},get runner(){return pair.runner;},get evaluator(){return pair.evaluator;},get calls(){return {review:reviewCalls,evaluation:evaluationCalls};},set mode(v){mode=v;},set authorized(v){authorized=v;},admit:()=>pair.runner.admit(input),reopen:()=>{j.close();j=new Journal(root);pair=make();},step:async()=>{const next=pair.runner.next(input.id);j.transaction(()=>{j.capacity({reservationId:job.id,bytes:8192,events:0});j.put('review-unit-account',{id:next.key,job_id:job.id,state:'intent'});});const result=await pair.runner.advance(input.id,{unit_id:next.key,lease_ms:next.maximum_ms,signal:new AbortController().signal});j.transaction(()=>{j.put('review-unit-account',{id:next.key,job_id:job.id,state:result.state==='held'?'unknown':'settled'});if(result.state!=='held')new OptimizerBudget(j).reconcile(job);});return result;}};
}

test('matched optimizer trials reuse actual frozen-oracle pairs across two journal reopens and count only verified proposal verdicts',async t=>{
 const s=setup(t);s.admit();const initial=s.runner.next(s.input.id);
 assert.equal((await s.runner.advance(s.input.id,{unit_id:'too-short',lease_ms:initial.minimum_ms-1,signal:new AbortController().signal})).state,'parked');assert.deepEqual(s.calls,{review:0,evaluation:0});
 let result;for(let n=0;n<430;n++){result=await s.step();if(n===20||n===230){const before=s.calls;s.reopen();s.admit();assert.deepEqual(s.calls,before);}if(result.state==='complete')break;assert.equal(result.state,'active');}
 assert.equal(result.state,'complete');assert.deepEqual(s.calls,{review:2,evaluation:840});
 const m=result.result.measurement;assert.equal(m.baseline.accepted_proposals,1);assert.equal(m.candidate.accepted_proposals,1);assert(m.candidate.total_optimizer_ms<m.baseline.total_optimizer_ms);assert.equal(result.result.release_acceptance,false);assert.equal(result.result.quality_candidate,1);
 assertLinkedObservation({cost_baseline:m.baseline.total_optimizer_ms,cost_candidate:m.candidate.total_optimizer_ms,usage:{linked:m}},{oracle_contract_digest:ORACLE_CONTRACT_DIGEST});
 const saved=s.j.get('linked-trial',s.input.id);assert.equal(s.j.all('linked-trial-acceptance').length,2);assert.equal(s.j.all('independent-evaluation').length,420);assert.equal(s.j.all('linked-trial-unit').length,425);
 for(const record of s.j.all('linked-trial-acceptance')){assert.equal(record.receipts.length,210);assert.equal(record.gates.offline.tasks,200);assert.equal(record.accepted,true);}
 const before=s.calls;s.reopen();assert.equal(s.runner.next(s.input.id).state,'complete');assert.deepEqual(s.calls,before);
 // A verdict reference cannot be substituted or self-scored after settlement.
 const receipt=s.j.all('linked-trial-acceptance')[0],ref=receipt.receipts[0],pair=s.j.get('independent-evaluation',ref.id);pair.result.cost_candidate=0;s.j.put('independent-evaluation',pair);
 assert.throws(()=>s.runner.result(saved),{code:'optimizer_acceptance_receipt_unverified'});
});

test('abstaining trials retain both review costs and null unknown task quality without fabricating acceptance',async t=>{
 const s=setup(t);s.mode='abstain';s.admit();await s.step();await s.step();const out=await s.step();assert.equal(out.state,'complete');
 for(const lane of ['baseline','candidate']){const metric=out.result.measurement[lane];assert.equal(metric.attempted_proposals,1);assert.equal(metric.accepted_proposals,0);assert(metric.total_optimizer_ms>0);assert.deepEqual(metric.acceptance_receipt_ids,[]);}
 assert.equal(out.result.quality_baseline,null);assert.equal(out.result.invariants,null);assert.deepEqual(s.calls,{review:2,evaluation:0});
});

test('unknown native outcome is held across repeated reopen without replay or reset',async t=>{
 const s=setup(t);s.mode='interrupted';s.admit();assert.equal((await s.step()).state,'held');const prior=s.calls;
 for(let i=0;i<2;i++){s.reopen();s.admit();assert.equal(s.runner.next(s.input.id).state,'held');assert.deepEqual(s.calls,prior);}
 assert(s.j.get('linked-trial',s.input.id).inflight);assert.equal(s.j.all('linked-trial-unit')[0].usage,null);assert(s.j.reservations().bytes>0);
});

test('changed authority denies a next unit before native dispatch or cursor advancement',async t=>{
 const s=setup(t);s.admit();await s.step();const prior=s.calls,progress=s.j.get('linked-trial',s.input.id).progress;s.authorized=false;
 await assert.rejects(s.step(),{code:'optimizer_trial_authority_changed'});assert.deepEqual(s.calls,prior);assert.equal(s.j.get('linked-trial',s.input.id).progress,progress);
 assert.throws(()=>s.runner.admit({...s.input,candidate:{...s.input.candidate,procedure_text:'Changed procedure'}}),{code:'optimizer_trial_conflict'});
});

test('linked host adapter yields bounded reviewer and frozen task-pair progress without claiming an unfinished observation',async t=>{
 const s=setup(t),adapter=trialEvaluationAdapter({trials:s.runner,planFor:()=>({family_id:s.input.family_id,packet:s.input.packet})});
 const input={case_id:s.input.case_id,stage:'offline',target:'optimizer-selection',baseline:s.input.baseline,candidate:s.input.candidate},options={job_id:s.input.job_id,signal:new AbortController().signal};
 let before=adapter.evaluationUnit(input,options);assert.equal(before.kind,'review');
 const a=await adapter.evaluate(input,{...options,unit_id:'adapter-review',timeout_ms:20000});assert.equal(a.pending,true);assert.equal(a.progress.key,before.key);assert.notEqual(a.progress.next_key,before.key);assert.equal(a.cost_candidate,undefined);
 before=adapter.evaluationUnit(input,options);assert.equal(before.kind,'evaluation');
 const b=await adapter.evaluate(input,{...options,unit_id:'adapter-evaluation',timeout_ms:30000});assert.equal(b.pending,true);assert.equal(b.progress.key,before.key);assert.deepEqual(s.calls,{review:1,evaluation:2});
 assert.equal(s.j.all('linked-trial-acceptance').length,0);assert.equal(s.j.all('independent-evaluation').length,1);
 assert.throws(()=>adapter.evaluationUnit({...input,target:'context-selection'},options),{code:'optimizer_trial_target_denied'});
 const failed=setup(t);failed.mode='interrupted';const broken=trialEvaluationAdapter({trials:failed.runner,planFor:()=>({family_id:failed.input.family_id,packet:failed.input.packet})});
 await assert.rejects(broken.evaluate(input,{...options,unit_id:'unknown-native-unit',timeout_ms:20000}),{code:'optimizer_native_settlement_unknown'});
 assert.equal(failed.j.all('linked-trial-unit')[0].outcome,'unknown');assert.equal(failed.calls.review,1);
});

test('close fences a pending trial, retains unknown settlement, and cannot publish a late response',async t=>{
 const s=setup(t);s.admit();const review=s.runner.review;let start,release,finished;
 const started=new Promise(r=>start=r),gate=new Promise(r=>release=r),done=new Promise(r=>finished=r);
 s.runner.review=async(...args)=>{start();await gate;try{return await review(...args);}finally{finished();}};
 const n=s.runner.next(s.input.id),pending=s.runner.advance(s.input.id,{unit_id:n.key,lease_ms:n.maximum_ms,signal:new AbortController().signal});
 await started;await s.runner.close();assert.equal((await pending).state,'held');assert.equal(s.j.get('linked-trial-unit',n.key).outcome,'unknown');assert(s.runner.busy);
 release();await done;await new Promise(r=>setImmediate(r));assert.equal(s.runner.busy,null);assert.equal(s.j.get('linked-trial',s.input.id).state,'held');assert.equal(s.j.all('linked-trial-acceptance').length,0);
 await assert.rejects(s.runner.advance(s.input.id,{unit_id:'after-close',lease_ms:20000,signal:new AbortController().signal}),{code:'optimizer_trials_closed'});
});

test('unreported reviewer usage cannot become free optimizer work',async t=>{
 const s=setup(t),review=s.runner.review;s.runner.review=async(...args)=>({...await review(...args),usage:{}});s.admit();const result=await s.step();
 assert.equal(result.state,'held');assert.equal(result.reason,'optimizer_trial_review_usage_unknown');assert.equal(s.j.all('linked-trial-acceptance').length,0);assert.equal(s.calls.review,1);
});

test('an exhausted trial reservation records a terminal hold through existing control capacity',async t=>{
 const s=setup(t),review=s.runner.review;s.runner.review=async(...args)=>{const result=await review(...args);s.j.db.prepare('UPDATE reservations SET bytes=0 WHERE id=?').run(s.input.reservation_id);return result;};
 s.admit();const result=await s.step();assert.equal(result.state,'held');assert.equal(result.reason,'reservation_exhausted');assert.equal(s.runner.next(s.input.id).state,'held');assert.equal(s.j.get('linked-trial',s.input.id).progress,0);assert.equal(s.calls.review,1);assert.equal(s.j.all('linked-trial-acceptance').length,0);
});
