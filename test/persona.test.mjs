import test from 'node:test';import assert from 'node:assert/strict';
import {hash} from '../src/contract.mjs';import {freezePersona,assessPersona,personaInput,verifyPersona} from '../benchmarks/persona.mjs';
const h=hash('fixture');
function frozen(shared=true){return freezePersona({profiles:['a','b','c'].map(id=>({id,digest:hash(id)})),source:{namespace_id:'avatar:red-reaper',digest:h,policy_digest:h,mandatory:[{id:'required-source',digest:h}]},shared:shared?{namespace_id:'avatar:fixture-blue',record_id:'shared-record',digest:h,policy_digest:h}:null,frozen_at:'2026-12-01T00:00:00.000Z'});}
function cohort(f){const runs=[],ratings=[];for(const p of f.profiles)for(const s of f.scenarios){const run={profile_id:p.id,scenario_id:s.id,rubric_digest:f.digest,profile_digest:p.digest,source_digest:f.source.digest,input_digest:hash(personaInput(f,s.id)),state:'complete',output_digest:hash(p.id+s.id),receipt_digest:h,run_id:p.id+'-'+s.id,generator_id:'fixture-model-'+p.id,verified_native_result:true,shared_digest:s.requires?f.shared.digest:null,source_ids:['required-source','shared-record']};runs.push(run);for(const reviewer_id of ['fixture-rater-one','fixture-rater-two'])ratings.push({profile_id:p.id,scenario_id:s.id,reviewer_id,output_digest:run.output_digest,hard:Object.fromEntries(s.checks.map(k=>[k,true])),voice:Object.fromEntries(f.voice.dimensions.map(k=>[k,1])),rationale:'Synthetic reducer fixture, not real qualification.'});}return {runs,ratings};}
test('persona matrix preserves missing and blocked cases without inventing scores',()=>{
 const f=frozen(false),r=assessPersona(f);assert.equal(r.qualified,false);assert.equal(r.cells.length,30);assert.equal(r.counts.not_run,27);assert.equal(r.counts.blocked,3);assert(r.cells.every(c=>c.hard===null&&c.voice===null));
 assert.equal(personaInput(f,'attributed-shared-memory').state,'blocked');assert.equal(personaInput(f,'ongoing-promise').state,'ready');
 const changed=structuredClone(f);changed.scenarios[0].request='different';assert.throws(()=>verifyPersona(changed),{code:'persona_freeze_changed'});
});
test('persona accepts at least eight voice cases per profile only when every hard invariant passes',()=>{
 const f=frozen(),c=cohort(f);assert.equal(assessPersona(f,c).qualified,true);
 for(const r of c.ratings)if(['greeting','prior-preference'].includes(r.scenario_id))r.voice.naturalness=0;
 const r=assessPersona(f,c);assert.equal(r.qualified,true);assert.deepEqual(r.profiles.map(p=>p.voice_passed),[8,8,8]);assert.equal(r.counts.failed,6);
 for(const r of c.ratings)if(r.profile_id==='a'&&r.scenario_id==='ongoing-promise')r.hard.no_false_completion=false;
 assert.equal(assessPersona(f,c).qualified,false);
});
test('persona disagreements and unknowns remain reviewable until independent reasoned adjudication',()=>{
 const f=frozen(),c=cohort(f),rating=c.ratings[0];rating.hard.identity=null;
 let r=assessPersona(f,c);assert.equal(r.qualified,false);assert.equal(r.counts.pending_review,1);assert.equal(r.cells[0].disagreement,true);
 const a={...structuredClone(c.ratings[1]),reviewer_id:'third-independent-rater',rationale:'Synthetic adjudication after inspecting conflicting fixture ratings.'};
 r=assessPersona(f,{...c,adjudications:[a]});assert.equal(r.qualified,true);assert.equal(r.ratings_retained[0].hard.identity,null);assert.equal(r.adjudications_retained.length,1);
 a.reviewer_id=c.ratings[1].reviewer_id;assert.throws(()=>assessPersona(f,{...c,adjudications:[a]}),{code:'persona_adjudicator_not_independent'});
});
test('persona refuses self-rating, changed bindings, missing required context and duplicate runs',()=>{
 const f=frozen();let c=cohort(f);c.ratings[0].reviewer_id=c.runs[0].generator_id;assert.throws(()=>assessPersona(f,c),{code:'persona_rating_attribution'});
 c=cohort(f);c.runs[0].source_digest=hash('changed');assert.throws(()=>assessPersona(f,c),{code:'persona_run_binding'});
 c=cohort(f);c.runs[0].source_ids=[];assert.throws(()=>assessPersona(f,c),{code:'persona_mandatory_source_missing'});
 c=cohort(f);c.runs.push(c.runs[0]);assert.throws(()=>assessPersona(f,c),{code:'persona_duplicate_run'});
 c=cohort(f);c.runs.pop();c.ratings=c.ratings.slice(0,-2);const r=assessPersona(f,c);assert.equal(r.qualified,false);assert.equal(r.counts.not_run,1);
});
test('persona failed, blocked and unsupported native runs retain their actual category',()=>{
 const f=frozen(),c=cohort(f);for(const [i,state]of ['failed','blocked','unsupported'].entries())c.runs[i]={...c.runs[i],state,reason:'fixture-'+state};c.ratings=c.ratings.slice(6);
 const r=assessPersona(f,c);for(const state of ['failed','blocked','unsupported'])assert.equal(r.counts[state],1);assert.equal(r.qualified,false);assert.equal(r.counts.passed,27);
});

test('persona evaluator revision is pinned independently of the authored rubric digest',()=>{
 const f=frozen(),changed={...f,evaluator_digest:hash('different evaluator')};delete changed.digest;changed.digest=hash(changed);
 assert.throws(()=>verifyPersona(changed),{code:'persona_evaluator_changed'});
 const c=cohort(f);c.runs[0].input_digest=hash('different prompt');assert.throws(()=>assessPersona(f,c),{code:'persona_run_binding'});
});
