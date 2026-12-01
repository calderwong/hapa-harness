import {hash} from '../../src/contract.mjs';
export function gameInput(kind='decision',rid='recovery-test'){
 if(kind==='review'){
  const evidence={events:[{id:'E-1',result:'win:A'}]};
  return {deadline_ms:1000,request:{schema:'hapa.versus.game-review-request/v1',evidence,citations:['E-1'],ref:{run_id:'run-1',match_id:'match-1',seat:'A',participant_id:'red-reaper',participant_revision:'red-v1',agent_instance_id:'agent-1',agent_config_hash:'a'.repeat(64),review_id:rid,evidence_hash:hash(evidence),verified_final_fingerprint:'b'.repeat(64),verified_result:'win:A'}}};
 }
 const view={seat:'A',tick:1},decisions=[{id:'move',subject:'Knight',options:[{key:'hold',text:'stay'}]}];
 return {deadline_ms:1000,request:{schema:'hapa.versus.decision-request/v1',view,decisions,ref:{match_id:'match-1',session_epoch:1,seat:'A',controller_binding_revision:'v1',avatar_id:'red-reaper',avatar_identity_revision:'red-v1',tick:1,phase_id:'plan',kind:'plan',request_id:rid,choice_id:null,decision_state_hash:'a'.repeat(64),input_hash:hash({view,decisions})}}};
}
export function gameOutput(kind){return kind==='review'?{strategy:'hold',outcome:'win',decisive_moments:[{ref:'E-1',note:'result'}],worked:[],failed:[],expectation_gaps:[],changes:[],axioms:[],uncertainties:[]}:{choices:[{decision:'move',option:'hold'}],remark:'hold'};}
export const config={provider:{kind:'openai-compatible',url:'http://127.0.0.1:9/v1/chat/completions',model:'fixture',max_tokens:200},avatars:['red-reaper']};
