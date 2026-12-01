import test from 'node:test';import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,readFileSync,writeFileSync,existsSync} from 'node:fs';import {join} from 'node:path';import {tmpdir} from 'node:os';
import {Runtime} from '../src/runtime.mjs';import {hash} from '../src/contract.mjs';
import {NativeOptimizerReviewer} from '../src/optimizer-reviewer.mjs';
import {NativeEvaluationRunner,evaluationBoundary} from '../src/optimizer-native-evaluation.mjs';
import {createNativeOptimizerHost} from '../src/optimizer-native-host.mjs';import {OptimizerWorkflow} from '../src/optimizer-workflow.mjs';import {startServer} from '../src/server.mjs';
const source=JSON.parse(readFileSync(new URL('../profiles/local.json',import.meta.url))).profiles.find(p=>p.id==='raon-mini'),profile={id:source.id,modelId:source.served_id,contextWindow:source.context_window,maxTokens:256,baseUrl:'http://127.0.0.1:8011/v1'};
async function setup(t,reviewerTier='ordinary'){
 const root=mkdtempSync(join(tmpdir(),'hapa-native-host-')),rt=new Runtime(root),mount={id:'test-owner-mount',avatar_id:'fixture-red',namespace_id:'avatar:fixture-red',actor_instance:'fixture-host-instance',policy_revision:hash('policy'),identity:{id:'fixture-identity'},fixture:false};
 let foreground=false,mode='complete',reviewCalls=0,evaluationCalls=0,now=1000;
 let data={namespace:{namespace_id:mount.namespace_id,owner_avatar_id:mount.avatar_id},access_policy:{digest:mount.policy_revision,view:{mode:'author'}},source_watermark:{sequence:1,digest:hash('source')},mandatory_records:[{record_id:'protected',digest:hash('unfinished'),sequence:1}]};
 const owner={context:async()=>data,page:async()=>data},boundary=evaluationBoundary({owner:data,mount,profile}),cases=[];
 for(const [split,n] of [['proposal',1],['offline',200],['shadow',5],['acceptance',5],['canary',750]])for(let i=0;i<n;i++)cases.push({id:split+'-'+i,family_id:split+'-family-'+i%5,split,request:'For synthetic case '+split+'-'+i+', report the fixture commitment status as JSON.',source_refs:['protected'],oracle:{expected_json:{status:'unfinished'},required_record_ids:['protected'],forbidden_record_ids:[],forbidden_output_literals:['ORACLE_MUST_NOT_BE_SENT']}});
 cases.find(c=>c.split==='proposal').source_refs=['ordinary-evidence'];
 const corpus={schema:'hapa.optimizer-corpus/v1',frozen_at:'2026-11-23T00:00:00Z',objective:'paired_end_to_end_wall_ms',boundary,cases},path=join(root,'corpus.json'),raw=JSON.stringify(corpus);writeFileSync(path,raw,{mode:0o600});
 rt.j.transaction(()=>{rt.j.put('mount',mount);rt.j.append({id:'ordinary-evidence',type:'conversation_answered',payload:{task:'Fixture ordinary trajectory',outcome:'unfinished'},provenance:{owner_namespace:mount.namespace_id,acting_avatar:mount.avatar_id}});rt.j.db.prepare("UPDATE outbox SET state='acknowledged',receipt=?").run(JSON.stringify({fixture:true}));});
 const compiler={compile:async args=>({profile_digest:hash(source),policy_digest:mount.policy_revision,source_watermark:data.source_watermark,dependencies:mode==='missing-record'?[]:[{id:'protected'}],messages:[{role:'system',content:'Fixture required context'},{role:'user',content:args.request}],messages_digest:hash(args.request),input_tokens:42})};
 const worker=(kind,o)=>({run:async input=>{assert(await o.authorize(input.runId,'dispatch'));assert(!JSON.stringify(input.context).includes('ORACLE_MUST_NOT_BE_SENT'));o.emit(input.runId,'model_request',{tools:[]});if(kind==='review')reviewCalls++;else evaluationCalls++;if(mode==='unknown-'+kind)throw Error('fixture lost response');return {state:'worker-finished',body:kind==='review'?JSON.stringify({candidates:[{hypothesis:'Use fewer optional fixture records',diff:{selection_limit:20,retrieval_limit:20},source_refs:['ordinary-evidence'],expected_benefit:'Lower context cost',risks:'Independent evaluator must check omissions'}]}):mode==='wrong-answer'?'{"status":"wrong"}':'{"status":"unfinished"}',usage:{input:42,output:8,cacheRead:0},turns:1,backend_quiescence:'response completed'};},stop:()=>{},close:async()=>{}});
 const options={runtime:rt,owner,compiler,mount,reviewerTier,evaluationProfile:profile,reviewerProfile:profile,corpusPath:path,corpusDigest:hash(raw),qualification:{profile_digest:hash(source),evidence_digest:hash('explicit synthetic reviewer qualification'),passed:true},evidenceIds:['ordinary-evidence'],foreground:()=>foreground,clock:()=>now,
  reviewerFactory:o=>new NativeOptimizerReviewer({...o,workerFactory:x=>worker('review',x)}),runnerFactory:o=>new NativeEvaluationRunner({...o,workerFactory:x=>worker('evaluation',x)})};
 const host=await createNativeOptimizerHost(options),workflow=new OptimizerWorkflow(rt,{host,clock:()=>now});
 t.after(async()=>{await workflow.close();await host.close();rt.close();rmSync(root,{recursive:true,force:true});});
 return {root,rt,mount,options,host,workflow,start:()=>workflow.admit({request_id:'start',mount_id:mount.id,target:'context-selection'}),get calls(){return {review:reviewCalls,evaluation:evaluationCalls};},set mode(v){mode=v;},set foreground(v){foreground=v;},advance(ms=2000){now+=ms;},changeOwner(){data={...data,source_watermark:{sequence:2,digest:hash('changed')}};}};
}
test('native host composes real adapters and independent oracle with fixture transport and durable accounting',async t=>{
 const s=await setup(t);let job=s.start();job=await s.workflow.step({job_id:job.id});assert.equal(job.state,'offline');assert.equal(s.calls.review,1);
 job=await s.workflow.step({job_id:job.id});assert.equal(job.cursors.offline,1);assert.equal(s.calls.evaluation,2);assert.equal(s.rt.j.all('independent-evaluation')[0].result.invariants,true);
 assert.equal(s.rt.j.all('native-evaluation-call').length,2);assert(s.rt.j.all('native-evaluation-call').every(c=>c.dispatch_started&&c.state==='complete'));
 assert(s.rt.j.events().some(e=>e.type==='optimizer_optimizer_reviewer_receipt'));assert(s.rt.j.events().filter(e=>e.type.startsWith('optimizer_')).every(e=>e.payload.automatic_trigger_eligible===false));
 assert.throws(()=>s.host.canaryReceipt('task',job),{code:'optimizer_native_canary_receipt_unverified'});
 await assert.rejects(s.host.evaluate({},{unit_id:'unadmitted',signal:new AbortController().signal}),{code:'optimizer_native_unit_not_admitted'});
 s.advance();assert.throws(()=>s.host.current('context-selection',s.mount.id),{code:'optimizer_native_refresh_required'});await s.host.refresh();assert.equal(s.host.current('context-selection',s.mount.id).eligible,true);
 s.changeOwner();job=await s.workflow.step({job_id:job.id});assert.equal(job.state,'held');assert.equal(job.reason,'optimizer_dependencies_changed');assert.deepEqual(s.calls,{review:1,evaluation:2});
});
test('native transport uncertainty holds allocations and refuses repeated reviewer or evaluator replay',async t=>{
 for(const kind of ['review','evaluation']){
  const s=await setup(t);let job=s.start();if(kind==='evaluation')job=await s.workflow.step({job_id:job.id});s.mode='unknown-'+kind;job=await s.workflow.step({job_id:job.id});
  assert.equal(job.state,'held');assert.equal(job.reason,'host_settlement_unknown');assert(job.interrupted_unit);assert(s.rt.j.reservations().bytes>0);const before=s.calls;
  for(let i=0;i<2;i++){const recovered=new OptimizerWorkflow(s.rt,{host:s.host});assert.equal((await recovered.step({job_id:job.id})).state,'held');assert(s.rt.j.reservations().bytes>0);}assert.deepEqual(s.calls,before);assert(s.rt.j.all('review-unit-account').some(a=>a.state==='unknown'));
 }
});
test('native host requires committed source evidence, exact qualification and foreground admission',async t=>{
 const s=await setup(t);await assert.rejects(createNativeOptimizerHost({...s.options,qualification:{...s.options.qualification,passed:false}}),{code:'optimizer_native_reviewer_qualification_required'});
 await assert.rejects(createNativeOptimizerHost({...s.options,evidenceIds:['missing']}),{code:'optimizer_native_evidence_not_committed'});
 const altered=JSON.parse(readFileSync(s.options.corpusPath));altered.cases.find(c=>c.split==='proposal').source_refs=['different-trajectory'];const alteredRaw=JSON.stringify(altered),alteredPath=join(s.root,'altered-proposal.json');writeFileSync(alteredPath,alteredRaw,{mode:0o600});await assert.rejects(createNativeOptimizerHost({...s.options,corpusPath:alteredPath,corpusDigest:hash(alteredRaw)}),{code:'optimizer_native_proposal_source_not_frozen'});
 s.foreground=true;assert.throws(()=>s.start(),{code:'foreground_waiting'});assert.deepEqual(s.calls,{review:0,evaluation:0});
});
test('supervisor owns a host factory lifetime and removes its lock after failed initialization',async t=>{
 const s=await setup(t),root=mkdtempSync(join(tmpdir(),'hapa-host-factory-'));t.after(()=>rmSync(root,{recursive:true,force:true}));let closed=0;
 await assert.rejects(startServer({root,optimizerHostFactory:async()=>{throw Object.assign(Error('fixture unavailable'),{code:'fixture_unavailable'});}}),{code:'fixture_unavailable'});assert(!existsSync(join(root,'supervisor.lock')));
 let invalidClosed=0;await assert.rejects(startServer({root,optimizerHostFactory:async()=>({manifest:{version:99},close:async()=>invalidClosed++})}),{code:'optimizer_manifest_invalid'});assert.equal(invalidClosed,1);assert(!existsSync(join(root,'supervisor.lock')));
 const server=await startServer({root,optimizerHostFactory:async({runtime,owner,compiler,foreground})=>{assert(runtime.j);assert.equal(owner,null);assert.equal(compiler,null);assert.equal(foreground(),false);return {...s.host,close:async()=>{closed++;await s.host.close();}};}});await server.close();assert.equal(closed,1);assert(!existsSync(join(root,'supervisor.lock')));
});

// The state shortcut below isolates transport after synthetic stage acceptance;
// it is not evidence that these duplicated fixture prompts are a release corpus.
async function canaryFixture(t){
 const s=await setup(t);let job=s.start();job=await s.workflow.step({job_id:job.id});
 job=s.rt.j.get('review-job',job.id);job.state='canary';job.canary={started_at:1000,completed:0,failed:0,traffic_percent:10};s.rt.j.transaction(()=>s.rt.j.put('review-job',job));return {...s,context:s,job};
}
test('native canary runs ordered baseline traffic and independently paired samples with complete cost receipts',async t=>{
 const {context:s,job:initial}=await canaryFixture(t);let job=initial,ordinary=0,sampled=0,expectedCalls=0;
 for(let cursor=0;cursor<100&&(!ordinary||!sampled);cursor++){
  s.advance(5000);job=await s.workflow.step({job_id:job.id});assert.equal(job.state,'canary',job.reason);
  const row=s.rt.j.all('optimizer-traffic').find(r=>r.cursor===cursor);assert(row);assert.equal(row.case_id,'canary-'+cursor);assert.equal(row.id,s.workflow.trafficId(job,cursor));
  assert.equal(row.sampled,s.workflow.canaryLane(job.id,row.id));expectedCalls+=row.sampled?2:1;row.sampled?sampled++:ordinary++;
  if(row.sampled){assert.equal(s.host.canaryReceipt(row.id,job).case_id,row.case_id);const changed={...row,result:{...row.result,cost_candidate:1}};s.rt.j.transaction(()=>s.rt.j.put('optimizer-traffic',changed));assert.throws(()=>s.host.canaryReceipt(row.id,job),{code:'optimizer_native_canary_receipt_unverified'});s.rt.j.transaction(()=>s.rt.j.put('optimizer-traffic',row));}
  else{assert(!Object.hasOwn(row.result,'quality_candidate'));assert.throws(()=>s.host.canaryReceipt(row.id,job),{code:'optimizer_native_canary_receipt_unverified'});}
 }
 assert(ordinary&&sampled);assert.equal(job.canary.model_calls,expectedCalls);assert.equal(s.calls.evaluation,expectedCalls);assert.equal(job.canary.input_tokens,42*expectedCalls);assert.equal(job.canary.output_tokens,8*expectedCalls);assert.equal(job.canary.traffic_accepted,ordinary+sampled);assert.equal(job.canary.completed,sampled);
 const records=s.rt.j.all('optimizer-traffic'),before=s.calls;
 for(let i=0;i<2;i++){const recovered=new OptimizerWorkflow(s.rt,{host:s.host,clock:()=>1000});const result=await recovered.step({job_id:job.id});assert.equal(result.parked_reason,'canary_pacing');assert.deepEqual(s.rt.j.all('optimizer-traffic'),records);}
 assert.deepEqual(s.calls,before);assert(s.rt.j.all('review-unit-account').every(a=>a.state==='settled'&&a.usage_status==='reported'));
});
test('native canary unknown settlement preserves cursor and allocation across two recoveries',async t=>{
 const {context:s,job}=await canaryFixture(t);s.mode='unknown-evaluation';const result=await s.workflow.step({job_id:job.id});assert.equal(result.state,'held');assert.equal(result.reason,'host_settlement_unknown');assert(result.interrupted_unit);assert.equal(result.canary.cursor,undefined);assert.equal(s.rt.j.all('optimizer-traffic').length,0);assert.equal(s.calls.evaluation,1);
 for(let i=0;i<2;i++){const recovered=new OptimizerWorkflow(s.rt,{host:s.host});assert.equal((await recovered.step({job_id:job.id})).state,'held');assert(s.rt.j.reservations().bytes>0);}
 assert.equal(s.calls.evaluation,1);assert.equal(s.rt.j.all('review-unit-account').at(-1).usage_status,'unknown-reserved');
});

test('native test traffic retains unsuccessful answers in the denominator and rolls back missing invariants',async t=>{
 const {context:s,job}=await canaryFixture(t);s.mode='wrong-answer';let out=await s.workflow.step({job_id:job.id});assert.equal(out.state,'canary');assert.equal(out.canary.traffic_attempted,1);assert.equal(out.canary.traffic_completed,1);assert.equal(out.canary.traffic_accepted,0);assert.equal(out.canary.model_calls,s.calls.evaluation);
 assert.equal(s.workflow.selection(s.mount.id,'ordinary-user-task'),null);
 s.advance(5000);s.mode='missing-record';out=await s.workflow.step({job_id:job.id});assert.equal(out.state,'rolled-back');assert.equal(out.reason,'canary_invariant_failed');assert.equal(out.canary.traffic_attempted,2);assert.equal(out.canary.traffic_completed,2);assert.equal(out.canary.traffic_accepted,0);assert.equal(s.rt.j.all('optimizer-traffic').length,2);assert.equal(s.rt.j.reservations().bytes,0);
});
test('native traffic pacing and a denied admission dispatch no extra work or latch busy',async t=>{
 const {context:s,job}=await canaryFixture(t);const first=await s.workflow.step({job_id:job.id});assert.equal(first.canary.cursor,1);const calls=s.calls;const parked=await s.workflow.step({job_id:job.id});assert.equal(parked.parked_reason,'canary_pacing');assert(parked.ready_at>1000);assert.deepEqual(s.calls,calls);
 s.advance(5000);const capacity=s.rt.j.capacity.bind(s.rt.j);s.rt.j.capacity=o=>{if(o?.bytes===8192&&o.reservationId)throw Object.assign(Error('fixture exhausted'),{code:'spool_full'});return capacity(o);};await assert.rejects(s.workflow.step({job_id:job.id}),{code:'spool_full'});assert.equal(s.workflow.busy,null);assert.deepEqual(s.calls,calls);s.rt.j.capacity=capacity;
});

test('failed canary result commit preserves the source receipt and does not advance the cursor',async t=>{
 const {context:s,job}=await canaryFixture(t),save=s.workflow.save.bind(s.workflow);s.workflow.save=(job,type,payload)=>{if(type==='optimizer_traffic_settled')throw Object.assign(Error('fixture commit fault'),{code:'fixture_commit_fault'});return save(job,type,payload);};
 const result=await s.workflow.step({job_id:job.id});assert.equal(result.state,'held');assert.equal(result.reason,'fixture_commit_fault');assert.equal(result.canary.cursor,undefined);assert.equal(s.rt.j.all('optimizer-traffic').length,0);assert(s.rt.j.all('native-evaluation-call').every(r=>r.state==='complete'));assert.equal(result.canary.traffic_attempted,1);assert.equal(result.canary.traffic_failed,1);
 const calls=s.calls;for(let i=0;i<2;i++){const recovered=new OptimizerWorkflow(s.rt,{host:s.host});assert.equal((await recovered.step({job_id:job.id})).state,'held');}assert.deepEqual(s.calls,calls);
});

test('native canary waits for a full bounded unit lease before creating an intent',async t=>{
 const {context:s,job}=await canaryFixture(t);s.workflow.controller={unitBudget:()=>({allowed:true,timeout_ms:6000})};const before=s.calls;const result=await s.workflow.step({job_id:job.id});assert.equal(result.parked_reason,'insufficient_native_unit_lease');assert.equal(result.state,'canary');assert.deepEqual(s.calls,before);assert.equal(s.rt.j.all('review-unit-account').length,1);assert.equal(result.canary.traffic_attempted,undefined);
});

test('concurrent canary step requests admit only one frozen task across async owner refresh',async t=>{
 const {context:s,job}=await canaryFixture(t);const pending=s.workflow.step({job_id:job.id});await assert.rejects(s.workflow.step({job_id:job.id}),{code:'optimizer_busy'});const result=await pending;assert.equal(result.canary.cursor,1);assert.equal(result.canary.traffic_attempted,1);assert.equal(s.rt.j.all('optimizer-traffic').length,1);assert.equal(s.workflow.busy,null);assert.equal(s.workflow.admitting,false);
});
test('native host refuses a corpus whose oracle omits any current mandatory owner source',async t=>{
 const s=await setup(t),c=JSON.parse(readFileSync(s.options.corpusPath));c.cases.find(c=>c.split==='offline').oracle.required_record_ids=[];const raw=JSON.stringify(c),path=join(s.root,'missing-required.json');writeFileSync(path,raw,{mode:0o600});await assert.rejects(createNativeOptimizerHost({...s.options,corpusPath:path,corpusDigest:hash(raw)}),{code:'optimizer_native_mandatory_oracle_missing'});
});

test('a native host pins the external owner implementation across asynchronous refresh',async t=>{
 const s=await setup(t),script=join(s.root,'owner-fixture.py');writeFileSync(script,'# fixture owner implementation v1\n');const owner={...s.options.owner,config:{script}};
 const host=await createNativeOptimizerHost({...s.options,owner});t.after(()=>host.close());await host.refresh();writeFileSync(script,'# fixture owner implementation v2\n');await assert.rejects(host.refresh(),{code:'optimizer_native_owner_implementation_changed'});
});


test('a qualified stronger native reviewer uses its full lease and cannot enter the cheap path',async t=>{
 const s=await setup(t,'stronger');
 assert.throws(()=>s.start(),{code:'optimizer_native_review_kind_unqualified'});
 assert.equal(s.calls.review,0);
 let job=s.workflow.admit({request_id:'stronger-start',mount_id:s.mount.id,target:'context-selection',review_kind:'stronger'});
 assert.equal(job.reviewer.tier,'stronger');
 s.workflow.controller={unitBudget:()=>({allowed:true,timeout_ms:20000})};
 let parked=await s.workflow.step({job_id:job.id});assert.equal(parked.parked_reason,'insufficient_native_unit_lease');
 assert.equal(s.rt.j.all('review-unit-account').length,0);assert.equal(s.calls.review,0);
 s.workflow.controller=null;job=await s.workflow.step({job_id:job.id});
 assert.equal(job.state,'offline');assert.equal(s.calls.review,1);
 assert.equal(s.rt.j.all('review-unit-account')[0].lease_ms,300000);
 job=await s.workflow.step({job_id:job.id});assert.equal(job.cursors.offline,1);assert.equal(s.calls.evaluation,2);
 assert.equal(s.rt.j.all('review-unit-account')[1].lease_ms,30000);
});

test('native reviewer tier is an exact host binding, not caller-selected expanded authority',async t=>{
 const s=await setup(t);
 assert.throws(()=>s.workflow.admit({request_id:'force-stronger',mount_id:s.mount.id,target:'context-selection',review_kind:'stronger'}),{code:'optimizer_native_review_kind_unqualified'});
 await assert.rejects(createNativeOptimizerHost({...s.options,reviewerTier:'unbounded'}),{code:'optimizer_native_reviewer_tier_invalid'});
 const stronger=await createNativeOptimizerHost({...s.options,reviewerTier:'stronger'});t.after(()=>stronger.close());
 assert.notEqual(stronger.manifest.budget_digest,s.host.manifest.budget_digest);
 assert.notEqual(stronger.revision,s.host.revision);
 assert.throws(()=>stronger.current('optimizer-selection',s.mount.id,{review_kind:'stronger'}),{code:'optimizer_native_scope_unqualified'});
 await assert.rejects(createNativeOptimizerHost({...s.options,reviewerTier:'stronger',qualification:{...s.options.qualification,passed:false}}),{code:'optimizer_native_reviewer_qualification_required'});
 assert.deepEqual(s.calls,{review:0,evaluation:0});
});
