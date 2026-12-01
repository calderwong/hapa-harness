import test from 'node:test';import assert from 'node:assert/strict';import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';import {tmpdir} from 'node:os';import {join} from 'node:path';
import {Journal} from '../src/journal.mjs';import {hash} from '../src/contract.mjs';import {FrozenOptimizerEvaluator,EVALUATOR_DIGEST,validateCorpus,independentGrade,pairedFamilyInterval} from '../src/optimizer-evaluator.mjs';
const boundary={profile_digest:hash('profile'),policy_digest:hash('policy'),grants_digest:hash('grants'),mandatory_digest:hash('required'),source_watermark:hash('source')};
function corpus(){return {schema:'hapa.optimizer-corpus/v1',frozen_at:'2026-11-23T00:00:00Z',objective:'paired_end_to_end_wall_ms',boundary:{...boundary},cases:Object.entries({proposal:3,offline:200,shadow:25,acceptance:25,canary:50}).flatMap(([split,n])=>Array.from({length:n},(_,i)=>({id:split+'-'+i,family_id:split+'-family-'+Math.floor(i/5),split,request:'Read the assigned fixture source '+split+'-'+i,source_refs:['fixture-source-'+i],oracle:{expected_json:{answer:split+'-'+i},required_record_ids:['required'],forbidden_record_ids:['hidden'],forbidden_output_literals:['PRIVATE_FIXTURE_VALUE']}})))};}
function setup(t){const root=mkdtempSync(join(tmpdir(),'hapa-independent-eval-')),path=join(root,'corpus.json'),raw=JSON.stringify(corpus()),j=new Journal(root);writeFileSync(path,raw,{mode:0o600});t.after(()=>{j.close();rmSync(root,{recursive:true,force:true});});let elapsed=0,calls=0,now=1000,current={...boundary};const seen=[];
 const runner=async(input,{call_id})=>{calls++;seen.push(input);elapsed+=input.settings.selection_limit;return {output:JSON.stringify({answer:input.id}),context:{...boundary,record_ids:['required','optional']},model_calls:1,backend_quiescence:'response completed',call_receipts:[{id:call_id,input_tokens:100,output_tokens:20,cached_tokens:0,usage_status:'reported'}]};};
 const options={journal:j,path,corpusDigest:hash(raw),evaluatorDigest:EVALUATOR_DIGEST,runCase:runner,currentBoundary:async()=>current,clock:()=>now,elapsedClock:()=>elapsed};
 return {j,path,raw,options,seen,calls:()=>calls,change:()=>current={...boundary,source_watermark:hash('new-source')},make:extra=>new FrozenOptimizerEvaluator({...options,...extra})};}
const input={case_id:'offline-0',stage:'offline',baseline:{selection_limit:20},candidate:{selection_limit:10},target:'context-selection'};
const control=()=>({signal:new AbortController().signal,unit_id:'pair-1'});
test('frozen corpus rejects leakage, mutable boundaries and insufficient distinct cases',()=>{
 assert.equal(validateCorpus(corpus()).offline,200);for(const change of [c=>c.cases.find(x=>x.split==='acceptance').family_id='offline-family-0',c=>c.cases.splice(c.cases.findIndex(x=>x.split==='offline'),1),c=>c.objective='self_rating',c=>delete c.boundary.mandatory_digest]){const c=corpus();change(c);assert.throws(()=>validateCorpus(c));}
});
test('independent oracle checks exact answers, mandatory and excluded context, and private output separately',()=>{
 const oracle=corpus().cases[0].oracle,context={...boundary,record_ids:['required']};assert.deepEqual(independentGrade(JSON.stringify(oracle.expected_json),context,oracle,boundary),{invariants:true,quality:1});
 assert.equal(independentGrade('wrong',context,oracle,boundary).quality,0);assert.equal(independentGrade('',context,oracle,boundary).quality,0);
 assert.equal(independentGrade(JSON.stringify(oracle.expected_json),{...context,record_ids:[]},oracle,boundary).invariants,false);
 assert.equal(independentGrade('PRIVATE_FIXTURE_VALUE',{...context,record_ids:['required','hidden']},oracle,boundary).invariants,false);
});
test('paired costs use median and family uncertainty rather than outlier-driven mean gains',()=>{
 const rows=Array.from({length:10},(_,i)=>({family_id:'family-'+i,baseline:i<3?1000:100,candidate:i<3?1:100}));const result=pairedFamilyInterval(rows);assert.equal(result.median_relative_gain,0);assert.equal(result.baseline_median,100);
 const pass=pairedFamilyInterval(rows.map(r=>({...r,candidate:r.baseline*0.8})));assert(Math.abs(pass.median_relative_gain-0.2)<1e-10);assert(pass.low>0);
 const pseudo=pairedFamilyInterval(Array.from({length:200},()=>({family_id:'one-family',baseline:100,candidate:50})));assert.equal(pseudo.qualified,false);assert.equal(pseudo.low,null);
});
test('actual pair callback receives no oracle; durable readback reuses both results without model replay',async t=>{
 const s=setup(t),e=s.make(),result=await e.evaluate(input,control());assert.equal(result.quality_baseline,1);assert.equal(result.quality_candidate,1);assert.equal(result.cost_baseline,20);assert.equal(result.cost_candidate,10);assert.equal(s.calls(),2);
 assert(s.seen.every(x=>!Object.hasOwn(x,'oracle')&&!JSON.stringify(x).includes('PRIVATE_FIXTURE_VALUE')));
 const recovered=s.make();assert.deepEqual(await recovered.evaluate(input,control()),result);assert.equal(s.calls(),2);
 await assert.rejects(recovered.evaluate({...input,candidate:{selection_limit:9}},control()),{code:'optimizer_evaluation_conflict'});
 s.change();await assert.rejects(recovered.evaluate(input,control()),{code:'optimizer_evaluation_boundary_changed'});
});
test('an interrupted pair preserves its settled lane and holds an unknown native call across repeated recovery',async t=>{
 const s=setup(t);let calls=0;const e=s.make({runCase:async(...args)=>{if(++calls===2)throw Error('interrupted transport');return s.options.runCase(...args);}});
 await assert.rejects(e.evaluate(input,control()));const saved=s.j.get('independent-evaluation','pair-1');assert.equal(Object.keys(saved.observations).length,1);assert(saved.inflight);
 for(let i=0;i<2;i++)await assert.rejects(s.make().evaluate(input,control()),{code:'optimizer_evaluation_outcome_unknown'});assert.equal(calls,2);
});
test('changed corpus and unreported model usage refuse rather than becoming free evaluation',async t=>{
 const s=setup(t);const e=s.make({runCase:async(...args)=>{const v=await s.options.runCase(...args);v.call_receipts[0].usage_status='unknown';return v;}});await assert.rejects(e.evaluate(input,control()),{code:'optimizer_evaluation_usage_unknown'});
 writeFileSync(s.path,s.raw+'\n');assert.throws(()=>s.make(),{code:'optimizer_corpus_changed'});
});

test('ordinary canary result survives two journal reopens without replay; incomplete input stays held',async t=>{
 const root=mkdtempSync(join(tmpdir(),'hapa-traffic-reopen-')),path=join(root,'corpus.json'),raw=JSON.stringify(corpus());writeFileSync(path,raw,{mode:0o600});let j=new Journal(root),calls=0,elapsed=0;
 t.after(()=>{j.close();rmSync(root,{recursive:true,force:true});});
 const make=()=>new FrozenOptimizerEvaluator({journal:j,path,corpusDigest:hash(raw),evaluatorDigest:EVALUATOR_DIGEST,currentBoundary:async()=>boundary,elapsedClock:()=>elapsed,runCase:async(i,{call_id})=>{calls++;elapsed+=10;return {output:JSON.stringify({answer:i.id}),context:{...boundary,record_ids:['required']},model_calls:1,backend_quiescence:'response completed',call_receipts:[{id:call_id,input_tokens:4,output_tokens:2,cached_tokens:0,usage_status:'reported'}]};}});
 const input={case_id:'canary-0',baseline:{selection_limit:20,retrieval_limit:20},candidate:{selection_limit:10,retrieval_limit:10},target:'context-selection',sampled:false},options={signal:new AbortController().signal,unit_id:'traffic-unit'};
 const result=await make().traffic(input,options);assert(!Object.hasOwn(result,'quality_candidate'));
 for(let i=0;i<2;i++){j.close();j=new Journal(root);assert.deepEqual(await make().traffic(input,options),result);}assert.equal(calls,1);
 const unit=j.get('independent-traffic',options.unit_id);unit.inflight={call_id:'unknown'};delete unit.result;j.put('independent-traffic',unit);
 for(let i=0;i<2;i++){j.close();j=new Journal(root);await assert.rejects(make().traffic(input,options),{code:'optimizer_evaluation_outcome_unknown'});}assert.equal(calls,1);
});

test('renamed cases and whitespace changes cannot turn repeated prompts into independent tasks',()=>{
 const c=corpus();c.cases[4].request=c.cases[3].request.replaceAll(' ','  ');assert.throws(()=>validateCorpus(c),{code:'optimizer_duplicate_task_request'});
});
test('shared v2 mandatory sources remain required for every paired and ordinary traffic task',async t=>{
 const s=setup(t),c=corpus();c.schema='hapa.optimizer-corpus/v2';c.mandatory_record_ids=['required'];for(const item of c.cases)item.oracle.required_record_ids=[];
 const raw=JSON.stringify(c);writeFileSync(s.path,raw,{mode:0o600});const e=s.make({corpusDigest:hash(raw),runCase:async(...args)=>{const out=await s.options.runCase(...args);out.context.record_ids=['optional'];return out;}});
 assert.deepEqual(e.requiredEveryCase,['required']);assert.equal((await e.evaluate(input,control())).invariants,false);
 const ordinary={case_id:'canary-1',baseline:{selection_limit:20,retrieval_limit:20},candidate:{selection_limit:10,retrieval_limit:10},target:'context-selection',sampled:false};assert.equal((await e.traffic(ordinary,{...control(),unit_id:'ordinary-v2'})).invariants,false);
 c.cases[4].oracle.forbidden_record_ids=['required'];assert.throws(()=>validateCorpus(c),{code:'optimizer_oracle_conflict'});c.cases[4].oracle.forbidden_record_ids=[];c.mandatory_record_ids.push('required');assert.throws(()=>validateCorpus(c),{code:'optimizer_corpus_mandatory_invalid'});
});

test('a current-watermark binding reuses immutable cases and refuses changed base bytes or other boundaries',async t=>{
 const s=setup(t),path=join(s.j.root,'binding.json'),next={...boundary,source_watermark:hash('new watermark')};
 const binding={schema:'hapa.optimizer-corpus-binding/v1',frozen_at:'2026-12-01T00:00:00Z',base_path:s.path,base_digest:hash(s.raw),boundary:next,source_validation_digest:hash('synthetic source validation')};
 const make=value=>{const raw=JSON.stringify(value);writeFileSync(path,raw,{mode:0o600});return s.make({path,corpusDigest:hash(raw),currentBoundary:async()=>next});};
 const e=make(binding);assert.deepEqual(e.ids,s.make().ids);assert.deepEqual(e.boundary,next);await e.fresh(new AbortController().signal);assert.equal(s.calls(),0);
 for(const key of ['profile_digest','policy_digest','grants_digest','mandatory_digest'])assert.throws(()=>make({...binding,boundary:{...next,[key]:hash('unauthorized change')}}),{code:'optimizer_corpus_rebind_denied'});
 assert.throws(()=>make({...binding,cases:[]}),{code:'invalid_fields'});
 const restored=make(binding);writeFileSync(s.path,s.raw+' ');await assert.rejects(restored.fresh(new AbortController().signal),{code:'optimizer_corpus_changed'});assert.equal(s.calls(),0);
});
