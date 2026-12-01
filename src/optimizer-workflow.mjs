import {exact,identifier,text,hash,id,fail} from './contract.mjs';
import {pairedFamilyInterval} from './optimizer-evaluator.mjs';
import {assertSecretFree} from './secret-boundary.mjs';
import {OptimizerBudget} from './optimizer-budget.mjs';
import {validateLinkedBinding,assertLinkedObservation,pairedLinkedInterval} from './optimizer-linked.mjs';
import {applyProposalProcedure,validateProposalProcedure} from './optimizer-procedure.mjs';

// These are host acceptance rules, never fields supplied by a reviewer or API.
export const REVIEW_POLICY=Object.freeze({version:2,reservationAccounting:'peak-root-growth-and-pending-source/v1',candidates:2,proposalMs:20000,
 strongerMs:300000,unitMs:30000,offlineMin:200,canaryMin:50,canaryMs:3600000,
 canaryExpiryMs:86400000,trafficPercent:10,reservationBytes:128*1024*1024,reservationEvents:1024});
const active=new Set(['queued','reviewing','offline','shadow','acceptance','canary']);
const terminal=new Set(['rejected','promoted','cancelled','rolled-back','held']);
const boundedNumber=(v,min,max)=>Number.isFinite(v)&&v>=min&&v<=max;
const digest=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const copy=v=>structuredClone(v);
export function proposalDiff(value,target,baseline=null){
 exact(value,target==='context-selection'?['selection_limit','retrieval_limit']:['procedure_text','selection_limit']);
 if(!Object.keys(value).length)fail('empty_proposal');
 for(const [key,v] of Object.entries(value)){
  if(key==='procedure_text')text(v,key,8000);
  else if(!Number.isSafeInteger(v)||v<1||v>50)fail('proposal_setting_bound');
 }
 if(baseline&&Object.entries(value).every(([key,v])=>baseline[key]===v))fail('optimizer_noop_proposal');
 assertSecretFree(value);return copy(value);
}
function validateManifest(host){
 const m=host.manifest;
 if(Buffer.byteLength(JSON.stringify(m))>262144)fail('optimizer_manifest_bound');
 exact(m,['version','integration','evaluator_digest','policy_digest','grants_digest','budget_digest','proposal_ids','offline_ids','shadow_ids','holdout_ids','dataset_digest','case_families','canary_ids','task_fingerprints','oracle_contract_digest','linked']);
 if(m.version!==1||!['live-owner','disposable-fixture'].includes(m.integration))fail('optimizer_manifest_invalid');
 for(const key of ['evaluator_digest','policy_digest','grants_digest','budget_digest','dataset_digest'])if(!digest(m[key]))fail('optimizer_manifest_invalid');
 if(m.policy_digest!==hash(REVIEW_POLICY))fail('optimizer_policy_mismatch');
 const seen=new Set();for(const key of ['proposal_ids','offline_ids','shadow_ids','holdout_ids']){
  if(!Array.isArray(m[key])||!m[key].length||m[key].length>2000)fail('optimizer_dataset_bound');
  for(const item of m[key]){identifier(item);if(seen.has(item))fail('optimizer_dataset_overlap');seen.add(item);}
 }
 if(m.offline_ids.length<REVIEW_POLICY.offlineMin)fail('optimizer_offline_cohort_too_small');
 if(m.offline_ids.length+m.shadow_ids.length+m.holdout_ids.length>350)fail('optimizer_cohort_reservation_bound');
 if(m.integration==='live-owner'){
  if(!Array.isArray(m.canary_ids)||m.canary_ids.length<50||m.canary_ids.length>2000||!m.case_families||typeof m.case_families!=='object'||Array.isArray(m.case_families))fail('optimizer_live_families_required');
  const families=new Map();for(const key of ['proposal_ids','offline_ids','shadow_ids','holdout_ids','canary_ids']){const cohort=new Set();for(const caseId of m[key]){identifier(caseId);if(key==='canary_ids'){if(seen.has(caseId))fail('optimizer_dataset_overlap');seen.add(caseId);}const family=m.case_families[caseId];identifier(family);if(families.has(family)&&families.get(family)!==key)fail('optimizer_family_overlap');families.set(family,key);cohort.add(family);}if(key!=='proposal_ids'&&cohort.size<5)fail('optimizer_independent_families_required');}
  if(Object.keys(m.case_families).length!==seen.size)fail('optimizer_family_manifest_mismatch');
 }
 if(!digest(host.revision))fail('optimizer_host_revision_required');
 for(const method of ['current','review','evaluate','canaryReceipt'])if(typeof host[method]!=='function')fail('optimizer_host_incomplete');
 return Object.freeze(copy(m));
}
// The host supplies immutable cohorts and observations. HTTP/CLI callers may
// request work, inspect it, stop it or roll it back; they cannot submit grades.
export class OptimizerWorkflow {
 constructor(runtime,{host=null,clock=Date.now}={}){
  this.rt=runtime;this.j=runtime.j;this.clock=clock;this.host=host;this.busy=null;this.closed=false;this.controller=null;
  this.manifest=host?validateManifest(host):null;this.linkedHost=host?.linkedHost??null;
  if(this.linkedHost&&(this.linkedHost===host||this.linkedHost.linkedHost))fail('optimizer_host_recursion_denied');
  this.linkedManifest=this.linkedHost?validateManifest(this.linkedHost):null;this.budget=new OptimizerBudget(this.j);
  this.j.transaction(()=>{for(const unit of this.j.all('review-unit-account'))if(unit.state==='intent'){this.j.capacity({bytes:8192,events:0,control:true});this.j.put('review-unit-account',{...unit,state:'unknown',reason:'supervisor_interrupted'});}for(const job of this.j.all('review-job'))if(job.inflight){
   job.state='held';job.reason='interrupted_unit_outcome_unknown';job.interrupted_unit=job.inflight;delete job.inflight;
   this.save(job,'optimizer_recovery_hold',{unit:job.interrupted_unit,automatic_replay:false});
  }});
 }
 binding(target){
  if(target==='context-selection')return {host:this.host,manifest:this.manifest};
  if(target==='optimizer-selection')return {host:this.linkedHost,manifest:this.linkedManifest};
  fail('optimizer_target_denied');
 }
 async refresh(target){
  await this.binding(target).host?.refresh?.();
  if(target==='context-selection'&&this.j.all('review-configuration').some(c=>c.id.startsWith('optimizer-selection:')&&c.job_id))await this.linkedHost?.refresh?.();
 }
 parentManifest(job){
  const record=this.j.get('review-manifest',job.manifest_digest);
  if(!record||hash(record.manifest)!==job.manifest_digest)fail('optimizer_parent_manifest_unavailable');
  return record.manifest;
 }
 linkedBinding(job,manifest,current){
  const parent=this.require(job.parent_job_id);
  const config=this.j.get('review-configuration','context-selection:'+parent.mount_id);
  const selected=parent.candidates.find(c=>c.id===parent.selected_candidate);
  if(parent.state!=='promoted'||parent.target!=='context-selection'||parent.mount_id!==job.mount_id||config?.job_id!==parent.id||config.manifest_digest!==parent.manifest_digest||config.revision!==parent.base_revision+1||!selected||hash(config.settings)!==hash({...parent.base_settings,...selected.diff})||this.host?.revision!==parent.host_revision||hash(this.manifest)!==parent.manifest_digest||hash(this.host.manifest)!==parent.manifest_digest||parent.watermark!==current.watermark||parent.source_policy_digest!==current.policy_digest)fail('optimizer_parent_unqualified');
  return validateLinkedBinding({parent,parentManifest:this.parentManifest(parent),manifest,reviewer:current.reviewer,trajectoryDigest:hash(this.trajectory(parent))});
 }
 proposalProcedure(mountId,{reconcile=false}={}){
  const config=this.j.get('review-configuration','optimizer-selection:'+mountId);
  if(!config?.job_id)return null;
  const job=this.require(config.job_id),{host,manifest}=this.binding('optimizer-selection');
  try{
   const candidate=job.candidates.find(c=>c.id===job.selected_candidate);
   if(job.state!=='promoted'||job.target!=='optimizer-selection'||job.mount_id!==mountId||!host||host.revision!==job.host_revision||hash(manifest)!==job.manifest_digest||hash(host.manifest)!==job.manifest_digest||config.manifest_digest!==job.manifest_digest||config.revision!==job.base_revision+1||!candidate||hash(config.settings)!==hash({...job.base_settings,...candidate.diff}))fail('optimizer_procedure_stale');
   const current=host.current('optimizer-selection',mountId,{review_kind:job.review_kind});
   if(current.revision!==config.revision||hash(current.settings)!==hash(config.settings)||current.watermark!==job.watermark||current.policy_digest!==job.source_policy_digest||this.linkedBinding(job,manifest,current)!==job.linked_binding_digest)fail('optimizer_procedure_stale');
   const procedure={job_id:job.id,candidate_id:candidate.id,revision:config.revision,manifest_digest:job.manifest_digest,configuration_digest:hash(config.settings),settings:copy(config.settings)};
   validateProposalProcedure(procedure);return procedure;
  }catch(error){
   // Called outside an admission/settlement transaction. Historical records
   // stay intact; restore the actual previous configuration before new work.
   if(!reconcile||job.state!=='promoted')throw error;
   this.rollback({request_id:'auto-procedure-rollback:'+job.id,job_id:job.id,reason:'Promoted optimizer procedure dependency changed: '+(error.code??'unavailable')});return null;
  }
 }
 status(){return {schema:'hapa.optimizer-workflow/v1',configured:Boolean(this.host),integration:this.manifest?.integration??null,
  targets:{'context-selection':{configured:Boolean(this.host),manifest_digest:this.manifest?hash(this.manifest):null},'optimizer-selection':{configured:Boolean(this.linkedHost),manifest_digest:this.linkedManifest?hash(this.linkedManifest):null,admission:this.linkedHost?.admission??null}},
  policy:REVIEW_POLICY,manifest_digest:this.manifest?hash(this.manifest):null,reviewer:this.host?.reviewer??null,admission:this.host?.admission??null,
  automatic_reviews:this.controller?.enabled?'host-enabled bounded scheduling':'disabled pending qualified host and explicit schedule',controller:this.controller?.status()??null,native_test_traffic:typeof this.host?.traffic==='function',runtime_selection:this.host&&this.manifest.integration==='live-owner'?'host-bound':'disabled',
  promoted_configurations:this.j.all('review-job').filter(j=>j.state==='promoted').length,measured_release_improvements:null,
  jobs:this.j.all('review-job').map(j=>this.publicJob(j)),busy:this.busy?.jobId??null};}
 publicJob(j){const {host,manifest}=this.binding(j.target);return {...j,...(j.state==='canary'&&typeof host?.traffic==='function'?{native_traffic:{intended_tasks:manifest.canary_ids.length,next_traffic_at:j.canary.started_at+Math.ceil((j.canary.cursor??0)*REVIEW_POLICY.canaryMs/(manifest.canary_ids.length-1)),denominator:'all attempted frozen traffic tasks; paired controls are extra model calls'}}:{}),storage_budget:this.j.get('optimizer-budget',j.id),source_evidence:undefined,inflight:j.inflight?{id:j.inflight.id,stage:j.inflight.stage,started_at:j.inflight.started_at}:undefined};}
 require(jobId){identifier(jobId);const job=this.j.get('review-job',jobId);if(!job)fail('optimizer_job_missing',undefined,404);return job;}
 save(job,type,payload={}){
  this.j.capacity({reservationId:job.reservation_id,bytes:131072,events:1,control:true});
  if(Buffer.byteLength(JSON.stringify(job))>49152)fail('optimizer_job_bound');
  this.j.put('review-job',job);this.rt.event(type,{job_id:job.id,target:job.target,state:job.state,origin:'optimizer',automatic_trigger_eligible:false,...payload},
   {mount:this.rt.mount(job.mount_id),authority:'host-owned independent optimizer policy'});
 }
 closeState(job,state,reason,type='optimizer_settled'){
  job.state=state;job.reason=reason;job.finished_at=this.clock();delete job.inflight;this.save(job,type,{reason});
  this.j.release(job.reservation_id);return this.publicJob(job);
 }
 current(job){
  const {host,manifest}=this.binding(job.target);
  if(!host||hash(manifest)!==job.manifest_digest||hash(host.manifest)!==job.manifest_digest||host.revision!==job.host_revision)fail('optimizer_host_changed',undefined,409);
  const c=host.current(job.target,job.mount_id,{review_kind:job.review_kind??'cheap'});
  if(c.revision!==job.base_revision||c.watermark!==job.watermark||c.policy_digest!==job.source_policy_digest)fail('optimizer_dependencies_changed',undefined,409);
  if(job.parent_job_id&&this.linkedBinding(job,manifest,c)!==job.linked_binding_digest)fail('optimizer_linked_parent_changed');
  if(job.target==='context-selection'&&hash(job.proposal_procedure??null)!==hash(this.proposalProcedure(job.mount_id)))fail('optimizer_procedure_changed');
  return c;
 }
 admit(input){
  exact(input,['request_id','mount_id','target','parent_job_id','review_kind']);if(input.review_kind&&!['cheap','stronger'].includes(input.review_kind))fail('optimizer_review_kind_invalid');identifier(input.request_id);identifier(input.mount_id);
  if(!['context-selection','optimizer-selection'].includes(input.target))fail('optimizer_target_denied');
  const {host,manifest}=this.binding(input.target);
  if(!host)fail('qualified_optimizer_host_unavailable',undefined,503);
  if(input.target==='context-selection')this.proposalProcedure(input.mount_id,{reconcile:true});
  return this.j.transaction(()=>this.j.once(input.request_id,hash({operation:'optimizer-start',...input}),()=>{
   if(this.closed)fail('optimizer_closed');if(this.j.all('review-job').some(j=>active.has(j.state)||j.interrupted_unit))fail('optimizer_capacity',undefined,409);
   const mount=this.rt.mount(input.mount_id);if((manifest.integration==='disposable-fixture')!==mount.fixture)fail('optimizer_integration_mismatch');
   const current=host.current(input.target,input.mount_id,{review_kind:input.review_kind??'cheap'});assertSecretFree(current);
   exact(current,['revision','watermark','policy_digest','evidence','foreground_waiting','eligible','reviewer','settings']);
   if(current.foreground_waiting)fail('foreground_waiting',undefined,409);
   if(!current.eligible||!current.evidence?.length)fail('optimizer_evidence_ineligible',undefined,409);
   if(!Number.isSafeInteger(current.revision)||current.revision<0||!digest(current.policy_digest)||!digest(current.watermark))fail('optimizer_current_invalid');
   if(Object.keys(current.settings??{}).length)proposalDiff(current.settings,input.target);
   if(!current.reviewer?.id||!digest(current.reviewer.digest)||current.reviewer.qualified!==true)fail('optimizer_reviewer_unqualified');
   if(input.review_kind==='stronger'&&current.reviewer.tier!=='stronger')fail('optimizer_stronger_reviewer_unqualified');
   const parent=input.parent_job_id?this.require(input.parent_job_id):null;
   let linkedBinding=null;
   if(input.target==='optimizer-selection'){
    if(!parent||input.review_kind!=='stronger')fail('optimizer_parent_unqualified');
    linkedBinding=this.linkedBinding({parent_job_id:parent.id,mount_id:mount.id},manifest,current);
   }else if(parent)fail('optimizer_recursive_trigger_denied');
   const procedure=input.target==='context-selection'?this.proposalProcedure(mount.id):null;
   const key=hash({target:input.target,mount:mount.id,revision:current.revision,watermark:current.watermark,review_kind:input.review_kind??'cheap',parent:parent?.id??null,host_revision:host.revision,manifest_digest:hash(manifest),...(procedure?{proposal_procedure:hash(procedure)}:{})});
   const prior=this.j.all('review-job').find(j=>j.dedupe_key===key);if(prior)return this.publicJob(prior);
   if(this.j.all('review-job').some(j=>j.mount_id===mount.id&&this.clock()-j.created_at<60000))fail('optimizer_debounce');
   const job={id:id('review'),admission_request_id:input.request_id,review_kind:input.review_kind??'cheap',target:input.target,mount_id:mount.id,state:'queued',base_revision:current.revision,base_settings:copy(current.settings),watermark:current.watermark,
    ...(linkedBinding?{linked_binding_digest:linkedBinding}:{}),...(procedure?{proposal_procedure:procedure}:{}),source_policy_digest:current.policy_digest,source_evidence:copy(current.evidence),reviewer:copy(current.reviewer),manifest_digest:hash(manifest),host_revision:host.revision,
    dedupe_key:key,parent_job_id:parent?.id??null,created_at:this.clock(),candidates:[],selected_candidate:null,cursors:{offline:0,shadow:0,acceptance:0},
    model_calls:0,review_ms:0,evaluation_ms:0,usage:[],trigger_depth:0,integration:manifest.integration};
   if(Buffer.byteLength(JSON.stringify(job))>16384)fail('optimizer_evidence_bound');
   job.reservation_id=job.id;this.j.reserve(job.id,{bytes:REVIEW_POLICY.reservationBytes,events:REVIEW_POLICY.reservationEvents});
   this.budget.admit(job);
   const storedManifest=this.j.get('review-manifest',job.manifest_digest);
   if(storedManifest&&hash(storedManifest.manifest)!==job.manifest_digest)fail('optimizer_manifest_history_changed');
   if(!storedManifest){this.j.capacity({reservationId:job.reservation_id,bytes:Buffer.byteLength(JSON.stringify(manifest))*3+8192,events:0});this.j.put('review-manifest',{id:job.manifest_digest,manifest:copy(manifest)});}
   this.save(job,'optimizer_admitted',{manifest_digest:job.manifest_digest,reviewer:job.reviewer,parent_job_id:job.parent_job_id});return this.publicJob(job);
  }));
 }
 async step(input){
  if(this.admitting)fail('optimizer_busy',undefined,409);this.admitting=true;
  try{return await this.stepUnit(input);}finally{this.admitting=false;}
 }
 async stepUnit(input){
  exact(input,['job_id']);const job=this.require(input.job_id);
  const {host,manifest}=this.binding(job.target);
  if(terminal.has(job.state)||this.closed)return this.publicJob(job);
  if(this.busy)fail('optimizer_busy',undefined,409);
  this.j.transaction(()=>this.budget.reconcile(job));
  try{await this.refresh(job.target);if(job.target==='context-selection')this.proposalProcedure(job.mount_id,{reconcile:true});const current=this.current(job);if(current.foreground_waiting)return {...this.publicJob(job),parked_reason:'foreground_waiting'};}
  catch(e){return this.j.transaction(()=>this.closeState(job,'held',e.code??'optimizer_dependency_unavailable'));}
  if(job.state==='canary'){
   if(this.clock()-job.canary.started_at>=REVIEW_POLICY.canaryExpiryMs)return this.j.transaction(()=>this.closeState(job,'held','insufficient_canary_evidence'));
   if(typeof host.traffic!=='function')return this.publicJob(job);
   const cursor=job.canary.cursor??0,ids=manifest.canary_ids;
   if(cursor>=ids.length)return this.j.transaction(()=>this.closeState(job,'held','insufficient_canary_evidence'));
   if(cursor===0&&ids.filter((_,i)=>parseInt(hash({job_id:job.id,task_id:this.trafficId(job,i)}).slice(0,8),16)%100<REVIEW_POLICY.trafficPercent).length<REVIEW_POLICY.canaryMin)return this.j.transaction(()=>this.closeState(job,'held','insufficient_frozen_canary_samples'));
   const readyAt=job.canary.started_at+Math.ceil(cursor*REVIEW_POLICY.canaryMs/(ids.length-1));
   if(this.clock()<readyAt)return {...this.publicJob(job),parked_reason:'canary_pacing',ready_at:readyAt};
  }
  const stage=job.state==='queued'?'review':job.state;
  const selected=job.candidates.find(c=>c.id===job.selected_candidate);
  const evaluationInput=['offline','shadow','acceptance'].includes(stage)?{case_id:this.stageIds(stage,job)[job.cursors[stage]],stage,baseline:copy(job.base_settings),candidate:{...copy(job.base_settings),...copy(selected.diff)},target:job.target}:null;
  const planned=job.parent_job_id&&evaluationInput&&typeof host.evaluationUnit==='function'?host.evaluationUnit(evaluationInput,{job_id:job.id}):null;
  if(planned){exact(planned,['key','kind','review_kind']);if(!digest(planned.key)||!['review','evaluation','acceptance','finalize'].includes(planned.kind)||planned.kind==='review'&&!['cheap','stronger'].includes(planned.review_kind))fail('optimizer_trial_unit_plan_invalid');}
  const requested=planned?(planned.kind==='review'?(planned.review_kind==='stronger'?REVIEW_POLICY.strongerMs:REVIEW_POLICY.proposalMs):planned.kind==='evaluation'?REVIEW_POLICY.unitMs:1000):stage==='review'?(job.review_kind==='stronger'||job.parent_job_id?REVIEW_POLICY.strongerMs:REVIEW_POLICY.proposalMs):REVIEW_POLICY.unitMs;
  const budget=this.controller?.unitBudget(requested)??{allowed:true,timeout_ms:requested};if(!budget.allowed)return {...this.publicJob(job),parked_reason:budget.reason};
  const minimum=planned?requested:host.minimumUnitMs?.({stage,sampled:stage==='canary'?this.canaryLane(job.id,this.trafficId(job,job.canary.cursor??0)):true})??0;
  if(budget.timeout_ms<minimum)return {...this.publicJob(job),parked_reason:'insufficient_native_unit_lease'};
  const controller=new AbortController();
  const unitId=hash({job:job.id,stage,candidate:job.selected_candidate,cursor:stage==='canary'?(job.canary.cursor??0):(job.cursors[stage]??0),...(planned?{trial_unit:planned.key}:{})});
  if(planned&&this.j.get('review-unit-account',unitId))fail('optimizer_trial_unit_reused');
  const timeout=budget.timeout_ms;
  this.j.transaction(()=>{job.inflight={id:unitId,stage,started_at:this.clock(),timeout_ms:timeout};this.j.capacity({reservationId:job.reservation_id,bytes:8192,events:0});this.j.put('review-unit-account',{id:unitId,job_id:job.id,stage,started_at:this.clock(),lease_ms:timeout,state:'intent',usage:null,elapsed_ms:null,finished_at:null});if(stage==='review'){job.state='reviewing';job.model_calls++;}if(stage==='canary')job.canary.traffic_attempted=(job.canary.traffic_attempted??0)+1;this.save(job,'optimizer_unit_intent',{unit:job.inflight});});
  this.busy={jobId:job.id,controller};
  const started=this.clock(),timer=setTimeout(()=>controller.abort('lease_expired'),timeout);let pending=null,hostSettled=true,unitUsage=null;
  const call=async fn=>{
   hostSettled=false;pending=Promise.resolve().then(fn);this.busy.pending=pending;
   pending.then(()=>{hostSettled=true;},()=>{hostSettled=true;});
   let rejectAbort;const aborted=new Promise((_,reject)=>{rejectAbort=()=>reject(Object.assign(new Error('optimizer_unit_cancelled'),{code:'optimizer_unit_cancelled'}));controller.signal.addEventListener('abort',rejectAbort,{once:true});});
   try{return await Promise.race([pending,aborted]);}finally{controller.signal.removeEventListener('abort',rejectAbort);}
  };
  try{
   if(stage==='review'){
    // Held-out IDs, expected outputs and evaluator internals never enter this packet.
    const packet={job_id:job.id,target:job.target,base_revision:job.base_revision,settings:job.base_settings,evidence:copy(job.source_evidence),
     parent_trajectory:job.parent_job_id?this.trajectory(this.require(job.parent_job_id)):null,max_candidates:REVIEW_POLICY.candidates,review_kind:job.review_kind??'cheap'};
    if(job.review_kind==='stronger')packet.prior_trajectories=this.j.all('review-job').filter(j=>j.id!==job.id&&j.mount_id===job.mount_id&&terminal.has(j.state)).slice(-2).map(j=>this.trajectory(j));
    if(Buffer.byteLength(JSON.stringify(packet))>16384)fail('optimizer_review_input_bound');
    const applied=applyProposalProcedure(packet,job.proposal_procedure??null);
    this.j.transaction(()=>this.save(job,'optimizer_review_input',{unit_id:unitId,packet,...(applied.application?{procedure_application:applied.application}:{})}));
    const result=await call(()=>host.review(packet,{reviewer:copy(job.reviewer),signal:controller.signal,unit_id:unitId,procedure:copy(job.proposal_procedure??null),authorize:async()=>{await this.refresh(job.target);this.current(job);return !controller.signal.aborted&&!this.closed;}}));
    assertSecretFree(result);if(Buffer.byteLength(JSON.stringify(result))>24576)fail('optimizer_proposal_bound');exact(result,['candidates','usage','call_receipt']);unitUsage=result.usage??null;
    if(!result.call_receipt?.id||result.call_receipt.profile_digest!==job.reviewer.digest)fail('optimizer_reviewer_receipt_invalid');
    if(applied.application&&result.call_receipt.procedure_application_digest!==hash(applied.application))fail('optimizer_procedure_receipt_invalid');
    this.current(job);if(controller.signal.aborted)fail('optimizer_unit_cancelled');
    if(!Array.isArray(result.candidates)||result.candidates.length>REVIEW_POLICY.candidates)fail('optimizer_candidate_bound');
    job.candidates=result.candidates.map(p=>{exact(p,['hypothesis','diff','source_refs','expected_benefit','risks']);text(p.hypothesis,'hypothesis',4000);text(p.expected_benefit,'expected_benefit',2000);text(p.risks,'risks',2000);
     if(!Array.isArray(p.source_refs)||!p.source_refs.length||p.source_refs.some(ref=>!applied.packet.evidence.some(e=>e.id===ref)))fail('optimizer_proposal_source_invalid');
     return {id:hash(p),...copy(p),diff:proposalDiff(p.diff,job.target,job.base_settings),reviewer:job.reviewer,parent_job_id:job.parent_job_id,state:'proposed'};});
    if(new Set(job.candidates.map(c=>c.id)).size!==job.candidates.length)fail('optimizer_duplicate_candidate');
    job.review_ms+=this.clock()-started;job.usage.push({stage:'review',unit_id:unitId,usage:result.usage??null,accounting:result.usage?'reported':'unknown-reserved',receipt:result.call_receipt});
    this.j.transaction(()=>this.save(job,'optimizer_review_output',{unit_id:unitId,result}));
    if(!job.candidates.length)return this.j.transaction(()=>this.closeState(job,'rejected','reviewer_abstained'));
    job.selected_candidate=job.candidates[0].id;job.state='offline';
   }else if(['offline','shadow','acceptance'].includes(stage)){
    const caseId=this.stageIds(stage,job)[job.cursors[stage]],candidate=job.candidates.find(c=>c.id===job.selected_candidate);
    const result=await call(()=>host.evaluate(evaluationInput,{signal:controller.signal,unit_id:unitId,job_id:job.id,timeout_ms:timeout}));
    if(result?.pending===true){
     if(!planned)fail('optimizer_unplanned_trial_progress');assertSecretFree(result);if(Buffer.byteLength(JSON.stringify(result))>8192)fail('optimizer_observation_bound');
     exact(result,['pending','receipt_id','progress','usage']);exact(result.progress,['key','next_key']);
     if(result.receipt_id!==unitId||result.progress.key!==planned.key||!digest(result.progress.next_key)||result.progress.next_key===planned.key)fail('optimizer_trial_progress_invalid');
     if(host.evaluationUnit(evaluationInput,{job_id:job.id}).key!==result.progress.next_key)fail('optimizer_trial_progress_invalid');
     unitUsage=result.usage??null;this.current(job);if(controller.signal.aborted)fail('optimizer_unit_cancelled');
     job.evaluation_ms+=this.clock()-started;job.linked_trial_progress={case_id:caseId,stage,units:(job.linked_trial_progress?.case_id===caseId?job.linked_trial_progress.units:0)+1,...copy(result.progress)};delete job.inflight;
     this.j.transaction(()=>this.save(job,'optimizer_trial_unit_settled',{unit_id:unitId,case_id:caseId,progress:job.linked_trial_progress,usage:unitUsage}));return this.publicJob(job);
    }
    assertSecretFree(result);if(Buffer.byteLength(JSON.stringify(result))>8192)fail('optimizer_observation_bound');exact(result,['case_id','receipt_id','evaluator_digest','invariants','quality_baseline','quality_candidate','cost_baseline','cost_candidate','usage']);unitUsage=result.usage??null;
    if(result.case_id!==caseId||result.evaluator_digest!==manifest.evaluator_digest||!result.receipt_id||typeof result.invariants!=='boolean'||
      !boundedNumber(result.quality_baseline,0,1)||!boundedNumber(result.quality_candidate,0,1)||!boundedNumber(result.cost_baseline,0,1e12)||!boundedNumber(result.cost_candidate,0,1e12))fail('optimizer_evaluation_invalid');
    if(this.j.all('review-observation').some(r=>r.receipt_id===result.receipt_id))fail('optimizer_duplicate_evaluation_receipt');
    if(job.parent_job_id)assertLinkedObservation(result,manifest);
    this.current(job);if(controller.signal.aborted)fail('optimizer_unit_cancelled');
    this.j.transaction(()=>{
     this.j.capacity({reservationId:job.reservation_id,bytes:8192,events:0});
     this.j.put('review-observation',{id:unitId,job_id:job.id,candidate_id:candidate.id,stage,...copy(result),elapsed_ms:this.clock()-started});
     job.evaluation_ms+=this.clock()-started;job.cursors[stage]++;
     if(result.invariants!==true){candidate.state='rejected';candidate.reason='invariant_failed';this.nextCandidate(job);}
     else if(job.cursors[stage]===this.stageIds(stage,job).length)this.completeStage(job,stage,candidate);
     delete job.inflight;this.save(job,'optimizer_evaluation_receipt',{unit_id:unitId,stage,result});
     if(terminal.has(job.state))this.j.release(job.reservation_id);
    });
    return this.publicJob(job);
   }else if(stage==='canary'){
    const cursor=job.canary.cursor??0,caseId=manifest.canary_ids[cursor],taskId=this.trafficId(job,cursor),sampled=this.canaryLane(job.id,taskId),candidate=job.candidates.find(c=>c.id===job.selected_candidate);
    const settings={...copy(job.base_settings),...copy(candidate.diff)};
    const result=await call(()=>host.traffic({case_id:caseId,task_id:taskId,sampled,baseline:copy(job.base_settings),candidate:settings,target:job.target},{signal:controller.signal,unit_id:unitId}));
    assertSecretFree(result);if(Buffer.byteLength(JSON.stringify(result))>8192)fail('optimizer_observation_bound');
    exact(result,['case_id','receipt_id','evaluator_digest','invariants','quality_baseline','cost_baseline','usage',...(sampled?['quality_candidate','cost_candidate']:[])]);unitUsage=result.usage??null;
    if(result.case_id!==caseId||result.receipt_id!==unitId||result.evaluator_digest!==manifest.evaluator_digest||typeof result.invariants!=='boolean'||!boundedNumber(result.quality_baseline,0,1)||!boundedNumber(result.cost_baseline,0.000001,1e12)||(sampled&&(!boundedNumber(result.quality_candidate,0,1)||!boundedNumber(result.cost_candidate,0,1e12))))fail('optimizer_traffic_result_invalid');
    if(job.parent_job_id)assertLinkedObservation(result,manifest);
    const receipts=[...(result.usage?.baseline??[]),...(result.usage?.candidate??[])];
    if(!receipts.length||receipts.length>8||new Set(receipts.map(r=>r.id)).size!==receipts.length||!result.usage.baseline?.length||(sampled&&!result.usage.candidate?.length)||(!sampled&&result.usage.candidate)||receipts.some(r=>r.usage_status!=='reported'||[r.input_tokens,r.output_tokens].some(n=>!Number.isSafeInteger(n)||n<0)))fail('optimizer_traffic_usage_unknown');
    this.current(job);if(controller.signal.aborted)fail('optimizer_unit_cancelled');
    this.j.transaction(()=>{
     this.j.capacity({reservationId:job.reservation_id,bytes:16384,events:0});
     if(this.j.get('optimizer-traffic',taskId))fail('optimizer_duplicate_traffic');
     const record={id:taskId,job_id:job.id,case_id:caseId,cursor,sampled,unit_id:unitId,candidate_id:candidate.id,configuration_digest:hash(settings),result:copy(result),completed_at:this.clock()};
     this.j.put('optimizer-traffic',record);
     job.canary.cursor=cursor+1;job.canary.traffic_completed=(job.canary.traffic_completed??0)+1;
     job.canary.traffic_accepted=(job.canary.traffic_accepted??0)+(result.invariants&&(sampled?result.quality_candidate:result.quality_baseline)===1?1:0);
     job.canary.model_calls=(job.canary.model_calls??0)+receipts.length;
     job.canary.input_tokens=(job.canary.input_tokens??0)+receipts.reduce((n,r)=>n+r.input_tokens,0);
     job.canary.output_tokens=(job.canary.output_tokens??0)+receipts.reduce((n,r)=>n+r.output_tokens,0);
     job.evaluation_ms+=this.clock()-started;delete job.inflight;
     const account=this.j.get('review-unit-account',unitId);this.j.put('review-unit-account',{...account,state:'settled',elapsed_ms:this.clock()-started,finished_at:this.clock(),usage:unitUsage,usage_status:'reported'});
     this.save(job,'optimizer_traffic_settled',{task_id:taskId,case_id:caseId,sampled,result});
     if(!result.invariants)this.closeState(job,'rolled-back','canary_invariant_failed');
     else if(sampled)this.observeLocked(job,taskId,{reconcile:false});
     else this.finishCanary(job);
    });
    return this.publicJob(job);
   }else fail('optimizer_stage_invalid');
   this.current(job);if(controller.signal.aborted)fail('optimizer_unit_cancelled');
   this.j.transaction(()=>{delete job.inflight;this.save(job,'optimizer_unit_settled',{unit_id:unitId,elapsed_ms:this.clock()-started});if(terminal.has(job.state))this.j.release(job.reservation_id);});
   return this.publicJob(job);
  }catch(e){if(e.code==='optimizer_native_settlement_unknown')hostSettled=false;const retained=this.require(job.id);for(const key of Object.keys(job))delete job[key];Object.assign(job,retained);return this.j.transaction(()=>{
   if(stage==='canary'){job.canary.traffic_failed=(job.canary.traffic_failed??0)+1;if(!hostSettled)job.canary.traffic_unknown=(job.canary.traffic_unknown??0)+1;}
   job.usage.push({stage,unit_id:unitId,usage:null,accounting:'unknown-reserved',elapsed_ms:this.clock()-started});
   if(!hostSettled){job.interrupted_unit=job.inflight;job.state='held';job.reason='host_settlement_unknown';delete job.inflight;this.save(job,'optimizer_settlement_unknown',{automatic_replay:false});return this.publicJob(job);}
   return this.closeState(job,'held',e.code??'optimizer_unit_failed');
  });}
  finally{clearTimeout(timer);const account=this.j.get('review-unit-account',unitId);if(account.state==='intent')this.j.transaction(()=>{this.j.capacity({bytes:16384,events:0,control:true});this.j.put('review-unit-account',{...account,state:hostSettled?'settled':'unknown',elapsed_ms:this.clock()-started,finished_at:hostSettled?this.clock():null,usage:unitUsage,usage_status:unitUsage?'reported':'unknown-reserved'});});if(hostSettled)this.busy=null;else pending.then(()=>{this.busy=null;},()=>{this.busy=null;});}
 }
 trajectory(job){return {job_id:job.id,target:job.target,reviewer:job.reviewer,candidates:job.candidates,review_ms:job.review_ms,evaluation_ms:job.evaluation_ms,
  usage:job.usage,outcome:job.state,canary:job.canary,source_evidence:job.source_evidence};}
 nextCandidate(job){
  const next=job.candidates.find(c=>c.state==='proposed'&&c.id!==job.selected_candidate);
  if(next){job.selected_candidate=next.id;job.cursors={offline:0,shadow:0,acceptance:0};job.state='offline';}
  else{job.state='rejected';job.reason='no_qualified_candidate';job.finished_at=this.clock();}
 }
 stageIds(stage,job){return this.binding(job?.target??'context-selection').manifest[stage==='acceptance'?'holdout_ids':stage+'_ids'];}
 completeStage(job,stage,candidate){
  const {manifest}=this.binding(job.target);
  const rows=this.j.all('review-observation').filter(r=>r.job_id===job.id&&r.candidate_id===candidate.id&&r.stage===stage);
  const n=rows.length,quality=rows.reduce((a,r)=>a+r.quality_candidate-r.quality_baseline,0)/n;
  let stats;try{const options={minimumFamilies:manifest.integration==='live-owner'?5:2};stats=job.parent_job_id?pairedLinkedInterval(rows.map(r=>({family_id:manifest.case_families[r.case_id],measurement:r.usage.linked})),options):pairedFamilyInterval(rows.map(r=>({family_id:manifest.case_families?.[r.case_id]??r.case_id,baseline:r.cost_baseline,candidate:r.cost_candidate})),options);}catch{stats={qualified:false,low:null};}
  const gain=job.parent_job_id?stats.relative_gain:stats.median_relative_gain;
  const pass=n===this.stageIds(stage,job).length&&rows.every(r=>r.invariants)&&rows.some(r=>r.quality_baseline>0&&r.quality_candidate>0)&&quality>=-0.01&&stats.qualified&&gain>=0.1&&stats.low>0;
  candidate[stage]={n,quality_delta:quality,...(job.parent_job_id?{optimizer_cost_relative_gain:gain}:{median_relative_gain:gain}),paired_interval_low:stats.low,statistics:stats,passed:pass};
  if(!pass){candidate.state='rejected';candidate.reason=stage+'_gate';this.nextCandidate(job);return;}
  if(stage==='offline'){job.state='shadow';candidate.state='shadow';}
  else if(stage==='shadow'){job.state='acceptance';candidate.state='acceptance';}
  else{job.state='canary';candidate.state='canary';job.canary={started_at:this.clock(),completed:0,failed:0,traffic_percent:10};}
 }
 // Called only by the host after independently evaluated task settlement.
 // Stable hashing assigns all task IDs; callers cannot choose the sampled lane.
 canaryLane(jobId,taskId){identifier(taskId);const j=this.require(jobId);return j.state==='canary'&&parseInt(hash({job_id:jobId,task_id:taskId}).slice(0,8),16)%100<REVIEW_POLICY.trafficPercent;}
 observe(jobId,taskId){
  const job=this.require(jobId);if(!this.canaryLane(jobId,taskId))return {sampled:false};
  return this.j.transaction(()=>this.observeLocked(job,taskId));
 }
 observeLocked(job,taskId,{reconcile=true}={}){
   const {host,manifest}=this.binding(job.target);
   const jobId=job.id,key=hash({job_id:jobId,task_id:taskId}),prior=this.j.get('review-canary',key);if(prior)return prior;
   if(reconcile)this.budget.reconcile(job);
   try{this.current(job);}catch(e){this.closeState(job,'rolled-back',e.code);return {sampled:true,rollback:true};}
   const r=host.canaryReceipt(taskId,job);assertSecretFree(r);
   exact(r,['id','task_id','job_id','candidate_id','evaluator_digest','invariants','quality_delta','objective_gain','completed_at','configuration_digest','case_id','family_id','cost_baseline','cost_candidate',...(job.parent_job_id?['linked_measurement']:[])]);
   const candidate=job.candidates.find(c=>c.id===job.selected_candidate);
   if(r.task_id!==taskId||r.job_id!==job.id||r.candidate_id!==candidate.id||r.evaluator_digest!==manifest.evaluator_digest||r.configuration_digest!==hash({...job.base_settings,...candidate.diff})||!r.id||
    !boundedNumber(r.completed_at,job.canary.started_at,this.clock())||typeof r.invariants!=='boolean'||!boundedNumber(r.quality_delta,-1,1)||!boundedNumber(r.objective_gain,-1e12,1e12))fail('optimizer_canary_receipt_invalid');
   if(manifest.integration==='live-owner'&&(!manifest.canary_ids.includes(r.case_id)||manifest.case_families[r.case_id]!==r.family_id||!boundedNumber(r.cost_baseline,0.000001,1e12)||!boundedNumber(r.cost_candidate,0,1e12)||Math.abs(r.objective_gain-(1-r.cost_candidate/r.cost_baseline))>1e-9))fail('optimizer_canary_measurement_invalid');
   if(job.parent_job_id)assertLinkedObservation({...r,usage:{linked:r.linked_measurement}},manifest);
   if(this.j.all('review-canary').some(x=>x.receipt.id===r.id||(manifest.integration==='live-owner'&&x.job_id===job.id&&x.receipt.case_id===r.case_id)))fail('optimizer_duplicate_canary_receipt');
   this.j.capacity({reservationId:job.reservation_id,bytes:8192,events:0});this.j.put('review-canary',{id:key,job_id:jobId,task_id:taskId,sampled:true,receipt:copy(r)});
   job.canary.completed++;const ok=r.invariants&&r.quality_delta>=-0.01;
   if(!ok){job.canary.failed++;this.closeState(job,'rolled-back','canary_regression');}
   else if(!this.finishCanary(job))this.save(job,'optimizer_canary_observed',{task_id:taskId,receipt_id:r.id});
   return this.j.get('review-canary',key);
 }
 trafficId(job,cursor){const {manifest}=this.binding(job.target);return hash({job_id:job.id,manifest_digest:job.manifest_digest,cursor,case_id:manifest.canary_ids[cursor]});}
 finishCanary(job){
  if(job.state!=='canary')return true;
  if(this.clock()-job.canary.started_at>=REVIEW_POLICY.canaryExpiryMs){this.closeState(job,'held','canary_window_expired');return true;}
  if(job.canary.completed<REVIEW_POLICY.canaryMin||this.clock()-job.canary.started_at<REVIEW_POLICY.canaryMs)return false;
  const rows=this.j.all('review-canary').filter(x=>x.job_id===job.id);
  const stats=job.parent_job_id?pairedLinkedInterval(rows.map(x=>({family_id:x.receipt.family_id??x.task_id,measurement:x.receipt.linked_measurement}))):pairedFamilyInterval(rows.map(x=>({family_id:x.receipt.family_id??x.task_id,baseline:x.receipt.cost_baseline??1,candidate:x.receipt.cost_candidate??(1-x.receipt.objective_gain)})));
  const gain=job.parent_job_id?stats.relative_gain:stats.median_relative_gain;job.canary[job.parent_job_id?'optimizer_cost_relative_gain':'median_relative_gain']=gain;job.canary.paired_interval_low=stats.low;job.canary.statistics=stats;
  if(!stats.qualified||gain<0.1||stats.low<=0){this.closeState(job,stats.qualified&&stats.high<0?'rolled-back':'held',stats.qualified&&stats.high<0?(job.parent_job_id?'canary_objective_regression':'canary_median_regression'):'canary_objective_insufficient');return true;}
  const candidate=job.candidates.find(c=>c.id===job.selected_candidate),old=this.j.get('review-configuration',job.target+':'+job.mount_id);
  if((old?.revision??0)!==job.base_revision)fail('optimizer_promotion_conflict',undefined,409);
  this.j.put('review-configuration',{id:job.target+':'+job.mount_id,revision:job.base_revision+1,settings:{...job.base_settings,...candidate.diff},previous:old??{revision:job.base_revision,settings:job.base_settings},job_id:job.id,manifest_digest:job.manifest_digest});
  this.closeState(job,'promoted','independent_offline_shadow_canary_passed','optimizer_promoted');return true;
 }
 stop(input){exact(input,['request_id','job_id']);identifier(input.request_id);return this.j.transaction(()=>this.j.once(input.request_id,hash({operation:'optimizer-stop',...input}),()=>{
  const job=this.require(input.job_id);if(terminal.has(job.state))return this.publicJob(job);
  if(this.busy?.jobId===job.id){this.busy.controller.abort('operator_stop');job.stop_requested=true;this.save(job,'optimizer_stop_requested',{backend_quiescence:'unverified'});return this.publicJob(job);}
  return this.closeState(job,'cancelled','operator_stop');
 }));}
 rollback(input){exact(input,['request_id','job_id','reason']);identifier(input.request_id);text(input.reason,'reason',2000);assertSecretFree(input);return this.j.transaction(()=>this.j.once(input.request_id,hash({operation:'optimizer-rollback',...input}),()=>{
  const job=this.require(input.job_id),key=job.target+':'+job.mount_id,current=this.j.get('review-configuration',key);
  if(job.state!=='promoted'||current?.job_id!==job.id)fail('optimizer_rollback_revision_conflict',undefined,409);
  this.j.capacity({control:true});this.j.put('review-configuration',{...current.previous,id:key,quarantined_job_id:job.id});
  // Promotion released the stage reservation. Rollback uses the shared control reserve.
  job.reservation_id=null;return this.closeState(job,'rolled-back',input.reason,'optimizer_rolled_back');
 }));}
 foreground(){this.controller?.noteForeground();if(this.busy&&!this.busy.controller.signal.aborted)this.busy.controller.abort('foreground_waiting');}
 selection(mountId,taskId=null){
  if(!this.host||this.manifest.integration!=='live-owner')return null;
  const config=this.j.get('review-configuration','context-selection:'+mountId);
  const job=this.j.all('review-job').find(j=>j.mount_id===mountId&&j.target==='context-selection'&&j.state==='canary')??(config?.job_id?this.require(config.job_id):null);
  if(!job||!['promoted','canary'].includes(job.state))return null;
  const now=this.host.current('context-selection',mountId),expected=job.state==='promoted'?config.revision:job.base_revision;
  if(now.revision!==expected||now.watermark!==job.watermark||now.policy_digest!==job.source_policy_digest||job.host_revision!==this.host.revision||job.manifest_digest!==hash(this.manifest)||job.manifest_digest!==hash(this.host.manifest)){
   if(job.state==='promoted')this.rollback({request_id:'auto-rollback:'+job.id,job_id:job.id,reason:'Source, evaluator host or policy changed'});
   else this.j.transaction(()=>this.closeState(job,'rolled-back','canary_dependencies_changed'));
   return null;
  }
  // Native frozen-test traffic is dispatched only by step(); ordinary user turns
  // keep their current settings until this experiment passes promotion.
  if(job.state==='canary'&&typeof this.host.traffic==='function')return null;
  if(job.state==='canary'&&(!taskId||!this.canaryLane(job.id,taskId)))return null;
  if(job.state==='canary'&&this.clock()-job.canary.started_at>=REVIEW_POLICY.canaryExpiryMs){this.j.transaction(()=>this.closeState(job,'held','canary_window_expired'));return null;}
  const candidate=job.candidates.find(c=>c.id===job.selected_candidate),settings=job.state==='promoted'?config.settings:{...job.base_settings,...candidate.diff};
  return {settings:copy(settings),job_id:job.id,candidate_id:candidate.id,revision:expected,configuration_digest:hash(settings),stage:job.state,source_watermark:job.watermark,source_policy_digest:job.source_policy_digest};
 }
 async close(){this.closed=true;this.busy?.controller.abort('supervisor_close');}
}
