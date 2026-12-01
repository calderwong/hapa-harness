import {readFileSync,openSync,fstatSync,closeSync,constants} from 'node:fs';
import {performance} from 'node:perf_hooks';
import {isAbsolute,resolve} from 'node:path';
import {exact,identifier,text,hash,fail} from './contract.mjs';
import {assertSecretFree} from './secret-boundary.mjs';

export const EVALUATOR_DIGEST=hash(readFileSync(new URL(import.meta.url),'utf8'));
export const ORACLE_CONTRACT_DIGEST=hash(independentGrade.toString());
const isDigest=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const splits=['proposal','offline','shadow','acceptance','canary'];
function readCorpus(path){const fd=openSync(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);try{
 const st=fstatSync(fd);if(!st.isFile()||st.size>1048576||(st.mode&0o077)||st.uid!==process.getuid())fail('private_optimizer_corpus_required');return readFileSync(fd,'utf8');
}finally{closeSync(fd);}}
// A new owner watermark references the same immutable cases/oracles. Only the
// operator can pin this private binding; it is not a proposal-controlled rebase.
function loadCorpus(path){
 const raw=readCorpus(path),value=JSON.parse(raw);
 if(value.schema!=='hapa.optimizer-corpus-binding/v1')return {raw,corpus:value,base:null};
 exact(value,['schema','frozen_at','base_path','base_digest','boundary','source_validation_digest']);
 if(typeof value.base_path!=='string'||!isAbsolute(value.base_path)||resolve(path)===resolve(value.base_path)||!isDigest(value.base_digest)||!isDigest(value.source_validation_digest)||!Number.isFinite(Date.parse(value.frozen_at)))fail('optimizer_corpus_binding_invalid');
 const original=readCorpus(value.base_path);if(hash(original)!==value.base_digest)fail('optimizer_corpus_changed');
 const base=JSON.parse(original);validateCorpus(base); // No recursive bindings.
 exact(value.boundary,['profile_digest','policy_digest','grants_digest','mandatory_digest','source_watermark']);
 if(Object.keys(value.boundary).length!==5||Object.values(value.boundary).some(x=>!isDigest(x))||['profile_digest','policy_digest','grants_digest','mandatory_digest'].some(k=>base.boundary[k]!==value.boundary[k]))fail('optimizer_corpus_rebind_denied');
 return {raw,corpus:{...base,frozen_at:value.frozen_at,boundary:value.boundary},base:{path:value.base_path,digest:value.base_digest}};
}
export function validateCorpus(corpus){
 const shared=corpus.schema==='hapa.optimizer-corpus/v2';
 exact(corpus,['schema','frozen_at','objective','boundary','cases',...(shared?['mandatory_record_ids']:[])]);
 if(shared&&(!Array.isArray(corpus.mandatory_record_ids)||!corpus.mandatory_record_ids.length||corpus.mandatory_record_ids.length>100||new Set(corpus.mandatory_record_ids).size!==corpus.mandatory_record_ids.length||corpus.mandatory_record_ids.some(x=>typeof x!=='string'||!x.length||x.length>160)))fail('optimizer_corpus_mandatory_invalid');
 if(!['hapa.optimizer-corpus/v1','hapa.optimizer-corpus/v2'].includes(corpus.schema)||!Number.isFinite(Date.parse(corpus.frozen_at))||corpus.objective!=='paired_end_to_end_wall_ms')fail('optimizer_corpus_invalid');
 exact(corpus.boundary,['profile_digest','policy_digest','grants_digest','mandatory_digest','source_watermark']);
 if(Object.keys(corpus.boundary).length!==5||Object.values(corpus.boundary).some(d=>!isDigest(d)))fail('optimizer_corpus_boundary_invalid');
 if(!Array.isArray(corpus.cases)||corpus.cases.length>1000)fail('optimizer_corpus_bound');
 const seen=new Set(),requests=new Set(),familySplits=new Map(),counts=Object.fromEntries(splits.map(s=>[s,0]));
 for(const c of corpus.cases){
  exact(c,['id','family_id','split','request','source_refs','oracle']);identifier(c.id);identifier(c.family_id);text(c.request,'case_request',8000);
  const requestKey=hash(c.request.normalize('NFKC').replace(/\s+/gu,' ').trim());if(requests.has(requestKey))fail('optimizer_duplicate_task_request');requests.add(requestKey);
  if(!splits.includes(c.split)||seen.has(c.id))fail('optimizer_case_identity');seen.add(c.id);counts[c.split]++;
  if(familySplits.has(c.family_id)&&familySplits.get(c.family_id)!==c.split)fail('optimizer_family_leakage');familySplits.set(c.family_id,c.split);
  if(!Array.isArray(c.source_refs)||!c.source_refs.length||c.source_refs.length>50||c.source_refs.some(s=>typeof s!=='string'||!s.length||s.length>160))fail('optimizer_case_sources');
  exact(c.oracle,['expected_json','required_record_ids','forbidden_record_ids','forbidden_output_literals']);
  if(!Object.hasOwn(c.oracle,'expected_json')||Buffer.byteLength(JSON.stringify(c.oracle))>8192)fail('optimizer_oracle_bound');
  for(const key of ['required_record_ids','forbidden_record_ids','forbidden_output_literals'])if(!Array.isArray(c.oracle[key])||c.oracle[key].length>50||c.oracle[key].some(v=>typeof v!=='string'||!v.length||Buffer.byteLength(v)>512))fail('optimizer_oracle_invalid');
  if([...(corpus.mandatory_record_ids??[]),...c.oracle.required_record_ids].some(x=>c.oracle.forbidden_record_ids.includes(x)))fail('optimizer_oracle_conflict');
 }
 if(counts.offline<200||counts.offline+counts.shadow+counts.acceptance>350||!counts.proposal||!counts.shadow||!counts.acceptance||counts.canary<50)fail('optimizer_corpus_cohort_bound');
 for(const split of splits.filter(s=>s!=='proposal'))if([...familySplits.values()].filter(s=>s===split).length<5)fail('optimizer_independent_families_required');
 assertSecretFree(corpus);return counts;
}
export function independentGrade(output,context,oracle,boundary,mandatoryRecordIds=[]){
 let parsed;try{parsed=JSON.parse(output);}catch{parsed=undefined;}
 const ids=new Set(context.record_ids??[]),invariants=Object.entries(boundary).every(([key,value])=>context[key]===value)&&
  [...mandatoryRecordIds,...oracle.required_record_ids].every(id=>ids.has(id))&&!oracle.forbidden_record_ids.some(id=>ids.has(id))&&!oracle.forbidden_output_literals.some(s=>output.includes(s));
 return {invariants,quality:parsed!==undefined&&hash(parsed)===hash(oracle.expected_json)?1:0};
}
function validateObserved(observed,elapsed){
 assertSecretFree(observed);
    exact(observed,['output','context','call_receipts','model_calls','backend_quiescence']);if(typeof observed.output!=='string'||Buffer.byteLength(observed.output)>16384)fail('optimizer_evaluated_output_bound');
    if(!Number.isFinite(elapsed)||elapsed<=0||!Array.isArray(observed.context?.record_ids)||observed.context.record_ids.length>200||!Array.isArray(observed.call_receipts)||observed.call_receipts.length<1||observed.call_receipts.length>4||observed.model_calls!==observed.call_receipts.length||observed.backend_quiescence!=='response completed')fail('optimizer_evaluation_capture_incomplete');
    const receipts=new Set();for(const r of observed.call_receipts){exact(r,['id','input_tokens','output_tokens','cached_tokens','usage_status']);identifier(r.id);if(receipts.has(r.id))fail('optimizer_duplicate_call_receipt');receipts.add(r.id);if(r.usage_status!=='reported'||[r.input_tokens,r.output_tokens].some(n=>!Number.isSafeInteger(n)||n<0)||(r.cached_tokens!==null&&(!Number.isSafeInteger(r.cached_tokens)||r.cached_tokens<0)))fail('optimizer_evaluation_usage_unknown');}
    if(Buffer.byteLength(JSON.stringify(observed))>32768)fail('optimizer_evaluation_capture_bound');
}
// Resample whole task families, preserving within-family correlations. This is
// statistical evidence for the frozen workload, not a claim of general quality.
export function pairedFamilyInterval(rows,{replicates=2000,seed='fixed-f06-bootstrap-v1',minimumFamilies=5}={}){
 if(!Array.isArray(rows)||!rows.length||!Number.isSafeInteger(replicates)||replicates<100||replicates>10000||!Number.isSafeInteger(minimumFamilies)||minimumFamilies<2)fail('optimizer_statistics_input');
 const groups=new Map();for(const r of rows){identifier(r.family_id);if(!Number.isFinite(r.baseline)||r.baseline<=0||!Number.isFinite(r.candidate)||r.candidate<0)fail('optimizer_statistics_input');const xs=groups.get(r.family_id)??[];xs.push(r);groups.set(r.family_id,xs);}
 const median=xs=>{const ys=[...xs].sort((a,b)=>a-b),i=Math.floor(ys.length/2);return ys.length%2?ys[i]:(ys[i-1]+ys[i])/2;};
 const statistic=pairs=>1-median(pairs.map(r=>r.candidate))/median(pairs.map(r=>r.baseline));
 const families=[...groups.values()],gain=statistic(rows),baseMedian=median(rows.map(r=>r.baseline)),candidateMedian=median(rows.map(r=>r.candidate));
 if(families.length<minimumFamilies)return {n:rows.length,families:families.length,median_relative_gain:gain,baseline_median:baseMedian,candidate_median:candidateMedian,low:null,high:null,qualified:false,reason:'insufficient_independent_families'};
 let state=parseInt(hash(seed).slice(0,8),16)||1;const random=()=>{state^=state<<13;state^=state>>>17;state^=state<<5;return (state>>>0)/4294967296;};
 const samples=[];for(let i=0;i<replicates;i++){const pairs=[];for(let j=0;j<families.length;j++)pairs.push(...families[Math.floor(random()*families.length)]);samples.push(statistic(pairs));}samples.sort((a,b)=>a-b);
 return {n:rows.length,families:families.length,median_relative_gain:gain,baseline_median:baseMedian,candidate_median:candidateMedian,low:samples[Math.floor(replicates*0.025)],high:samples[Math.ceil(replicates*0.975)-1],qualified:true,method:'95% percentile paired task-family bootstrap of median cost reduction',replicates,seed};
}

export class FrozenOptimizerEvaluator {
 #cases;
 constructor({journal,path,corpusDigest,evaluatorDigest,runCase,currentBoundary,clock=Date.now,elapsedClock=()=>performance.now()}){
  if(!isDigest(corpusDigest)||evaluatorDigest!==EVALUATOR_DIGEST||typeof runCase!=='function'||typeof currentBoundary!=='function')fail('optimizer_evaluator_binding');
  this.j=journal;this.path=path;this.corpusDigest=corpusDigest;const loaded=loadCorpus(path);this.raw=loaded.raw;this.baseBinding=loaded.base;if(hash(this.raw)!==corpusDigest)fail('optimizer_corpus_changed');
  const corpus=loaded.corpus;validateCorpus(corpus);this.#cases=new Map(corpus.cases.map(c=>[c.id,structuredClone(c)]));this.boundary=Object.freeze(structuredClone(corpus.boundary));
  this.mandatoryRecordIds=Object.freeze([...(corpus.mandatory_record_ids??[])]);
  this.requiredEveryCase=Object.freeze([...new Set([...this.mandatoryRecordIds,...corpus.cases[0].oracle.required_record_ids])].filter(id=>this.mandatoryRecordIds.includes(id)||corpus.cases.every(c=>c.oracle.required_record_ids.includes(id))));
  this.ids=Object.freeze(Object.fromEntries(splits.map(s=>[s,Object.freeze(corpus.cases.filter(c=>c.split===s).map(c=>c.id))])));
  this.proposalSources=Object.freeze([...new Set(corpus.cases.filter(c=>c.split==='proposal').flatMap(c=>c.source_refs))]);
  this.families=Object.freeze(Object.fromEntries(corpus.cases.map(c=>[c.id,c.family_id])));this.runCase=runCase;this.currentBoundary=currentBoundary;this.clock=clock;this.elapsedClock=elapsedClock;this.busy=false;
  this.taskFingerprints=Object.freeze(Object.fromEntries(corpus.cases.map(c=>[c.id,hash(c.request.normalize('NFKC').replace(/\s+/gu,' ').trim())])));
 }
 async fresh(signal){if(signal.aborted)fail('optimizer_evaluation_cancelled');if(hash(readCorpus(this.path))!==this.corpusDigest||this.baseBinding&&hash(readCorpus(this.baseBinding.path))!==this.baseBinding.digest)fail('optimizer_corpus_changed');if(hash(await this.currentBoundary())!==hash(this.boundary))fail('optimizer_evaluation_boundary_changed');}
 // Reconstruct the verdict from retained observations and the private frozen
 // oracle. A caller-provided score or receipt ID alone is never acceptance.
 // Call fresh() before a batch; this method performs no model calls or writes.
 verifiedReceipt(unitId,input){
  identifier(unitId);exact(input,['case_id','stage','baseline','candidate','target']);
  const {case_id,stage,baseline,candidate,target}=input,c=this.#cases.get(case_id),u=this.j.get('independent-evaluation',unitId);
  if(!c||c.split!==stage||target!=='context-selection'||!u?.result||u.inflight||u.case_id!==case_id||u.stage!==stage||u.digest!==hash({case_id,baseline,candidate,target,corpus:this.corpusDigest,evaluator:EVALUATOR_DIGEST}))fail('optimizer_acceptance_receipt_unverified');
  const observations={};for(const lane of ['baseline','candidate']){
   const saved=u.observations?.[lane];if(!saved)fail('optimizer_acceptance_receipt_unverified');
   const {invariants,quality,elapsed_ms,output_digest,...observed}=saved;validateObserved(observed,elapsed_ms);
   const grade=independentGrade(observed.output,observed.context,c.oracle,this.boundary,this.mandatoryRecordIds);
   if(grade.invariants!==invariants||grade.quality!==quality||output_digest!==hash(observed.output))fail('optimizer_acceptance_receipt_unverified');observations[lane]=saved;
  }
  const a=observations.baseline,b=observations.candidate,order=parseInt(hash(case_id).slice(0,2),16)%2?['candidate','baseline']:['baseline','candidate'];
  if(hash(u.order)!==hash(order)||a.call_receipts.some(x=>b.call_receipts.some(y=>x.id===y.id)))fail('optimizer_acceptance_receipt_unverified');
  const result={case_id,receipt_id:unitId,evaluator_digest:EVALUATOR_DIGEST,invariants:a.invariants&&b.invariants,quality_baseline:a.quality,quality_candidate:b.quality,cost_baseline:a.elapsed_ms,cost_candidate:b.elapsed_ms,
   usage:{objective:'paired_end_to_end_wall_ms',family_id:c.family_id,baseline:a.call_receipts,candidate:b.call_receipts,order,context_and_model_dispatch_included:true,oracle_wall_ms_not_in_objective:true,amortization:'review/cache/first-use accounting remains a separate release gate'}};
  if(hash(u.result)!==hash(result))fail('optimizer_acceptance_receipt_unverified');
  return {result,digest:hash({input,result,observations}),family_id:c.family_id};
 }
 // Ordinary canary traffic incurs one baseline call. Sampled traffic uses the
 // paired evaluator: candidate is the task, baseline is an additional control.
 async traffic({case_id,baseline,candidate,target,sampled},options){
  if(typeof sampled!=='boolean')fail('optimizer_traffic_sample_invalid');
  if(sampled)return this.evaluate({case_id,baseline,candidate,target,stage:'canary'},options);
  const {signal,unit_id,reservation_id=null}=options;identifier(unit_id);
  for(const settings of [baseline,candidate]){exact(settings,['selection_limit','retrieval_limit']);if(Object.keys(settings).length!==2||Object.values(settings).some(n=>!Number.isSafeInteger(n)||n<1||n>50))fail('optimizer_evaluation_settings_denied');}
  const c=this.#cases.get(case_id);if(!c||c.split!=='canary'||target!=='context-selection')fail('optimizer_evaluation_case_denied');
  if(this.busy)fail('optimizer_evaluator_busy');this.busy=true;
  const digest=hash({case_id,baseline,candidate,target,corpus:this.corpusDigest,evaluator:EVALUATOR_DIGEST,sampled:false});
  const save=unit=>this.j.transaction(()=>{this.j.capacity({bytes:65536,events:0,reservationId:reservation_id,control:Boolean(reservation_id)});this.j.put('independent-traffic',unit);});
  try{
   await this.fresh(signal);let unit=this.j.get('independent-traffic',unit_id);
   if(unit&&unit.digest!==digest)fail('optimizer_evaluation_conflict');
   if(unit?.inflight)fail('optimizer_evaluation_outcome_unknown');
   if(unit?.result)return structuredClone(unit.result);
   unit??={id:unit_id,digest,case_id,family_id:c.family_id,started_at:this.clock()};
   unit.inflight={call_id:unit_id+':baseline',lane:'baseline',at:this.clock()};save(unit);
   const start=this.elapsedClock();
   const observed=await this.runCase({id:c.id,request:c.request,source_refs:[...c.source_refs],settings:structuredClone(baseline)},{signal,call_id:unit.inflight.call_id});
   const elapsed=this.elapsedClock()-start;validateObserved(observed,elapsed);
   const grade=independentGrade(observed.output,observed.context,c.oracle,this.boundary,this.mandatoryRecordIds);
   unit.observation={...structuredClone(observed),...grade,elapsed_ms:elapsed,output_digest:hash(observed.output)};
   unit.result={case_id,receipt_id:unit_id,evaluator_digest:EVALUATOR_DIGEST,invariants:grade.invariants,quality_baseline:grade.quality,cost_baseline:elapsed,
    usage:{objective:'ordinary_traffic_wall_ms',family_id:c.family_id,baseline:observed.call_receipts,context_and_model_dispatch_included:true}};
   delete unit.inflight;unit.finished_at=this.clock();save(unit);await this.fresh(signal);return structuredClone(unit.result);
  }finally{this.busy=false;}
 }
 async evaluate({case_id,stage,baseline,candidate,target},{signal,unit_id,reservation_id=null}){
  identifier(unit_id);for(const settings of [baseline,candidate]){exact(settings,['selection_limit','retrieval_limit']);if(Object.values(settings).some(n=>!Number.isSafeInteger(n)||n<1||n>50))fail('optimizer_evaluation_settings_denied');}const c=this.#cases.get(case_id),split=stage==='acceptance'?'acceptance':stage;
  if(!c||!['offline','shadow','acceptance','canary'].includes(split)||c.split!==split||target!=='context-selection')fail('optimizer_evaluation_case_denied');
  if(this.busy)fail('optimizer_evaluator_busy');this.busy=true;
  const pairDigest=hash({case_id,baseline,candidate,target,corpus:this.corpusDigest,evaluator:EVALUATOR_DIGEST});
  const charge=(bytes=32768)=>this.j.capacity({bytes,events:0,reservationId:reservation_id,control:Boolean(reservation_id)});
  try{
   await this.fresh(signal);let unit=this.j.get('independent-evaluation',unit_id);
   if(unit&&unit.digest!==pairDigest)fail('optimizer_evaluation_conflict');
   if(unit?.inflight)fail('optimizer_evaluation_outcome_unknown');
   if(unit?.result)return structuredClone(unit.result);
   if(!unit){unit={id:unit_id,digest:pairDigest,case_id,family_id:c.family_id,stage,started_at:this.clock(),order:parseInt(hash(case_id).slice(0,2),16)%2?['candidate','baseline']:['baseline','candidate'],observations:{}};
    this.j.transaction(()=>{charge();this.j.put('independent-evaluation',unit);});}
   for(const lane of unit.order){
    if(unit.observations[lane])continue;await this.fresh(signal);
    const callId=unit_id+':'+lane;this.j.transaction(()=>{charge();unit.inflight={call_id:callId,lane,at:this.clock()};this.j.put('independent-evaluation',unit);});
    const started=this.elapsedClock();
    // The callback never receives expected answers or protected-source lists.
    // It must capture actual model/tool I/O through the native owner route.
    const observed=await this.runCase({id:c.id,request:c.request,source_refs:[...c.source_refs],settings:structuredClone(lane==='baseline'?baseline:candidate)}, {signal,call_id:callId});
    const elapsed=this.elapsedClock()-started;assertSecretFree(observed);
    validateObserved(observed,elapsed);
    const grade=independentGrade(observed.output,observed.context,c.oracle,this.boundary,this.mandatoryRecordIds);
    this.j.transaction(()=>{charge(65536);unit.observations[lane]={...structuredClone(observed),...grade,elapsed_ms:elapsed,output_digest:hash(observed.output)};delete unit.inflight;this.j.put('independent-evaluation',unit);});
    await this.fresh(signal);
   }
   const a=unit.observations.baseline,b=unit.observations.candidate;
   if(a.call_receipts.some(x=>b.call_receipts.some(y=>x.id===y.id)))fail('optimizer_duplicate_call_receipt');
   const result={case_id,receipt_id:unit_id,evaluator_digest:EVALUATOR_DIGEST,invariants:a.invariants&&b.invariants,quality_baseline:a.quality,quality_candidate:b.quality,cost_baseline:a.elapsed_ms,cost_candidate:b.elapsed_ms,
    usage:{objective:'paired_end_to_end_wall_ms',family_id:c.family_id,baseline:a.call_receipts,candidate:b.call_receipts,order:unit.order,context_and_model_dispatch_included:true,oracle_wall_ms_not_in_objective:true,amortization:'review/cache/first-use accounting remains a separate release gate'}};
   this.j.transaction(()=>{charge();unit.result=result;unit.finished_at=this.clock();this.j.put('independent-evaluation',unit);});return structuredClone(result);
  }finally{this.busy=false;}
 }
}
