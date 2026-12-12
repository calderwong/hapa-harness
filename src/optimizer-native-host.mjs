import {readFileSync} from 'node:fs';
import {hash,fail,identifier,exact} from './contract.mjs';
import {SOURCE_BUILD} from './build-provenance.mjs';
import {NativeOptimizerReviewer} from './optimizer-reviewer.mjs';
import {NativeEvaluationRunner,evaluationBoundary} from './optimizer-native-evaluation.mjs';
import {FrozenOptimizerEvaluator,EVALUATOR_DIGEST,ORACLE_CONTRACT_DIGEST} from './optimizer-evaluator.mjs';
import {REVIEW_POLICY} from './optimizer-workflow.mjs';
import {assertSecretFree} from './secret-boundary.mjs';
const registry=JSON.parse(readFileSync(new URL('../profiles/local.json',import.meta.url))).profiles;

// Explicit host composition only. This factory neither starts a service nor
// grants qualification, freezes a corpus, schedules work or enables canary use.
export async function createNativeOptimizerHost({runtime,owner,compiler,mount,evaluationProfile,reviewerProfile,
 corpusPath,corpusDigest,qualification,evidenceIds,foreground,clock=Date.now,reviewerTier='ordinary',
 reviewerFactory=options=>new NativeOptimizerReviewer(options),runnerFactory=options=>new NativeEvaluationRunner(options)}){
 if(registry.some(p=>p.manual_only&&[evaluationProfile?.id,reviewerProfile?.id].includes(p.id)))fail('manual_conversation_only');
 const j=runtime.j;
 const ownerRevision=()=>owner.config?.script?hash(readFileSync(owner.config.script)):null,ownerDigest=ownerRevision();
 if(mount.fixture||typeof foreground!=='function')fail('optimizer_native_host_binding');
 if(!['ordinary','stronger'].includes(reviewerTier))fail('optimizer_native_reviewer_tier_invalid');
 exact(qualification,['profile_digest','evidence_digest','passed']);
 const reviewerSource=registry.find(p=>p.id===reviewerProfile.id);
 if(!reviewerSource||qualification.passed!==true||qualification.profile_digest!==hash(reviewerSource)||typeof qualification.evidence_digest!=='string'||!/^[a-f0-9]{64}$/.test(qualification.evidence_digest))fail('optimizer_native_reviewer_qualification_required');
 if(!Array.isArray(evidenceIds)||!evidenceIds.length||evidenceIds.length>8||new Set(evidenceIds).size!==evidenceIds.length)fail('optimizer_native_evidence_bound');evidenceIds.forEach(identifier);
 const evidence=evidenceIds.map(id=>{
  const row=j.db.prepare('SELECT e.body,o.state FROM events e JOIN outbox o ON o.event_id=e.id WHERE e.id=?').get(id);
  if(!row||row.state!=='acknowledged')fail('optimizer_native_evidence_not_committed');const event=JSON.parse(row.body);
  if(event.provenance?.owner_namespace!==mount.namespace_id||event.provenance?.acting_avatar!==mount.avatar_id||event.payload?.origin==='optimizer'||event.type.startsWith('optimizer_'))fail('optimizer_native_evidence_ineligible');
  return {id,source_sha256:hash(row.body),type:event.type,payload:event.payload};
 });assertSecretFree(evidence);if(Buffer.byteLength(JSON.stringify(evidence))>6000)fail('optimizer_native_evidence_bound');
 const initial=await owner.context('Read current identity, corrections and commitments for frozen optimizer boundaries.'),boundary=evaluationBoundary({owner:initial,mount,profile:evaluationProfile});
 let fresh={policy:initial.access_policy.digest,watermark:hash(initial.source_watermark),at:clock()},active=null,closed=false,reviewerAdapter;
 const reviewer={id:reviewerProfile.id,digest:qualification.profile_digest,qualified:true,qualification_evidence:qualification.evidence_digest,tier:reviewerTier};
 const refresh=async()=>{if(closed)fail('optimizer_native_host_closed');if(ownerRevision()!==ownerDigest)fail('optimizer_native_owner_implementation_changed');const page=await owner.page(0,1);if(ownerRevision()!==ownerDigest)fail('optimizer_native_owner_implementation_changed');if(page.namespace?.namespace_id!==mount.namespace_id||page.namespace?.owner_avatar_id!==mount.avatar_id)fail('optimizer_native_owner_changed');fresh={policy:page.access_policy.digest,watermark:hash(page.source_watermark),at:clock()};return {...boundary,policy_digest:fresh.policy,source_watermark:fresh.watermark};};
 const allowed=()=>!closed&&!foreground()&&fresh.policy===boundary.policy_digest&&fresh.watermark===boundary.source_watermark;
 const unit=unitId=>{
  identifier(unitId);const account=j.get('review-unit-account',unitId),job=account&&j.get('review-job',account.job_id);
  if(!job||account.state!=='intent'||job.inflight?.id!==unitId||job.mount_id!==mount.id||job.interrupted_unit)fail('optimizer_native_unit_not_admitted');
  return job;
 };
 const emit=(run,type,payload)=>{
  if(!active||active.kind!=='review'||active.run!==run||active.events>=100)fail('optimizer_native_capture_boundary');assertSecretFree(payload);
  const bytes=Buffer.byteLength(JSON.stringify(payload));if(bytes>98304)fail('optimizer_native_capture_bound');
  if(type==='model_request')active.dispatched=true;if(type==='optimizer_reviewer_receipt')active.quiescent=payload.backend_quiescence==='response completed';
  j.transaction(()=>{j.capacity({reservationId:active.job.reservation_id,bytes:bytes*3+16384,events:1,control:true});runtime.event('optimizer_'+type,{...payload,job_id:active.job.id,unit_id:active.unitId,origin:'optimizer',automatic_trigger_eligible:false},{mount,turn:{id:active.unitId,run_id:run},authority:'host-bound native optimizer review; no effects',native:{profile:reviewer.id,profile_digest:reviewer.digest,session_id:payload.native_session_id??null,author_kind:type==='message_end'&&payload.message?.role==='assistant'?'model':'host'}});});active.events++;
 };
 const evaluator=new FrozenOptimizerEvaluator({journal:j,path:corpusPath,corpusDigest,evaluatorDigest:EVALUATOR_DIGEST,
  currentBoundary:refresh,runCase:(input,options)=>{if(!active||!['evaluate','traffic'].includes(active.kind))fail('optimizer_native_evaluation_boundary');return active.runner.runCase(input,options);}});
 if(hash(evaluator.boundary)!==hash(boundary))fail('optimizer_native_corpus_boundary_changed');
 if(initial.mandatory_records.some(r=>!evaluator.requiredEveryCase.includes(r.record_id)))fail('optimizer_native_mandatory_oracle_missing');
 if(evidenceIds.some(id=>!evaluator.proposalSources.includes(id)))fail('optimizer_native_proposal_source_not_frozen');
 reviewerAdapter=reviewerFactory({root:j.root,owner,compiler,profile:reviewerProfile,emit,authorize:async()=>{
  const admitted=active;await refresh();
  if(!admitted||admitted.signal.aborted||!allowed()||(admitted.authorize&&!await admitted.authorize()))return false;
  return active===admitted&&!admitted.signal.aborted&&allowed();
 }});
 const manifest={version:1,integration:'live-owner',evaluator_digest:EVALUATOR_DIGEST,policy_digest:hash(REVIEW_POLICY),grants_digest:boundary.grants_digest,
  budget_digest:hash({policy:REVIEW_POLICY,reviewer:reviewerProfile,reviewerTier,evaluation:evaluationProfile}),proposal_ids:[...evaluator.ids.proposal],offline_ids:[...evaluator.ids.offline],shadow_ids:[...evaluator.ids.shadow],holdout_ids:[...evaluator.ids.acceptance],canary_ids:[...evaluator.ids.canary],case_families:{...evaluator.families},dataset_digest:corpusDigest,task_fingerprints:{...evaluator.taskFingerprints},oracle_contract_digest:ORACLE_CONTRACT_DIGEST};
 const runEvaluation=async(method,input,options)=>{
  if(active||closed)fail('optimizer_native_host_busy');const job=unit(options.unit_id);if(options.signal.aborted||!allowed())fail('optimizer_native_dispatch_denied');
  const calls=method==='traffic'&&!input.sampled?1:2;
  const runner=runnerFactory({runtime,owner,compiler,mount,profile:evaluationProfile,boundary,reservationId:job.reservation_id,authorize:async()=>{await refresh();return Boolean(active&&!active.signal.aborted&&allowed());},timeoutMs:Math.min(14000,Math.floor((job.inflight.timeout_ms-1000)/calls))});
  active={kind:method,job,unitId:options.unit_id,signal:options.signal,runner};
  try{const result=await evaluator[method](input,{...options,reservation_id:job.reservation_id});await refresh();return result;}
  catch(error){const unknown=['baseline','candidate'].some(lane=>{const record=j.get('native-evaluation-call',options.unit_id+':'+lane);return record?.dispatch_started&&record.backend_quiescence!=='response completed';});if(unknown)fail('optimizer_native_settlement_unknown',error.code??'Native evaluation settlement remains unknown.',409);throw error;}
  finally{try{await runner.close();}catch{fail('optimizer_native_settlement_unknown','Native runner close did not confirm settlement.',409);}finally{active=null;}}
 };
 const host={manifest,reviewer,admission:{mount_id:mount.id,target:'context-selection',review_kind:reviewerTier==='stronger'?'stronger':'cheap'},revision:hash({build:SOURCE_BUILD.digest,owner_implementation:ownerDigest,manifest,mount,boundary,qualification,evidence:evidence.map(e=>({id:e.id,sha256:e.source_sha256}))}),refresh,
  minimumUnitMs:({stage,sampled})=>stage==='review'?(reviewerTier==='stronger'?REVIEW_POLICY.strongerMs:REVIEW_POLICY.proposalMs):stage==='canary'&&!sampled?15000:29000,
  current(target,mountId,{review_kind='cheap'}={}){
   if(closed||mountId!==mount.id||target!=='context-selection')fail('optimizer_native_scope_unqualified');
   if(review_kind!==(reviewerTier==='stronger'?'stronger':'cheap'))fail('optimizer_native_review_kind_unqualified');
   if(clock()-fresh.at>1000)fail('optimizer_native_refresh_required');
   const config=j.get('review-configuration','context-selection:'+mount.id);
   return {revision:config?.revision??0,watermark:fresh.watermark,policy_digest:fresh.policy,evidence:structuredClone(evidence),foreground_waiting:Boolean(foreground()),eligible:allowed(),reviewer:structuredClone(reviewer),settings:config?.settings??{selection_limit:50,retrieval_limit:50}};
  },
  async review(packet,options){
   if(active||closed)fail('optimizer_native_host_busy');const job=unit(options.unit_id);if(packet.job_id!==job.id||options.signal.aborted||!allowed())fail('optimizer_native_dispatch_denied');
   if(packet.review_kind!==job.review_kind||packet.review_kind!==(reviewerTier==='stronger'?'stronger':'cheap')||options.reviewer?.id!==reviewer.id||options.reviewer?.digest!==reviewer.digest)fail('optimizer_native_review_kind_unqualified');
   if(hash(options.procedure??null)!==hash(job.proposal_procedure??null)||(job.proposal_procedure&&typeof options.authorize!=='function'))fail('optimizer_native_procedure_not_admitted');
   active={kind:'review',job,unitId:options.unit_id,signal:options.signal,run:'optimizer-'+options.unit_id,events:0,authorize:options.authorize};
   try{const result=await reviewerAdapter.review(packet,{...options,mount,timeout_ms:job.inflight.timeout_ms});await refresh();return result;}
   catch(error){if(active.dispatched&&!active.quiescent)fail('optimizer_native_settlement_unknown',error.code??'Native review settlement remains unknown.',409);throw error;}
   finally{active=null;}
  },
  async evaluate(input,options){return runEvaluation('evaluate',input,options);},
  async traffic(input,options){
   const job=unit(options.unit_id),cursor=job.canary?.cursor??0,caseId=manifest.canary_ids[cursor];
   const taskId=hash({job_id:job.id,manifest_digest:job.manifest_digest,cursor,case_id:caseId}),sampled=parseInt(hash({job_id:job.id,task_id:taskId}).slice(0,8),16)%100<REVIEW_POLICY.trafficPercent;
   const candidate=job.candidates.find(c=>c.id===job.selected_candidate);
   if(job.state!=='canary'||job.inflight.stage!=='canary'||input.case_id!==caseId||input.task_id!==taskId||input.sampled!==sampled||input.target!==job.target||hash(input.baseline)!==hash(job.base_settings)||hash(input.candidate)!==hash({...job.base_settings,...candidate.diff}))fail('optimizer_native_traffic_not_admitted');
   const {task_id,...evaluation}=input;return runEvaluation('traffic',evaluation,options);
  },
  canaryReceipt(taskId,job){
   const row=j.get('optimizer-traffic',taskId),candidate=job.candidates.find(c=>c.id===job.selected_candidate),evaluation=row&&j.get('independent-evaluation',row.unit_id);
   if(!row||!row.sampled||row.job_id!==job.id||row.candidate_id!==candidate?.id||row.configuration_digest!==hash({...job.base_settings,...candidate.diff})||row.case_id!==manifest.canary_ids[row.cursor]||taskId!==hash({job_id:job.id,manifest_digest:job.manifest_digest,cursor:row.cursor,case_id:row.case_id})||!evaluation?.result||evaluation.case_id!==row.case_id||evaluation.inflight||evaluation.stage!=='canary'||hash(row.result)!==hash(evaluation.result))fail('optimizer_native_canary_receipt_unverified');
   const r=evaluation.result;
   return {id:row.unit_id,task_id:taskId,job_id:job.id,candidate_id:candidate.id,evaluator_digest:EVALUATOR_DIGEST,invariants:r.invariants,quality_delta:r.quality_candidate-r.quality_baseline,objective_gain:1-r.cost_candidate/r.cost_baseline,completed_at:row.completed_at,configuration_digest:row.configuration_digest,case_id:row.case_id,family_id:evaluator.families[row.case_id],cost_baseline:r.cost_baseline,cost_candidate:r.cost_candidate};
  },
  async close(){closed=true;await active?.runner?.close();await reviewerAdapter.close();}
 };
 return host;
}
