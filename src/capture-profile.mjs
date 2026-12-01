import {hash} from './contract.mjs';

export const NATIVE_CAPTURE_PROFILE=Object.freeze({
 schema:'hapa.capture-profile/v1',adapter:'pi:0.80.2',mode:'limited',full_audit:false,
 available:['native_session','model_request','transport_dispatch','transport_complete','transport_denied','message_end','tool_execution_start','tool_execution_end','tool_intent','tool_effect_prepared','tool_effect_published','tool_receipt','source_read','wire_base_chunk','wire_base','native_resume','capture_exclusion','native_result'],
 host_owned:['user messages and controls in conversation journal','effective context chunks in host journal','canonical synchronization receipts'],
 opaque:['backend internal work after transport cancellation','provider I/O unavailable after interruption','native checkpoint spans before adapter attachment'],
 excluded:['transport credentials and private bindings','recognized credential-bearing payloads','owner-policy excluded context','partial model token deltas'],
 hidden_reasoning:'not required or reconstructed',
 large_input:'bounded canonical chunks and manifest; exact digest references for already captured context',
 failures:'per-run counts; terminal publication or cleanup failure in capture-hold receipt',
 qualification:'Available event classes describe access, not proof that every attempted execution was captured.'
});
export const NATIVE_CAPTURE_PROFILE_DIGEST=hash(NATIVE_CAPTURE_PROFILE);

// Metadata only; event payloads and arbitrary error strings never enter this map.
export function captureLedger(){
 const captured={},failed={},exclusions={};
 const eventKey=type=>NATIVE_CAPTURE_PROFILE.available.includes(type)?type:'other';
 const add=(map,key)=>{map[key]=(map[key]??0)+1;};
 return {
  captured(type){add(captured,eventKey(type));},
  failed(type,reason){add(failed,eventKey(type)+':'+(['event_bound','payload_bound','credential_excluded','content_scan_failed','emitter_failed'].includes(reason)?reason:'emitter_failed'));},
  excluded(reason){add(exclusions,['credential_output_excluded','native_response_bound'].includes(reason)?reason:'other');},
  snapshot(){return {schema:'hapa.capture-completeness/v1',profile_digest:NATIVE_CAPTURE_PROFILE_DIGEST,mode:'limited',full_audit:false,scope:'this attempt before native_result publication; parent attempts retain separate evidence',captured:{...captured},failures:{...failed},exclusions:{...exclusions},terminal_publication:'separate native_result event; failure held in capture-hold receipt',opaque:NATIVE_CAPTURE_PROFILE.opaque};}
 };
}
