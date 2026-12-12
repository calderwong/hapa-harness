import {readFileSync} from 'node:fs';
import {exact,fail,hash} from './contract.mjs';
import {MemoryPressure,pressureSnapshot} from './memory-pressure.mjs';

const manifest=JSON.parse(readFileSync(new URL('../profiles/local.json',import.meta.url),'utf8'));
// Fixed fictional reports, with distinct native units and UTC reset windows.
// An observation expires after a minute, or sooner at the reported reset.
// Checking, switching and returning never refreshes the supplied observation.
const allowanceFixtures=new Map([
 ['demo-orbit',{unit:'requests',window_minutes:60,limit:20,remaining:7}],
 ['demo-tide',{unit:'tokens',window_minutes:1440,limit:8000,remaining:3200}]
]);
const epochMs=value=>Number.isSafeInteger(value)&&value>=0&&value<=8640000000000000;
export function providerAllowance(input,now=Date.now()){
 exact(input,['provider_id','observed_at']);
 const provider_id=input.provider_id,report=allowanceFixtures.get(provider_id);
 if(!Object.hasOwn(input,'provider_id')||!report)fail('allowance_demo_provider_required');
 const observed_at=Object.hasOwn(input,'observed_at')?input.observed_at:null;
 if(!epochMs(now)||(observed_at!==null&&(!epochMs(observed_at)||observed_at===8640000000000000)))
  fail('allowance_timestamp_invalid');
 const {unit,window_minutes}=report;
 const snapshot={schema:'hapa.provider-allowance/v1',synthetic:true,provider_id,unit,window_minutes,
  observed_at,age_ms:null,reset_at:null,expires_at:null,status:'unknown',reason:'not_observed',
  stale:true,limit:null,remaining:null,automatic_refresh:false,dispatch_authority:false};
 if(observed_at===null)return snapshot;
 if(observed_at>now)return {...snapshot,reason:'future_observation'};
 const windowMs=window_minutes*60000;
 const reset_at=(Math.floor(observed_at/windowMs)+1)*windowMs;
 const expires_at=Math.min(reset_at,observed_at+60000);
 const timed={...snapshot,age_ms:now-observed_at,reset_at,expires_at};
 if(now>=expires_at)return {...timed,status:'expired',reason:now>=reset_at?'window_reset':'observation_expired'};
 return {...timed,status:'current',reason:null,stale:false,limit:report.limit,remaining:report.remaining};
}

const boundedNumber=v=>Number.isFinite(v)&&v>=0?v:null;
const list=v=>Array.isArray(v)&&v.length<=128?v:null;
const unknown=reason=>({residency:'unknown',reason,context_limit:null,queue:null,memory:null});
function observation(profile,body,status){
 const backend=profile.runtime.backend;
 if(backend==='Hapa MLX Qwen4'){
  if(body.model!==profile.served_id||body.revision!==profile.revision||
     body.runtime_commit!==profile.runtime.mlx_lm_commit||body.verified!==true||
     body.loaded!==true||body.context_window!==profile.context_window)throw Error('model_status_identity_mismatch');
  return {residency:'loaded',reason:null,context_limit:body.context_window,
   revision:profile.revision,runtime_commit:profile.runtime.mlx_lm_commit,
   queue:null,memory:{peak_device_allocated_bytes:boundedNumber(body.peak_memory_bytes),scope:'MLX process peak'}};
 }
 if(backend==='official custom MLX-LM'){
  if(body.ok!==true||body.model!==profile.served_id||typeof body.loaded!=='boolean')throw Error('model_status_schema');
  return {residency:body.loaded?'loaded':'not_loaded',reason:null,context_limit:null,queue:null,memory:{peak_device_allocated_bytes:boundedNumber(body.peak_memory_bytes),scope:'backend process peak; not current model residency'},cache:{retained_bytes:boundedNumber(body.prompt_cache?.retained_bytes),entries:boundedNumber(body.prompt_cache?.entries),exact_prefix_hit:null},runtime_version:typeof body.mlx==='string'?body.mlx.slice(0,40):null,accelerator_available:typeof body.metal==='boolean'?body.metal:null};
 }
 if(backend==='oMLX'){
  const models=list(body.models);if(!models)throw Error('model_status_schema');const matches=models.filter(m=>m.id===profile.served_id);if(matches.length>1)throw Error('model_status_ambiguous');const m=matches[0];
  if(m&&(typeof m.loaded!=='boolean'||typeof m.is_loading!=='boolean'))throw Error('model_status_schema');
  return {residency:!m?'not_listed':m.is_loading?'loading':m.loaded?'loaded':'not_loaded',reason:null,context_limit:boundedNumber(m?.max_context_window),queue:status?.status==='ok'?{scope:'entire backend, not this model',active:boundedNumber(status.active_requests),waiting:boundedNumber(status.waiting_requests)}:null,memory:{model_allocation_bytes:boundedNumber(m?.actual_size),backend_model_allocation_bytes:boundedNumber(body.current_model_memory),backend_ceiling_bytes:boundedNumber(body.final_ceiling),scope:'owner allocation report; not total system RAM'},runtime_version:typeof status?.version==='string'?status.version.slice(0,40):null};
 }
 if(backend==='LM Studio MLX'){
  const models=list(body.models);if(!models||models.some(m=>!list(m.loaded_instances)))throw Error('model_status_schema');
  const instances=models.flatMap(m=>m.loaded_instances.filter(i=>i.id===profile.served_id).map(i=>({m,i})));if(instances.length>1)throw Error('model_status_ambiguous');const match=instances[0];
  if(match&&profile.runtime.virtual_model&&match.m.key!==profile.runtime.virtual_model)throw Error('model_status_identity_mismatch');
  return {residency:match?'loaded':'not_loaded',reason:null,context_limit:boundedNumber(match?.i.config?.context_length),parallel_capacity:boundedNumber(match?.i.config?.parallel),queue:null,memory:null,source_key_verified:match&&profile.runtime.virtual_model?true:null};
 }
 return unknown('unsupported_status_contract');
}

// Explicit read only. Serial HTTP reads plus one owned pressure-query child; no model load, polling,
// credentials, remote origin, inference, retry or fallback. Last bounded snapshot
// is ephemeral and never treated as dispatch authority or latency qualification.
export class ModelStatus {
 constructor(profiles,{fetchImpl=fetch,now=Date.now,pressure=new MemoryPressure({now})}={}){
  this.profiles=Object.values(profiles??{});if(this.profiles.length>8)fail('model_status_profile_bound');
  this.fetch=fetchImpl;this.now=now;this.pressure=pressure;this.pending=null;this.last=null;this.closed=false;
  for(const p of this.profiles){const u=new URL(p.baseUrl);if(u.protocol!=='http:'||u.hostname!=='127.0.0.1'||u.username||u.password||u.pathname!=='/v1'||u.search||u.hash)fail('native_loopback_profile_required');if(!manifest.profiles.some(m=>m.id===p.id&&m.served_id===p.modelId))fail('native_profile_binding_mismatch');}
 }
 snapshot(){
  const optional_profiles=manifest.profiles.filter(p=>p.manual_only).map(p=>({
   id:p.id,repository:p.repository,revision:p.revision,manual_only:true,
   configured:this.profiles.some(binding=>binding.id===p.id),
   capabilities:{...p.capabilities},capability_scope:'Manual text conversation only'
  }));
  return {schema:'hapa.model-status/v1',optional_profiles,observed_at:this.last?.observed_at??null,age_ms:this.last?Math.max(0,this.now()-this.last.observed_at):null,stale:!this.last||this.now()-this.last.observed_at>=10000,refreshing:Boolean(this.pending),configured:this.profiles.length>0,profiles:this.last?.profiles??this.profiles.map(p=>({profile_id:p.id,...unknown('not_observed')})),qualification:'Residency observation only; F01/F02/F03 and foreground capacity unqualified',system_memory_pressure:pressureSnapshot(this.last?.pressure,this.now()),automatic_load:false,automatic_refresh:false};
 }
 async refresh(){
  if(this.closed)fail('model_status_closed',undefined,503);if(this.pending)return this.pending;
  if(this.last&&this.now()-this.last.observed_at<10000)return this.snapshot();
  this.controller=new AbortController();this.pending=this.read().then(()=>({...this.snapshot(),refreshing:false}));try{return await this.pending;}finally{this.pending=null;}
 }
 async read(){
  const observedAt=this.now(),controller=this.controller,total=setTimeout(()=>controller.abort(),8000),cache=new Map();
  const get=async url=>{
   if(cache.has(url))return cache.get(url);
   const job=(async()=>{let timer;const requestController=new AbortController(),abort=()=>requestController.abort();controller.signal.addEventListener('abort',abort,{once:true});if(controller.signal.aborted)abort();
    try{timer=setTimeout(abort,1500);const response=await this.fetch(url,{method:'GET',redirect:'error',signal:requestController.signal,headers:{Accept:'application/json'}});if(!response.ok){await response.body?.cancel();throw Error('model_status_http_'+response.status);}if(Number(response.headers.get('content-length'))>65536){await response.body?.cancel();throw Error('model_status_response_bound');}
     let bytes=0;const chunks=[];for await(const chunk of response.body){bytes+=chunk.length;if(bytes>65536)throw Error('model_status_response_bound');chunks.push(chunk);}let body;try{body=JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{throw Error('model_status_schema');}if(!body||typeof body!=='object'||Array.isArray(body))throw Error('model_status_schema');return body;
    }catch(error){if(requestController.signal.aborted)throw Error('model_status_timeout');throw error;}finally{clearTimeout(timer);controller.signal.removeEventListener('abort',abort);}
   })();cache.set(url,job);return job;
  };
  const rows=[];try{const pressure=await this.pressure.read({signal:controller.signal});for(const binding of this.profiles){
   const profile=manifest.profiles.find(p=>p.id===binding.id),origin=new URL(binding.baseUrl).origin,backend=profile.runtime.backend;let value;
   try{
    if(controller.signal.aborted)throw Error('model_status_timeout');
    if(backend==='official custom MLX-LM'||backend==='Hapa MLX Qwen4')value=observation(profile,await get(origin+'/health'));
    else if(backend==='oMLX'){const body=await get(origin+'/v1/models/status');let status=null;try{status=await get(origin+'/api/status');}catch{}value=observation(profile,body,status);}
    else if(backend==='LM Studio MLX')value=observation(profile,await get(origin+'/api/v1/models'));
    else value=unknown('unsupported_status_contract');
   }catch(error){value=unknown(/^model_status_(?:timeout|schema|ambiguous|identity_mismatch|response_bound|http_\d{3})$/.test(error.message)?error.message:'model_status_unavailable');}
   rows.push({profile_id:profile.id,profile_digest:hash(profile),served_id:profile.served_id,backend,configured_context_window:binding.contextWindow,prepared_context_budget:profile.context_budget,...value,context_compatible:value.context_limit===null?null:value.context_limit>=binding.contextWindow,ready_for_latency_claim:false});
  }this.last={observed_at:observedAt,profiles:rows,pressure};}finally{clearTimeout(total);}
 }
 async close(){this.closed=true;this.controller?.abort();await this.pending;await this.pressure.close();}
}
