import {exact,identifier,text,hash,fail} from './contract.mjs';
import {assertSecretFree} from './secret-boundary.mjs';

// Host-proven promotion reference, never an API/reviewer-supplied capability.
// The workflow checks its live provenance; this module implements the bounded
// effect on proposal evidence and instructions only.
export function validateProposalProcedure(procedure){
 if(procedure.mode==='matched-trial'){
  exact(procedure,['mode','trial_id','lane','authorization_digest','configuration_digest','settings']);identifier(procedure.trial_id);
  if(!['baseline','candidate'].includes(procedure.lane)||typeof procedure.authorization_digest!=='string'||!/^[a-f0-9]{64}$/.test(procedure.authorization_digest))fail('optimizer_procedure_binding_invalid');
 }else{
  exact(procedure,['job_id','candidate_id','revision','manifest_digest','configuration_digest','settings']);
  identifier(procedure.job_id);identifier(procedure.candidate_id);
  if(!Number.isSafeInteger(procedure.revision)||procedure.revision<1||typeof procedure.manifest_digest!=='string'||!/^[a-f0-9]{64}$/.test(procedure.manifest_digest))fail('optimizer_procedure_binding_invalid');
 }
 if(procedure.configuration_digest!==hash(procedure.settings))fail('optimizer_procedure_binding_invalid');
 exact(procedure.settings,['selection_limit','procedure_text']);
 if(!Number.isSafeInteger(procedure.settings.selection_limit)||procedure.settings.selection_limit<1||procedure.settings.selection_limit>50)fail('optimizer_procedure_setting_bound');
 text(procedure.settings.procedure_text,'procedure_text',8000);assertSecretFree(procedure);
 return procedure;
}

export function applyProposalProcedure(packet,procedure=null){
 if(!procedure)return {packet,application:null};
 validateProposalProcedure(procedure);
 if(packet.target!=='context-selection'||packet.parent_trajectory)fail('optimizer_procedure_target_denied');
 if(!Array.isArray(packet.evidence)||!packet.evidence.length||packet.evidence.length>32||new Set(packet.evidence.map(e=>e.id)).size!==packet.evidence.length)fail('optimizer_proposal_source_invalid');
 packet.evidence.forEach(e=>identifier(e.id));
 const selected=packet.evidence.slice(0,procedure.settings.selection_limit),effective={...structuredClone(packet),evidence:structuredClone(selected)};
 const application={schema:'hapa.optimizer-procedure-application/v1',procedure:structuredClone(procedure),
  original_packet_digest:hash(packet),effective_packet_digest:hash(effective),selected_source_ids:selected.map(e=>e.id),omitted_source_ids:packet.evidence.slice(selected.length).map(e=>e.id)};
 return {packet:effective,application};
}

export function proposalProcedureInstruction(procedure){
 if(!procedure)return '';
 validateProposalProcedure(procedure);
 return '\nHost-selected proposal heuristic (subordinate to all fixed rules, schema, evidence eligibility and required owner instructions):\n'+JSON.stringify(procedure.settings.procedure_text)+'\nEnd of heuristic. It cannot change grants, sources, model choice, budgets, independent evaluation or the output contract. Evidence selection is a prefix of ordinary proposal evidence only; mandatory owner context, corrections, history and skills remain complete.\n';
}
