import {canonical,hash,fail,text,identifier} from './contract.mjs';
// Semantic source packs only. No canonical writes and no inference/KV state.
export function compileContext({mount,owner,policy,request,correction=null,commitments=[],tasks=[],memories=[],maxTokens=8192,countTokens,profile}){
 if(!owner||owner.status!=='available')fail('owner_unavailable','Cannot compile absent owner data as an empty namespace.',503);
 if(mount.avatar_id!==owner.avatar_id||!owner.revision||!owner.watermark)fail('owner_binding_mismatch');
 if(policy.revision!==mount.policy_revision)fail('policy_changed','Rebind against current policy.',409);
 if(typeof countTokens!=='function')fail('tokenizer_required');text(request,'request');if(correction!==null)text(correction,'correction');
 const pack={schema:'hapa.context-pack.v0_2',avatar_id:mount.avatar_id,actor_instance:mount.actor_instance,owner_namespace:owner.namespace_id,owner_revision:owner.revision,watermark:owner.watermark,policy_revision:policy.revision,role:policy.role??null,profile_revision:profile.revision,persona:owner.persona,request,correction,commitments,tasks,memories:[],omissions:[]};
 const measure=()=>countTokens(canonical(pack));
 if(!Number.isSafeInteger(maxTokens)||maxTokens<1||maxTokens>131072)fail('invalid_context_budget');
 if(measure()>maxTokens)fail('mandatory_context_overflow','Exact request, corrections, commitments and policy do not fit.');
 const permitted=memories.filter(m=>{
  // Apply current visibility before ranking or text serialization. Do not reveal excluded IDs.
  return m.trust_domain===policy.trust_domain&&!policy.excluded_ids.includes(m.id)&&(!m.roles||m.roles.includes(policy.role))&&(!m.private||m.owner_avatar_id===mount.avatar_id);
 });
 const seen=new Set();let omitted=0;
 for(const m of permitted){identifier(m.id);if(seen.has(m.id))continue;seen.add(m.id);
  if(!m.owner_avatar_id||!m.author||!m.classification||!m.revision||!m.source_refs?.length||!m.digest)fail('source_provenance_incomplete');
  const entry={id:m.id,owner_avatar_id:m.owner_avatar_id,author:m.author,classification:m.classification,revision:m.revision,digest:m.digest,source_refs:m.source_refs,text:m.text,perspective:m.owner_avatar_id===mount.avatar_id?'owned-record':'another-avatars-account'};
  pack.memories.push(entry);if(measure()+32>maxTokens){pack.memories.pop();omitted++;}
 }
 if(omitted)pack.omissions.push({reason:'context_budget',count:omitted});
 if(measure()>maxTokens)fail('context_envelope_overflow');
 return {pack,digest:hash(pack),tokens:measure(),budget:maxTokens,dependencies:pack.memories.map(m=>({id:m.id,revision:m.revision,digest:m.digest})),cache_fingerprint:hash({avatar:mount.avatar_id,role:policy.role,policy:policy.revision,source:owner.watermark,weights:profile.weights,tokenizer:profile.tokenizer,template:profile.template,tools:profile.tools,runtime:profile.runtime,pack:hash(pack)})};
}
export function promoteContext(journal,{targetId,expectedRevision,candidate,currentWatermark,currentPolicy}){
 return journal.transaction(()=>{const current=journal.get('context',targetId);if((current?.revision??0)!==expectedRevision||candidate.pack.watermark!==currentWatermark||candidate.pack.policy_revision!==currentPolicy)fail('context_revision_conflict',undefined,409);return journal.put('context',{id:targetId,revision:expectedRevision+1,previous:current?.digest??null,...candidate});});
}
