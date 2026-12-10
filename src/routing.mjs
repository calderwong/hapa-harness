import {fail,hash} from './contract.mjs';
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
 if(typeof profile!=='string'||!Object.hasOwn(config.profiles,profile))fail('route_profile_unavailable','The selected local route is not configured; no substitute was dispatched.',503);
 return {schema:ROUTING_POLICY.schema,policy_digest:hash(ROUTING_POLICY),mode,intent,profile_id:profile,reason,router_model_calls:0,maximum_profile_dispatches:1,fast_final_eligible:false,qualification:ROUTING_POLICY.qualification,authority:'unchanged host grants; route adds no tools or export'};
}
