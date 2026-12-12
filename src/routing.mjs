import {exact,fail,hash,identifier,text} from './contract.mjs';
export const ROUTING_POLICY=Object.freeze({schema:'hapa.direct-route/v1',version:1,automatic_fast_final:false,router_model_calls:0,profile_dispatches:1,missing_route:'refuse; no fallback',qualification:'experimental; F01/F05 and quality calibration not passed'});
export function routeTurn({input,kind,config}){
 let profile,reason,intent=input.intent??null,mode;
 if(intent!==null&&!['conversation','retrieval','deep_reasoning'].includes(intent))fail('route_intent_invalid');
 if(kind==='worker'){profile=config.worker?.profile_id;reason='explicit native file-task operation';intent='file_task';mode='direct-worker';}
 else if(input.profile_id&&input.profile_id!=='auto'){profile=input.profile_id;reason='explicit operator profile selection';intent??='conversation';mode='explicit-profile';}
 else{
  if(!config.routing)fail('automatic_route_unconfigured','Automatic routing requires an explicit local host binding.',503);
  intent??=/^\s*(?:analy[sz]e|reason\s+(?:carefully|through|about)|prove|derive|design\s+(?:a|an|the))\b/i.test(input.text)?'deep_reasoning':'conversation';
  profile=intent==='deep_reasoning'?config.routing.deep_profile:intent==='retrieval'?(config.routing.retrieval_profile??config.routing.default_profile):config.routing.default_profile;
  reason=intent==='deep_reasoning'?'direct deeper reasoning; no preliminary model chain':intent==='retrieval'?'direct source-backed retrieval context':'conservative conversation route; fast-final calibration unavailable';mode='automatic';
 }
 if(!profile||!Object.hasOwn(config.profiles,profile)||!config.profiles[profile])fail('route_profile_unavailable','The selected local route is not configured; no substitute was dispatched.',503);
 return {schema:ROUTING_POLICY.schema,policy_digest:hash(ROUTING_POLICY),mode,intent,profile_id:profile,reason,router_model_calls:0,maximum_profile_dispatches:1,fast_final_eligible:false,qualification:ROUTING_POLICY.qualification,authority:'unchanged host grants; route adds no tools or export'};
}

// This is a projection of the chat router. Never mount, compile a prompt,
// refresh a backend or reserve work just to explain a possible route.
export function previewRoute(input,config,status){
 exact(input,['text','profile_id','intent']);
 text(input.text,'text',8000);
 if(input.profile_id!==undefined)identifier(input.profile_id);
 if(!config)fail('native_conversation_unavailable','No local conversation binding.',503);
 const route=routeTurn({input,kind:'chat',config});
 const selected=config.profiles[route.profile_id];
 const snapshot=status?.snapshot();
 const row=snapshot?.profiles.find(p=>p.profile_id===route.profile_id);
 const matched=row?.served_id===selected.modelId&&row?.configured_context_window===selected.contextWindow;
 const timed=matched&&Number.isSafeInteger(snapshot?.observed_at)&&Number.isSafeInteger(snapshot.age_ms)&&
   snapshot.age_ms>=0&&snapshot.observed_at<=Date.now();
 const fresh=timed&&!snapshot.stale&&snapshot.age_ms<10000;
 const pressure=snapshot?.system_memory_pressure;
 const level=fresh&&pressure?.stale===false&&['normal','warning','critical'].includes(pressure.level)?pressure.level:'unknown';
 return {schema:'hapa.route-preview/v1',route,context_tokens:selected.contextWindow,max_output_tokens:selected.maxTokens,
  draft_bytes:Buffer.byteLength(input.text),prompt_tokens:null,estimated_cost:null,estimated_latency_ms:null,
  observation:{status:fresh?'current':timed?'stale':'unknown',observed_at:timed?snapshot.observed_at:null,
   age_ms:timed?snapshot.age_ms:null,expires_at:fresh?snapshot.observed_at+10000:null,
   residency:fresh?row.residency:'unknown',context_compatible:fresh?row.context_compatible??null:null,
   allocation_bytes:fresh?row.memory?.model_allocation_bytes??null:null,pressure:level,
   pressure_expires_at:level==='unknown'?null:pressure.observed_at+10000},
  dispatch_authority:false,probes:0,model_calls:0};
}
