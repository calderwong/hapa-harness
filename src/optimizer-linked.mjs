import {exact,hash,fail,identifier} from './contract.mjs';

export const LINKED_OBJECTIVE='optimizer_wall_ms_per_independently_accepted_proposal';
const cohorts=['proposal_ids','offline_ids','shadow_ids','holdout_ids','canary_ids'];
const digest=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);

// These declarations come from the independently configured host, never a
// proposal or API input. Legacy manifests lack freshness evidence and stay held.
export function validateLinkedBinding({parent,parentManifest,manifest,reviewer,trajectoryDigest}){
 const link=manifest.linked;
 if(!link)fail('optimizer_fresh_linked_cohort_unqualified',undefined,503);
 exact(link,['parent_job_id','parent_manifest_digest','parent_trajectory_digest','objective','resource_limits_digest']);
 if(link.parent_job_id!==parent.id||link.parent_manifest_digest!==parent.manifest_digest||link.parent_trajectory_digest!==trajectoryDigest||hash(parentManifest)!==parent.manifest_digest)fail('optimizer_linked_parent_changed');
 if(link.objective!==LINKED_OBJECTIVE||link.resource_limits_digest!==parentManifest.policy_digest||manifest.policy_digest!==parentManifest.policy_digest||manifest.grants_digest!==parentManifest.grants_digest||manifest.integration!==parentManifest.integration)fail('optimizer_linked_authority_changed');
 if(!digest(manifest.oracle_contract_digest)||manifest.oracle_contract_digest!==parentManifest.oracle_contract_digest)fail('optimizer_linked_oracle_changed');
 if(reviewer.tier!=='stronger'||reviewer.id===parent.reviewer.id||reviewer.digest===parent.reviewer.digest||reviewer.stronger_than!==parent.reviewer.digest)fail('optimizer_parent_unqualified');
 if(manifest.dataset_digest===parentManifest.dataset_digest)fail('optimizer_linked_dataset_reused');
 const previousIds=new Set(cohorts.flatMap(k=>parentManifest[k]??[])),nextIds=cohorts.flatMap(k=>manifest[k]??[]);
 const fingerprints=m=>{
  const ids=cohorts.flatMap(k=>m[k]??[]),values=m.task_fingerprints;
  if(!values||Object.keys(values).length!==ids.length||ids.some(id=>!digest(values[id]))||new Set(Object.values(values)).size!==ids.length)fail('optimizer_linked_task_fingerprints_required');
  return new Set(Object.values(values));
 };
 const previousTasks=fingerprints(parentManifest);fingerprints(manifest);
 const previousFamilies=new Set(Object.values(parentManifest.case_families??{}));
 if(previousFamilies.size===0||!manifest.case_families||nextIds.some(id=>!manifest.case_families[id]))fail('optimizer_linked_families_required');
 if(nextIds.some(id=>previousIds.has(id)||previousTasks.has(manifest.task_fingerprints[id])||previousFamilies.has(manifest.case_families[id])))fail('optimizer_linked_cohort_overlap');
 return hash(link);
}

// M25 is optimizer work per accepted proposal, not ordinary task latency.
// The evaluator must count failed/abstaining attempts in total work. Per-case
// totals stay finite even for zero yield; the cohort reducer owns division.
export function assertLinkedObservation(result,manifest){
 const metric=result.usage?.linked;
 if(!metric)fail('optimizer_linked_measurement_required');
 exact(metric,['objective','oracle_contract_digest','baseline','candidate']);
 if(metric.objective!==LINKED_OBJECTIVE||!digest(metric.oracle_contract_digest)||metric.oracle_contract_digest!==manifest.oracle_contract_digest)fail('optimizer_linked_metric_changed');
 const allReceipts=new Set();
 for(const lane of ['baseline','candidate']){
  const m=metric[lane];exact(m,['attempted_proposals','accepted_proposals','total_optimizer_ms','acceptance_receipt_ids']);
  if(!Number.isSafeInteger(m.attempted_proposals)||m.attempted_proposals<1||m.attempted_proposals>50||!Number.isSafeInteger(m.accepted_proposals)||m.accepted_proposals<0||m.accepted_proposals>m.attempted_proposals||!Number.isFinite(m.total_optimizer_ms)||m.total_optimizer_ms<=0||!Array.isArray(m.acceptance_receipt_ids)||m.acceptance_receipt_ids.length!==m.accepted_proposals)fail('optimizer_linked_metric_unqualified');
  for(const id of m.acceptance_receipt_ids){identifier(id);if(allReceipts.has(id))fail('optimizer_linked_acceptance_receipt_reused');allReceipts.add(id);}
  if(!Number.isFinite(result['cost_'+lane])||Math.abs(result['cost_'+lane]-m.total_optimizer_ms)>1e-9)fail('optimizer_linked_cost_mismatch');
 }
 return metric;
}

// Bootstrap matched whole families. M25 compares aggregate optimizer work per
// accepted proposal, not the median task latency or an average of case ratios.
export function pairedLinkedInterval(rows,{minimumFamilies=5,replicates=2000,seed='fixed-linked-family-bootstrap-v1'}={}){
 if(!Array.isArray(rows)||!rows.length||!Number.isInteger(minimumFamilies)||minimumFamilies<2||!Number.isInteger(replicates)||replicates<100||replicates>10000)fail('optimizer_linked_statistics_input');
 const groups=new Map(),receipts=new Set(),oracle=rows[0].measurement?.oracle_contract_digest;
 for(const r of rows){identifier(r.family_id);const m=r.measurement;assertLinkedObservation({cost_baseline:m?.baseline?.total_optimizer_ms,cost_candidate:m?.candidate?.total_optimizer_ms,usage:{linked:m}},{oracle_contract_digest:oracle});
  for(const lane of ['baseline','candidate'])for(const id of m[lane].acceptance_receipt_ids){if(receipts.has(id))fail('optimizer_linked_acceptance_receipt_reused');receipts.add(id);}
  const list=groups.get(r.family_id)??[];list.push(r);groups.set(r.family_id,list);
 }
 const total=pairs=>Object.fromEntries(['baseline','candidate'].map(lane=>{
  const accepted=pairs.reduce((n,r)=>n+r.measurement[lane].accepted_proposals,0),ms=pairs.reduce((n,r)=>n+r.measurement[lane].total_optimizer_ms,0);
  return [lane,{accepted_proposals:accepted,attempted_proposals:pairs.reduce((n,r)=>n+r.measurement[lane].attempted_proposals,0),total_optimizer_ms:ms,wall_ms_per_accepted_proposal:accepted?ms/accepted:null}];
 }));
 const gain=t=>t.baseline.accepted_proposals&&t.candidate.accepted_proposals?1-t.candidate.wall_ms_per_accepted_proposal/t.baseline.wall_ms_per_accepted_proposal:null;
 const totals=total(rows),families=[...groups.values()],result={objective:LINKED_OBJECTIVE,n:rows.length,families:families.length,...totals,relative_gain:gain(totals),low:null,high:null,qualified:false};
 if(result.relative_gain===null)return {...result,reason:'zero_accepted_proposal_denominator'};
 if(families.length<minimumFamilies)return {...result,reason:'insufficient_independent_families'};
 let state=parseInt(hash(seed).slice(0,8),16)||1;const random=()=>{state^=state<<13;state^=state>>>17;state^=state<<5;return (state>>>0)/4294967296;};
 const samples=[];for(let i=0;i<replicates;i++){const pairs=[];for(let j=0;j<families.length;j++)pairs.push(...families[Math.floor(random()*families.length)]);const g=gain(total(pairs));if(g===null)return {...result,reason:'bootstrap_zero_accepted_denominator'};samples.push(g);}samples.sort((a,b)=>a-b);
 return {...result,qualified:true,low:samples[Math.floor(replicates*0.025)],high:samples[Math.ceil(replicates*0.975)-1],replicates,seed,method:'95% percentile matched-family bootstrap of aggregate optimizer wall time per accepted proposal'};
}
