import {hash,id,fail,exact} from './contract.mjs';
const allowed=new Set(['selection_limit','retrieval_limit','procedure_text','routing_threshold']);
// Only the host controller owns evaluation, canary observations and promotion.
// No candidate-provided score, evaluator, grants or budget is accepted.
export class Optimizer {
 constructor(journal,{clock=Date.now,evaluator,evaluatorDigest,policy={candidateLimit:2,proposalMs:20000,canaryMinTasks:50,canaryMinMs:3600000}}={}){this.j=journal;this.clock=clock;this.evaluator=evaluator;this.evaluatorDigest=evaluatorDigest;this.policy=Object.freeze({...policy});}
 recordEvidence({origin,watermark,target,revision,substantive}){
  if(origin==='optimizer'||!substantive)return {eligible:false,reason:'not_fresh_substantive_work'};
  return this.j.transaction(()=>{const key=hash({target,watermark});if(this.j.get('review_evidence',key))return {eligible:false,reason:'duplicate'};this.j.capacity();this.j.put('review_evidence',{id:key,origin,watermark,target,revision,at:this.clock()});return {eligible:true};});
 }
 schedule({target,revision,watermark,objective='context',foregroundWaiting=false}){
  return this.j.transaction(()=>{
   const key=hash({target,revision,watermark,objective});const old=this.j.get('experiment',key);if(old)return old;
   if(foregroundWaiting)return {state:'parked',reason:'foreground_waiting'};
   if(this.j.all('experiment').some(x=>['proposing','evaluating','shadow','canary'].includes(x.state)))return {state:'parked',reason:'reviewer_capacity'};
   const eligible=this.j.all('review_evidence').filter(e=>e.target===target&&e.revision===revision&&!e.consumed);
   if(!eligible.length||(!eligible.some(e=>this.clock()-e.at>=120000)&&eligible.length<3))return {state:'parked',reason:'insufficient_evidence'};
   if(this.j.all('experiment').some(e=>e.target===target&&this.clock()-e.created_at<60000))return {state:'parked',reason:'debounce'};
   this.j.capacity();for(const e of eligible)this.j.put('review_evidence',{...e,consumed:key});
   return this.j.put('experiment',{id:key,target,base_revision:revision,watermark,objective,state:'proposing',created_at:this.clock(),deadline:this.clock()+this.policy.proposalMs,candidates:[],evaluator_digest:this.evaluatorDigest??null,reviewer_profile:null,trigger_depth:0});
  });
 }
 propose(experimentId,candidate){return this.j.transaction(()=>{
  const e=this.require(experimentId);if(e.state!=='proposing'||this.clock()>e.deadline)fail('proposal_not_admitted');
  exact(candidate,['hypothesis','diff','source_refs','reviewer_profile','parent_experiment']);
  if(!candidate.hypothesis||!candidate.source_refs?.length||!candidate.reviewer_profile)fail('proposal_provenance_required');
  if(!candidate.diff||Object.keys(candidate.diff).some(k=>!allowed.has(k)))fail('promotion_scope_denied');
  if(e.candidates.length>=this.policy.candidateLimit)fail('candidate_budget_exhausted');
  const c={id:id('candidate'),...candidate,digest:hash(candidate),state:'proposed'};e.candidates.push(c);this.j.put('experiment',e);return c;
 });}
 require(key){const e=this.j.get('experiment',key);if(!e)fail('experiment_missing');return e;}
 evaluate(experimentId,candidateId,{currentRevision,currentWatermark}){
  const e=this.require(experimentId),c=e.candidates.find(c=>c.id===candidateId);if(!c||c.state!=='proposed')fail('candidate_not_proposed');
  if(e.base_revision!==currentRevision||e.watermark!==currentWatermark)fail('stale_candidate',undefined,409);
  if(!this.evaluator||!this.evaluatorDigest)fail('independent_evaluator_unavailable',undefined,503);
  // Frozen copy: a candidate has no reference to the controller's policy or oracle.
  const verdict=this.evaluator(structuredClone(c.diff));
  return this.j.transaction(()=>{const ok=verdict.invariants===true&&verdict.quality_delta>=-0.01&&verdict.objective_gain>=0.1&&verdict.paired_interval_low>0&&verdict.holdout_digest&&verdict.dataset_digest;
   c.evaluation={...verdict,evaluator_digest:this.evaluatorDigest};c.state=ok?'shadow':'rejected';e.state=c.state;e.selected_candidate=c.id;this.j.put('experiment',e);return c;
  });
 }
 startCanary(experimentId,{shadowPassed,expectedRevision}){return this.j.transaction(()=>{
  const e=this.require(experimentId);if(e.state!=='shadow'||!shadowPassed)fail('shadow_gate');const config=this.j.get('configuration',e.target);if((config?.revision??0)!==expectedRevision||expectedRevision!==e.base_revision)fail('stale_candidate',undefined,409);
  e.state='canary';e.canary={started_at:this.clock(),completed:0,failed:0,traffic_fraction:0.1};this.j.put('experiment',e);return e;
 });}
 observeCanary(experimentId,{ok,currentRevision,currentWatermark}){return this.j.transaction(()=>{
  const e=this.require(experimentId);if(e.state!=='canary')fail('not_canary');e.canary.completed++;if(!ok)e.canary.failed++;
  if(!ok||currentRevision!==e.base_revision||currentWatermark!==e.watermark){e.state='rolled-back';e.rollback={at:this.clock(),reason:!ok?'invariant_or_regression':'dependencies_changed',restored_revision:e.base_revision};}
  else if(e.canary.completed>=this.policy.canaryMinTasks&&this.clock()-e.canary.started_at>=this.policy.canaryMinMs){
   const current=this.j.get('configuration',e.target);if((current?.revision??0)!==e.base_revision)fail('promotion_conflict',undefined,409);
   const candidate=e.candidates.find(c=>c.id===e.selected_candidate);this.j.put('configuration',{id:e.target,revision:e.base_revision+1,settings:{...(current?.settings??{}),...candidate.diff},previous:current??{id:e.target,revision:0,settings:{}},experiment_id:e.id});e.state='promoted';
  }this.j.put('experiment',e);return e;
 });}
 rollback(target,reason){return this.j.transaction(()=>{const c=this.j.get('configuration',target);if(!c?.previous)fail('no_rollback_generation');const e=this.require(c.experiment_id);this.j.put('configuration',c.previous);e.state='rolled-back';e.rollback={at:this.clock(),reason,restored_revision:c.previous.revision};this.j.put('experiment',e);return e;});}
}
