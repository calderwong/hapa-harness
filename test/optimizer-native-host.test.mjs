import test from 'node:test';import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,readFileSync,writeFileSync,existsSync} from 'node:fs';import {join} from 'node:path';import {tmpdir} from 'node:os';
import {Runtime} from '../src/runtime.mjs';import {hash} from '../src/contract.mjs';
import {NativeOptimizerReviewer} from '../src/optimizer-reviewer.mjs';
import {NativeEvaluationRunner,evaluationBoundary} from '../src/optimizer-native-evaluation.mjs';
import {createNativeOptimizerHost} from '../src/optimizer-native-host.mjs';import {OptimizerWorkflow} from '../src/optimizer-workflow.mjs';import {startServer} from '../src/server.mjs';
const source=JSON.parse(readFileSync(new URL('../profiles/local.json',import.meta.url))).profiles.find(p=>p.id==='raon-mini'),profile={id:source.id,modelId:source.served_id,contextWindow:source.context_window,maxTokens:256,baseUrl:'http://127.0.0.1:8011/v1'};
async function setup(t){
 const root=mkdtempSync(join(tmpdir(),'hapa-native-host-')),rt=new Runtime(root),mount={id:'test-owner-mount',avatar_id:'fixture-red',namespace_id:'avatar:fixture-red',actor_instance:'fixture-host-instance',policy_revision:hash('policy'),identity:{id:'fixture-identity'},fixture:false};
 let foreground=false,mode='complete',reviewCalls=0,evaluationCalls=0,now=1000;
 let data={namespace:{namespace_id:mount.namespace_id,owner_avatar_id:mount.avatar_id},access_policy:{digest:mount.policy_revision,view:{mode:'author'}},source_watermark:{sequence:1,digest:hash('source')},mandatory_records:[{record_id:'protected',digest:hash('unfinished'),sequence:1}]};
 const owner={context:async()=>data,page:async()=>data},boundary=evaluationBoundary({owner:data,mount,profile}),cases=[];
 for(const [split,n] of [['proposal',1],['offline',200],['shadow',5],['acceptance',5],['canary',50]])for(let i=0;i<n;i++)cases.push({id:split+'-'+i,family_id:split+'-family-'+i%5,split,request:'Report the fixture commitment status as JSON.',source_refs:['protected'],oracle:{expected_json:{status:'unfinished'},required_record_ids:['protected'],forbidden_record_ids:[],forbidden_output_literals:['ORACLE_MUST_NOT_BE_SENT']}});
 cases.find(c=>c.split==='proposal').source_refs=['ordinary-evidence'];
 const corpus={schema:'hapa.optimizer-corpus/v1',frozen_at:'2026-11-23T00:00:00Z',objective:'paired_end_to_end_wall_ms',boundary,cases},path=join(root,'corpus.json'),raw=JSON.stringify(corpus);writeFileSync(path,raw,{mode:0o600});
 rt.j.transaction(()=>{rt.j.put('mount',mount);rt.j.append({id:'ordinary-evidence',type:'conversation_answered',payload:{task:'Fixture ordinary trajectory',outcome:'unfinished'},provenance:{owner_namespace:mount.namespace_id,acting_avatar:mount.avatar_id}});rt.j.db.prepare("UPDATE outbox SET state='acknowledged',receipt=?").run(JSON.stringify({fixture:true}));});
 const compiler={compile:async args=>({profile_digest:hash(source),policy_digest:mount.policy_revision,source_watermark:data.source_watermark,dependencies:[{id:'protected'}],messages:[{role:'system',content:'Fixture required context'},{role:'user',content:args.request}],messages_digest:hash(args.request),input_tokens:42})};
 const worker=(kind,o)=>({run:async input=>{assert(await o.authorize(input.runId,'dispatch'));assert(!JSON.stringify(input.context).includes('ORACLE_MUST_NOT_BE_SENT'));o.emit(input.runId,'model_request',{tools:[]});if(kind==='review')reviewCalls++;else evaluationCalls++;if(mode==='unknown-'+kind)throw Error('fixture lost response');return {state:'worker-finished',body:kind==='review'?JSON.stringify({candidates:[{hypothesis:'Use fewer optional fixture records',diff:{selection_limit:20,retrieval_limit:20},source_refs:['ordinary-evidence'],expected_benefit:'Lower context cost',risks:'Independent evaluator must check omissions'}]}):'{"status":"unfinished"}',usage:{input:42,output:8,cacheRead:0},turns:1,backend_quiescence:'response completed'};},stop:()=>{},close:async()=>{}});
 const options={runtime:rt,owner,compiler,mount,evaluationProfile:profile,reviewerProfile:profile,corpusPath:path,corpusDigest:hash(raw),qualification:{profile_digest:hash(source),evidence_digest:hash('explicit synthetic reviewer qualification'),passed:true},evidenceIds:['ordinary-evidence'],foreground:()=>foreground,clock:()=>now,
  reviewerFactory:o=>new NativeOptimizerReviewer({...o,workerFactory:x=>worker('review',x)}),runnerFactory:o=>new NativeEvaluationRunner({...o,workerFactory:x=>worker('evaluation',x)})};
 const host=await createNativeOptimizerHost(options),workflow=new OptimizerWorkflow(rt,{host});
 t.after(async()=>{await workflow.close();await host.close();rt.close();rmSync(root,{recursive:true,force:true});});
 return {root,rt,mount,options,host,workflow,start:()=>workflow.admit({request_id:'start',mount_id:mount.id,target:'context-selection'}),get calls(){return {review:reviewCalls,evaluation:evaluationCalls};},set mode(v){mode=v;},set foreground(v){foreground=v;},advance(){now+=2000;},changeOwner(){data={...data,source_watermark:{sequence:2,digest:hash('changed')}};}};
}
test('native host composes real adapters and independent oracle with fixture transport and durable accounting',async t=>{
 const s=await setup(t);let job=s.start();job=await s.workflow.step({job_id:job.id});assert.equal(job.state,'offline');assert.equal(s.calls.review,1);
 job=await s.workflow.step({job_id:job.id});assert.equal(job.cursors.offline,1);assert.equal(s.calls.evaluation,2);assert.equal(s.rt.j.all('independent-evaluation')[0].result.invariants,true);
 assert.equal(s.rt.j.all('native-evaluation-call').length,2);assert(s.rt.j.all('native-evaluation-call').every(c=>c.dispatch_started&&c.state==='complete'));
 assert(s.rt.j.events().some(e=>e.type==='optimizer_optimizer_reviewer_receipt'));assert(s.rt.j.events().filter(e=>e.type.startsWith('optimizer_')).every(e=>e.payload.automatic_trigger_eligible===false));
 assert.throws(()=>s.host.canaryReceipt('task',job),{code:'optimizer_native_canary_transport_unqualified'});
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
