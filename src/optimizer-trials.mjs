import {performance} from 'node:perf_hooks';
import {exact,identifier,hash,fail} from './contract.mjs';
import {assertSecretFree} from './secret-boundary.mjs';
import {REVIEW_POLICY,proposalDiff} from './optimizer-workflow.mjs';
import {parseReview} from './optimizer-reviewer.mjs';
import {applyProposalProcedure,validateProposalProcedure} from './optimizer-procedure.mjs';
import {FrozenOptimizerEvaluator,EVALUATOR_DIGEST,ORACLE_CONTRACT_DIGEST,pairedFamilyInterval} from './optimizer-evaluator.mjs';
import {LINKED_OBJECTIVE} from './optimizer-linked.mjs';

const lanes=['baseline','candidate'],stages=['offline','shadow','acceptance'],copy=structuredClone;
const bounded=(value,bytes,code)=>{assertSecretFree(value);if(Buffer.byteLength(JSON.stringify(value))>bytes)fail(code);};

// A host-owned, resumable comparison. It shares the admitted outer job's
// journal/reservation. No timers, scheduling, nested workflow, new service,
// promotion or API-supplied oracle. Each advance performs at most one review
// or one independent task pair, then commits before yielding to its owner.
export class LinkedOptimizerTrials {
 constructor({journal,evaluator,review,reviewer,authorize,clock=Date.now,elapsedClock=()=>performance.now()}){
  if(!(evaluator instanceof FrozenOptimizerEvaluator)||evaluator.j!==journal||typeof review!=='function'||typeof authorize!=='function'||reviewer?.qualified!==true)fail('optimizer_trials_binding');
  identifier(reviewer.id);if(typeof reviewer.digest!=='string'||!/^[a-f0-9]{64}$/.test(reviewer.digest))fail('optimizer_trials_binding');
  this.j=journal;this.evaluator=evaluator;this.review=review;this.reviewer=copy(reviewer);this.authorize=authorize;this.clock=clock;this.elapsedClock=elapsedClock;this.busy=null;this.closed=false;
  this.bindingDigest=hash({corpus:evaluator.corpusDigest,boundary:evaluator.boundary,evaluator:EVALUATOR_DIGEST,oracle:ORACLE_CONTRACT_DIGEST,reviewer,policy:REVIEW_POLICY});
 }
 require(id){identifier(id);const t=this.j.get('linked-trial',id);if(!t)fail('optimizer_trial_missing');if(t.binding_digest!==this.bindingDigest)fail('optimizer_trial_binding_changed');return t;}
 procedure(t,lane){const settings=t[lane];return {mode:'matched-trial',trial_id:t.id,lane,authorization_digest:t.digest,configuration_digest:hash(settings),settings:copy(settings)};}
 charge(t,bytes=65536){this.j.capacity({reservationId:t.reservation_id,bytes,events:0});}
 save(t){bounded(t,131072,'optimizer_trial_record_bound');this.charge(t,Buffer.byteLength(JSON.stringify(t))*3+8192);this.j.put('linked-trial',t);}
 admit(input){
  exact(input,['id','job_id','case_id','family_id','packet','baseline','candidate','reservation_id']);
  for(const k of ['id','job_id','case_id','family_id','reservation_id'])identifier(input[k]);bounded(input,32768,'optimizer_trial_input_bound');
  if(input.packet.target!=='context-selection'||input.packet.parent_trajectory||input.packet.max_candidates!==REVIEW_POLICY.candidates||hash(input.baseline)===hash(input.candidate))fail('optimizer_trial_input_invalid');
  if(hash(input.packet.settings)!==hash(proposalDiff(input.packet.settings,'context-selection'))||Object.keys(input.packet.settings).length!==2)fail('optimizer_trial_input_invalid');
  for(const lane of lanes)validateProposalProcedure({mode:'matched-trial',trial_id:input.id,lane,authorization_digest:this.bindingDigest,configuration_digest:hash(input[lane]),settings:input[lane]});
  const digest=hash({input,binding:this.bindingDigest}),prior=this.j.get('linked-trial',input.id);
  if(prior){if(prior.digest!==digest)fail('optimizer_trial_conflict');return copy(prior);}
  const owner=this.j.get('review-job',input.job_id),lease=this.j.db.prepare('SELECT * FROM reservations WHERE id=?').get(input.reservation_id);
  if(!owner||owner.target!=='optimizer-selection'||owner.reservation_id!==input.reservation_id||!lease||lease.state!=='active')fail('optimizer_trial_not_admitted');
  const t={...copy(input),packet:{...copy(input.packet),job_id:input.id},digest,binding_digest:this.bindingDigest,state:'active',order:parseInt(hash(input.case_id).slice(0,2),16)%2?['candidate','baseline']:['baseline','candidate'],lane_cursor:0,progress:0,created_at:this.clock(),lanes:{baseline:{state:'review',attempted_proposals:0,accepted_proposals:0,total_optimizer_ms:0,acceptance_receipt_ids:[]},candidate:{state:'review',attempted_proposals:0,accepted_proposals:0,total_optimizer_ms:0,acceptance_receipt_ids:[]}}};
  this.j.transaction(()=>this.save(t));return copy(t);
 }
 next(id){
  const t=this.require(id);if(t.state!=='active')return {state:t.state,reason:t.reason??null};
  if(t.inflight)return {state:'held',reason:'optimizer_trial_outcome_unknown',unit_id:t.inflight.id};
  if(t.lane_cursor===2)return {state:'ready',kind:'finalize',key:hash({trial:t.id,progress:t.progress}),minimum_ms:1000,maximum_ms:1000};
  const lane=t.order[t.lane_cursor],s=t.lanes[lane],kind=s.state==='review'?'review':s.stage_cursor===stages.length?'acceptance':'evaluation';
  const timeout=kind==='review'?(this.reviewer.tier==='stronger'?REVIEW_POLICY.strongerMs:REVIEW_POLICY.proposalMs):kind==='evaluation'?REVIEW_POLICY.unitMs:1000;
  const stage=stages[s.stage_cursor],caseId=kind==='evaluation'?this.evaluator.ids[stage][s.case_cursor]:null;
  return {state:'ready',kind,lane,stage:stage??null,case_id:caseId,key:hash({trial:t.id,progress:t.progress}),minimum_ms:timeout,maximum_ms:timeout};
 }
 evaluationInput(t,next){const s=t.lanes[next.lane],p=s.candidates[s.candidate_cursor];return {case_id:next.case_id,stage:next.stage,target:'context-selection',baseline:copy(t.packet.settings),candidate:{...copy(t.packet.settings),...copy(p.diff)}};}
 async fresh(t,signal,unitId){if(signal.aborted)fail('optimizer_trial_cancelled');await this.evaluator.fresh(signal);if(!await this.authorize({trial:t.id,job_id:t.job_id,unit_id:unitId,signal}))fail('optimizer_trial_authority_changed');if(signal.aborted)fail('optimizer_trial_cancelled');}
 // The outer supervisor supplies a unique admitted unit and a bounded lease.
 // An unfinished call is never replayed just because a new runner was created.
 async advance(id,{unit_id,lease_ms,signal}){
  identifier(unit_id);if(this.closed)fail('optimizer_trials_closed');if(this.busy)fail('optimizer_trials_busy');
  const t=this.require(id),next=this.next(id);
  if(next.state!=='ready')return next;
  if(!Number.isSafeInteger(lease_ms)||lease_ms<next.minimum_ms)return {state:'parked',reason:'insufficient_trial_unit_lease',next};
  if(lease_ms>next.maximum_ms)fail('optimizer_trial_lease_bound');
  const prior=this.j.get('linked-trial-unit',unit_id);if(prior)fail('optimizer_trial_unit_reused');
  const controller=new AbortController(),combined=AbortSignal.any([signal,controller.signal]),started=this.elapsedClock();let pending=null,settled=true,nativeReturned=false,timer;
  this.busy={trial:id,unit_id,controller};
  try{
   await this.fresh(t,combined,unit_id);
   this.j.transaction(()=>{t.inflight={id:unit_id,key:next.key,kind:next.kind,lane:next.lane??null,at:this.clock()};this.save(t);this.charge(t,8192);this.j.put('linked-trial-unit',{id:unit_id,trial_id:id,key:next.key,state:'intent',kind:next.kind,elapsed_ms:null,usage:null});});
   timer=setTimeout(()=>controller.abort('trial_lease_expired'),lease_ms);
   let value;
   if(next.kind==='review'||next.kind==='evaluation'){
    settled=false;pending=Promise.resolve().then(()=>next.kind==='review'?this.review(copy(t.packet),{unit_id,signal:combined,reviewer:copy(this.reviewer),procedure:this.procedure(t,next.lane),timeout_ms:lease_ms,authorize:()=>this.fresh(t,combined,unit_id).then(()=>true)}):this.evaluator.evaluate(this.evaluationInput(t,next),{unit_id,signal:combined,reservation_id:t.reservation_id}));
    pending.then(()=>{settled=true;},()=>{settled=true;});
    let stop;const aborted=new Promise((_,reject)=>{stop=()=>reject(Object.assign(Error('optimizer_trial_cancelled'),{code:'optimizer_trial_cancelled'}));combined.addEventListener('abort',stop,{once:true});if(combined.aborted)stop();});
    try{value=await Promise.race([pending,aborted]);nativeReturned=true;}finally{combined.removeEventListener('abort',stop);}
   }
   await this.fresh(t,combined,unit_id);
   const elapsed=this.elapsedClock()-started;if(!Number.isFinite(elapsed)||elapsed<=0)fail('optimizer_trial_timing_invalid');
   const s=next.lane?t.lanes[next.lane]:null;
   let acceptance=null,usage=null;
   if(next.kind==='review'){
    bounded(value,24576,'optimizer_trial_review_bound');exact(value,['candidates','usage','call_receipt']);usage=value.usage??null;
    if(!Array.isArray(value.candidates)||value.candidates.length>REVIEW_POLICY.candidates)fail('optimizer_candidate_bound');
    const applied=applyProposalProcedure(t.packet,this.procedure(t,next.lane));
    if(value.call_receipt?.profile_digest!==this.reviewer.digest||value.call_receipt.procedure_application_digest!==hash(applied.application)||!usage)fail('optimizer_trial_review_unverified');
    if(['input','output'].some(k=>!Number.isSafeInteger(usage[k])||usage[k]<0)||usage.input+(usage.cacheRead??0)+(usage.cacheWrite??0)<=0)fail('optimizer_trial_review_usage_unknown');
    s.review_unit_id=unit_id;s.review_receipt=copy(value.call_receipt);s.review_usage=copy(usage);s.attempted_proposals=Math.max(1,value.candidates?.length??0);
    try{s.candidates=parseReview(JSON.stringify({candidates:value.candidates}),applied.packet);}catch(error){s.candidates=[];s.review_failure=error.code??'invalid_review';}
    s.attempted_proposals=Math.min(REVIEW_POLICY.candidates,s.attempted_proposals);s.candidate_cursor=0;s.stage_cursor=0;s.case_cursor=0;s.receipts=[];s.verdict_ids=[];s.state=s.candidates.length?'evaluating':'complete';
    if(s.state==='complete')t.lane_cursor++;
   }else if(next.kind==='evaluation'){
    const checked=this.evaluator.verifiedReceipt(unit_id,this.evaluationInput(t,next));if(hash(value)!==hash(checked.result))fail('optimizer_trial_evaluation_unverified');usage=value.usage;
    s.receipts.push({id:unit_id,digest:checked.digest,stage:next.stage,case_id:next.case_id});s.case_cursor++;
    if(s.case_cursor===this.evaluator.ids[next.stage].length){s.stage_cursor++;s.case_cursor=0;}
   }else if(next.kind==='acceptance'){
    acceptance=this.acceptance(t,next.lane);s.verdict_ids.push(acceptance.id);if(acceptance.accepted){s.accepted_proposals++;s.acceptance_receipt_ids.push(acceptance.id);}
    s.candidate_cursor++;s.receipts=[];s.stage_cursor=0;s.case_cursor=0;
    if(s.candidate_cursor===s.candidates.length){s.state='complete';t.lane_cursor++;}
   }else if(next.kind==='finalize'){
    t.result=this.result(t);t.state='complete';t.finished_at=this.clock();
   }
   if(s)s.total_optimizer_ms+=elapsed;
   else for(const lane of lanes)t.lanes[lane].total_optimizer_ms+=elapsed/2;
   // Final aggregation is charged symmetrically; no queue/paused wait is
   // disguised as inference cost and no failed/abstaining attempt is free.
   if(next.kind==='finalize')for(const lane of lanes)t.result.measurement[lane].total_optimizer_ms=t.lanes[lane].total_optimizer_ms;
   t.progress++;delete t.inflight;
   this.j.transaction(()=>{if(acceptance){bounded(acceptance,131072,'optimizer_trial_verdict_bound');this.charge(t,Buffer.byteLength(JSON.stringify(acceptance))*3+8192);this.j.put('linked-trial-acceptance',acceptance);}this.charge(t,65536);this.j.put('linked-trial-unit',{id:unit_id,trial_id:id,key:next.key,state:'complete',kind:next.kind,lane:next.lane??null,elapsed_ms:elapsed,usage:copy(usage),...(next.kind==='review'?{review_result:copy(value)}:{})});this.save(t);});
   return {state:t.state,progress:t.progress,next:this.next(id),result:t.result??null};
  }catch(error){
   // No automatic retry of a call, even if transport has settled with an error.
   // Keep the intent and measured overhead; unknown usage stays unknown.
   if(this.require(id).inflight?.id===unit_id){this.j.transaction(()=>{const retained=this.require(id);retained.state='held';retained.reason=error.code??'optimizer_trial_unit_failed';retained.held_elapsed_ms=this.elapsedClock()-started;
    // The existing shared control reserve can record one terminal hold even
    // when this job's reservation is exhausted. It never funds another call.
    this.j.capacity({bytes:Buffer.byteLength(JSON.stringify(retained))*3+16384,events:0,control:true});this.j.put('linked-trial',retained);this.j.put('linked-trial-unit',{id:unit_id,trial_id:id,key:next.key,state:'held',kind:next.kind,elapsed_ms:retained.held_elapsed_ms,usage:null,reason:retained.reason,outcome:!settled||(['review','evaluation'].includes(next.kind)&&!nativeReturned)?'unknown':'unqualified'});});return {state:'held',reason:error.code??'optimizer_trial_unit_failed'};}
   throw error;
  }finally{clearTimeout(timer);if(settled)this.busy=null;else pending.finally(()=>{this.busy=null;}).catch(()=>{});}
 }
 async close(){this.closed=true;this.busy?.controller.abort('optimizer_trials_closed');}
 acceptance(t,lane,record=null){
  const s=t.lanes[lane],index=record?.candidate_index??s.candidate_cursor,refs=record?.receipts??s.receipts,proposal=s.candidates[index],settings={...t.packet.settings,...proposal.diff},results=[],seenCalls=new Set();
  const expected=stages.flatMap(stage=>this.evaluator.ids[stage].map(case_id=>({stage,case_id})));
  if(refs.length!==expected.length)fail('optimizer_trial_acceptance_incomplete');
  for(let i=0;i<expected.length;i++){
   const e=expected[i],ref=refs[i];if(ref.stage!==e.stage||ref.case_id!==e.case_id)fail('optimizer_trial_acceptance_incomplete');
   const checked=this.evaluator.verifiedReceipt(ref.id,{...e,target:'context-selection',baseline:t.packet.settings,candidate:settings});
   if(checked.digest!==ref.digest)fail('optimizer_trial_receipt_changed');
   for(const r of [...checked.result.usage.baseline,...checked.result.usage.candidate]){if(seenCalls.has(r.id))fail('optimizer_trial_call_reused');seenCalls.add(r.id);}
   results.push({...checked.result,stage:e.stage,family_id:checked.family_id});
  }
  const gates=Object.fromEntries(stages.map(stage=>{const rows=results.filter(r=>r.stage===stage),stats=pairedFamilyInterval(rows.map(r=>({family_id:r.family_id,baseline:r.cost_baseline,candidate:r.cost_candidate}))),quality=rows.reduce((n,r)=>n+r.quality_candidate-r.quality_baseline,0)/rows.length;
   return [stage,{tasks:rows.length,quality_delta:quality,invariants:rows.every(r=>r.invariants),statistics:stats,passed:rows.every(r=>r.invariants)&&rows.some(r=>r.quality_baseline>0&&r.quality_candidate>0)&&quality>=-0.01&&stats.qualified&&stats.median_relative_gain>=0.1&&stats.low>0}];}));
  return {id:hash({trial:t.id,lane,proposal:hash(proposal)}),trial_id:t.id,lane,candidate_index:index,proposal_digest:hash(proposal),settings_digest:hash(settings),evaluator_digest:EVALUATOR_DIGEST,oracle_contract_digest:ORACLE_CONTRACT_DIGEST,corpus_digest:this.evaluator.corpusDigest,binding_digest:t.binding_digest,receipts:copy(refs),gates,accepted:Object.values(gates).every(g=>g.passed),task_quality:results.reduce((n,r)=>n+r.quality_candidate,0)/results.length,invariants:results.every(r=>r.invariants),status:'independent frozen offline/shadow/acceptance verdict; not a live promotion'};
 }
 result(t){
  const metric={objective:LINKED_OBJECTIVE,oracle_contract_digest:ORACLE_CONTRACT_DIGEST},qualities={},allCalls=new Set(),invariants=[];
  for(const lane of lanes){
   const s=t.lanes[lane],verdicts=s.verdict_ids.map(id=>{const saved=this.j.get('linked-trial-acceptance',id);if(!saved||saved.trial_id!==t.id||saved.lane!==lane||hash(saved)!==hash(this.acceptance(t,lane,saved)))fail('optimizer_trial_verdict_unverified');
    for(const ref of saved.receipts){const pair=this.j.get('independent-evaluation',ref.id);for(const side of lanes)for(const call of pair.observations[side].call_receipts){if(allCalls.has(call.id))fail('optimizer_trial_call_reused');allCalls.add(call.id);}}return saved;});
   const accepted=verdicts.filter(v=>v.accepted).map(v=>v.id);if(hash(accepted)!==hash(s.acceptance_receipt_ids)||accepted.length!==s.accepted_proposals)fail('optimizer_trial_verdict_unverified');
   qualities[lane]=verdicts.length?verdicts.reduce((n,v)=>n+v.task_quality,0)/verdicts.length:null;invariants.push(...verdicts.map(v=>v.invariants));
   metric[lane]={attempted_proposals:s.attempted_proposals,accepted_proposals:s.accepted_proposals,total_optimizer_ms:s.total_optimizer_ms,acceptance_receipt_ids:accepted};
  }
  return {case_id:t.case_id,family_id:t.family_id,measurement:metric,quality_baseline:qualities.baseline,quality_candidate:qualities.candidate,invariants:invariants.length?invariants.every(Boolean):null,release_acceptance:false,quality_evidence:'independent trial verdicts; full outer F06 canary/promotion still required',accounting:'active review/evaluation/verification time, including abstentions and rejected proposals; outer stronger-review and shared cache/first-use amortization must also be reported'};
 }
}

// Compose this into an independently bound linked host. planFor is private
// host configuration: it supplies frozen ordinary evidence for the opportunity,
// not oracle answers or scores. Public optimizer-step still supplies only job_id.
export function trialEvaluationAdapter({trials,planFor}){
 if(!(trials instanceof LinkedOptimizerTrials)||typeof planFor!=='function')fail('optimizer_trials_binding');
 const plan=(input,{job_id})=>{
  if(input.target!=='optimizer-selection'||!stages.includes(input.stage))fail('optimizer_trial_target_denied');
  const job=trials.j.get('review-job',job_id);if(!job||job.target!=='optimizer-selection')fail('optimizer_trial_not_admitted');
  const source=planFor(input.case_id,input.stage);exact(source,['family_id','packet']);
  return {id:hash({job:job_id,input,binding:trials.bindingDigest}),job_id,case_id:input.case_id,family_id:source.family_id,packet:copy(source.packet),baseline:copy(input.baseline),candidate:copy(input.candidate),reservation_id:job.reservation_id};
 };
 const next=(input,options)=>{
  const p=plan(input,options),saved=trials.j.get('linked-trial',p.id);
  if(!saved)return {key:hash({trial:p.id,progress:0}),kind:'review',review_kind:trials.reviewer.tier==='stronger'?'stronger':'cheap'};
  const n=trials.next(p.id);if(n.state==='held')fail('optimizer_trial_outcome_unknown');
  if(n.state==='complete')return {key:hash({trial:p.id,completed:true}),kind:'finalize'};
  return {key:n.key,kind:n.kind,...(n.kind==='review'?{review_kind:trials.reviewer.tier==='stronger'?'stronger':'cheap'}:{})};
 };
 return {
  evaluationUnit:next,
  async evaluate(input,options){
   const p=plan(input,options),before=next(input,options),t=trials.admit(p);
   let outcome;
   if(t.state==='complete'){await trials.fresh(t,options.signal,options.unit_id);outcome={state:'complete',result:trials.result(t)};}
   else outcome=await trials.advance(p.id,{unit_id:options.unit_id,lease_ms:options.timeout_ms,signal:options.signal});
   if(outcome.state==='held')fail(trials.j.get('linked-trial-unit',options.unit_id)?.outcome==='unknown'?'optimizer_native_settlement_unknown':'optimizer_trial_held',outcome.reason,409);
   if(outcome.state==='parked')fail('optimizer_trial_unit_lease_insufficient');
   if(outcome.state!=='complete')return {pending:true,receipt_id:options.unit_id,progress:{key:before.key,next_key:next(input,options).key},usage:trials.j.get('linked-trial-unit',options.unit_id)?.usage??{model_calls:0,kind:before.kind}};
   const r=outcome.result,m=r.measurement;
   if(r.quality_baseline===null||r.quality_candidate===null||r.invariants===null)fail('optimizer_trial_quality_unmeasured');
   return {case_id:input.case_id,receipt_id:options.unit_id,evaluator_digest:EVALUATOR_DIGEST,invariants:r.invariants,quality_baseline:r.quality_baseline,quality_candidate:r.quality_candidate,cost_baseline:m.baseline.total_optimizer_ms,cost_candidate:m.candidate.total_optimizer_ms,usage:{linked:m,trial_id:p.id,trial_binding_digest:t.binding_digest}};
  }
 };
}
