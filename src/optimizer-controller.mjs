import {exact,hash,fail} from './contract.mjs';

export const SCHEDULE_POLICY=Object.freeze({version:1,substantiveTurns:3,idleMs:120000,debounceMs:60000,strongerTurns:5,
 foregroundWindowMs:60000,foregroundDutyMs:6000,scanBatch:64,signalLimit:4096,tickMs:1000});
const activeStates=new Set(['queued','reviewing','offline','shadow','acceptance','canary']);
const acknowledgments=/^(?:ok(?:ay)?|yes|no|thanks?(?: you)?|got it|understood|ack(?:nowledged)?|continue|sounds good|great|cool|sure|ping|status)[.!?\s]*$/iu;
export function substantive(text){return typeof text==='string'&&text.trim().length>0&&!acknowledgments.test(text.trim());}
// Host composition opts in. API callers and reviewer text cannot enable scheduling,
// submit evidence, choose an off-peak window, or reset consumed daily allowances.
export class OptimizerController {
 constructor(workflow,{config=null,clock=Date.now,foreground=()=>false}={}){
  this.w=workflow;this.j=workflow.j;this.clock=clock;this.foreground=foreground;this.config=config;this.closed=false;this.running=null;this.nextTick=0;this.reason=null;this.fault=this.j.get('review-controller','state')?.fault??null;
  if(config){exact(config,['enabled','timezone','off_peak_start_minute','off_peak_end_minute']);
   if(typeof config.enabled!=='boolean'||typeof config.timezone!=='string'||!Number.isInteger(config.off_peak_start_minute)||!Number.isInteger(config.off_peak_end_minute)||config.off_peak_start_minute<0||config.off_peak_start_minute>=1440||config.off_peak_end_minute<0||config.off_peak_end_minute>=1440||config.off_peak_start_minute===config.off_peak_end_minute)fail('optimizer_schedule_invalid');
   try{this.calendar=new Intl.DateTimeFormat('en-CA',{timeZone:config.timezone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});}catch{fail('optimizer_timezone_invalid');}
  }
  this.enabled=Boolean(config?.enabled&&workflow.host);
  if(this.enabled){this.j.transaction(()=>{
   for(const a of this.j.all('review-controller-attempt'))if(a.state==='intent'){
    const job=this.j.all('review-job').find(j=>j.admission_request_id===a.request_id);
    this.j.capacity({bytes:8192,events:0,control:true});this.j.put('review-controller-attempt',{...a,state:job?'admitted':'held',job_id:job?.id??null,reason:job?'recovered_durable_admission':'interrupted_admission_not_replayed'});
   }
  });}
 }
 status(){return {enabled:this.enabled,configured:Boolean(this.config),policy:SCHEDULE_POLICY,window:this.config??null,
  state:this.closed?'closed':!this.enabled?'disabled':this.running?'running':this.reason||this.fault?'parked':'ready',reason:this.fault??this.reason??(!this.w.host?'qualified_host_unavailable':!this.config?.enabled?'host_schedule_not_enabled':null),
  attempts:this.j.all('review-controller-attempt'),accounting:this.accounting()};}
 noteForeground(){if(!this.w.host||this.closed)return;this.j.transaction(()=>{const s=this.j.get('review-controller','state')??{id:'state',cursor:0};this.j.capacity({bytes:8192,events:0,control:true});this.j.put('review-controller',{...s,last_foreground_at:this.clock()});});}
 accounting(){const rows=this.j.all('review-unit-account');return {units:rows.length,settled:rows.filter(x=>x.state==='settled').length,unknown:rows.filter(x=>x.state!=='settled').length,
  wall_ms:rows.reduce((n,x)=>n+(x.elapsed_ms??0),0),unknown_usage_units:rows.filter(x=>x.usage==null).length,
  model_cost:'not inferred from wall time; unreported provider usage remains unknown',amortized_cost_per_accepted_task:null};}
 calendarState(){if(!this.calendar)return null;const parts=Object.fromEntries(this.calendar.formatToParts(this.clock()).map(p=>[p.type,p.value]));
  const minute=Number(parts.hour)*60+Number(parts.minute),start=this.config.off_peak_start_minute,end=this.config.off_peak_end_minute;
  return {day:parts.year+'-'+parts.month+'-'+parts.day,offPeak:start<end?minute>=start&&minute<end:minute>=start||minute<end};}
 // Conservative wall occupancy upper-bounds GPU duty. An uncertain host never
 // ages out merely because the client transport or supervisor disappeared.
 unitBudget(requestedMs){
  const now=this.clock(),rows=this.j.all('review-unit-account');
  if(rows.some(r=>r.state!=='settled'))return {allowed:false,reason:'optimizer_call_settlement_unknown'};
  const last=this.j.get('review-controller','state')?.last_foreground_at;
  if(this.foreground())return {allowed:false,reason:'foreground_waiting'};
  if(last==null||now-last>=SCHEDULE_POLICY.foregroundWindowMs)return {allowed:true,timeout_ms:requestedMs};
  const used=rows.reduce((n,r)=>n+Math.max(0,Math.min(now,r.finished_at)-Math.max(now-60000,r.started_at)),0);
  const remaining=Math.floor(SCHEDULE_POLICY.foregroundDutyMs-used);
  if(remaining<1)return {allowed:false,reason:'foreground_gpu_duty_reserved'};
  return {allowed:true,timeout_ms:Math.min(requestedMs,remaining)};
 }
 scan(){
  const state=this.j.get('review-controller','state')??{id:'state',cursor:0,last_foreground_at:null};const events=this.j.events(state.cursor,SCHEDULE_POLICY.scanBatch);
  if(!events.length&&!this.foreground())return;
  this.j.transaction(()=>{
   this.j.capacity({bytes:262144,events:0});
   for(const event of events){
    const p=event.payload,turnId=event.provenance.turn_id,turn=turnId?this.j.get('chat-turn',turnId):null;
    const input=['conversation_admitted','native_steer_intent','native_resume_admitted'].includes(event.type)?p.text??p.instruction:null;
    const failure=event.type==='conversation_settled'&&['failed','outcome-unknown'].includes(p.state);
    if(turn&&(substantive(input)||failure)&&p.origin!=='optimizer'&&!event.type.startsWith('optimizer_')){
     const mount=this.w.rt.mount(turn.mount_id),key=hash({avatar:mount.avatar_id,namespace:mount.namespace_id});
     if(this.j.all('review-trigger-signal').length>=SCHEDULE_POLICY.signalLimit)fail('optimizer_signal_capacity');
     this.j.put('review-trigger-signal',{id:event.id,avatar_key:key,mount_id:mount.id,sequence:event.sequence,at:event.recorded_at,kind:failure?'failure':'substantive',source_event_id:event.id});
    }
    state.cursor=event.sequence;
   }
   if(this.foreground())state.last_foreground_at=this.clock();this.j.put('review-controller',state);
  });
 }
 tick(){
  if(this.closed||!this.enabled||this.running||this.fault||this.clock()<this.nextTick)return;
  this.nextTick=this.clock()+SCHEDULE_POLICY.tickMs;
  this.running=this.run().catch(e=>{this.fault=e.code??'optimizer_controller_failed';this.reason=this.fault;try{this.j.transaction(()=>{const state=this.j.get('review-controller','state')??{id:'state',cursor:0};this.j.capacity({bytes:8192,events:0,control:true});this.j.put('review-controller',{...state,fault:this.fault});});}catch{/* Preserve the in-memory hold even when the control reserve is unavailable. */}}).finally(()=>{this.running=null;});return this.running;
 }
 async run(){
  this.scan();if(this.foreground()){this.w.foreground();this.reason='foreground_waiting';return;}
  if(this.w.busy){this.reason='optimizer_busy';return;}
  const attempts=this.j.all('review-controller-attempt'),jobs=this.j.all('review-job');
  if(attempts.some(a=>a.state==='held')){this.reason='interrupted_controller_admission';return;}
  const active=jobs.find(j=>activeStates.has(j.state)||j.interrupted_unit);
  if(active){
   if(!attempts.some(a=>a.job_id===active.id)){this.reason='manual_job_owns_capacity';return;}
   if(active.interrupted_unit){this.reason='optimizer_call_settlement_unknown';return;}
   const result=await this.w.step({job_id:active.id});this.reason=result.parked_reason??(result.state==='canary'?'awaiting_independent_canary':null);return;
  }
  const signals=this.j.all('review-trigger-signal'),calendar=this.calendarState();
  for(const key of [...new Set(signals.map(s=>s.avatar_key))]){
   const all=signals.filter(s=>s.avatar_key===key),prior=attempts.filter(a=>a.avatar_key===key),latest=all.at(-1);
   if(prior.some(a=>this.clock()-a.at<SCHEDULE_POLICY.debounceMs))continue;
   const cheap=all.filter(s=>s.sequence>Math.max(0,...prior.filter(a=>a.kind==='cheap').map(a=>a.sequence))),strong=all.filter(s=>s.sequence>Math.max(0,...prior.filter(a=>a.kind==='stronger').map(a=>a.sequence)));
   const stronger=calendar.offPeak&&!attempts.some(a=>a.kind==='stronger'&&a.day===calendar.day)&&
    (strong.filter(s=>s.kind==='substantive').length>=5||strong.some(s=>s.kind==='failure'));
   const ordinary=cheap.some(s=>s.kind==='substantive')&&(cheap.filter(s=>s.kind==='substantive').length>=3||this.clock()-latest.at>=120000);
   if(!stronger&&!ordinary)continue;
   const linked=stronger?this.w.binding('optimizer-selection').host?.admission:null;
   if(linked&&(linked.target!=='optimizer-selection'||linked.mount_id!==latest.mount_id||linked.review_kind!=='stronger'||!linked.parent_job_id)){this.reason='optimizer_linked_admission_unqualified';return;}
   const target=linked?'optimizer-selection':'context-selection',parent_job_id=linked?.parent_job_id;
   const kind=stronger?'stronger':'cheap',request_id='scheduled-review:'+hash({key,kind,target,parent_job_id,sequence:latest.sequence,day:stronger?calendar.day:null}),attempt={id:request_id,request_id,avatar_key:key,mount_id:latest.mount_id,target,...(parent_job_id?{parent_job_id}:{}),sequence:latest.sequence,kind,day:calendar.day,at:this.clock(),state:'intent'};
   // Persist once before admission. Recovery reconciles an already committed
   // job by request ID; an uncertain pre-admission attempt is held, never replayed.
   this.j.transaction(()=>{this.j.capacity({bytes:16384,events:0});this.j.put('review-controller-attempt',attempt);});
   try{await this.w.refresh(target);const job=this.w.admit({request_id,mount_id:latest.mount_id,target,review_kind:kind,...(parent_job_id?{parent_job_id}:{})});
    this.j.transaction(()=>this.j.put('review-controller-attempt',{...attempt,state:'admitted',job_id:job.id}));this.reason=null;
   }catch(e){this.j.transaction(()=>this.j.put('review-controller-attempt',{...attempt,state:'rejected',reason:e.code??'optimizer_admission_failed'}));this.reason=e.code??'optimizer_admission_failed';}
   return;
  }
  this.reason='awaiting_substantive_evidence_or_window';
 }
 async close(){this.closed=true;this.w.foreground();await this.running;}
}
