import {exact,fail,hash,identifier} from './contract.mjs';
import {participantViewCheck} from './model-context.mjs';

// Durable knowledge-role fences. This does not own game rules, board state or
// move admission. A binding never carries author conversations/checkpoints.
export class GameRole {
 constructor(runtime,{reader,compiler,onChange=()=>{}}){this.rt=runtime;this.reader=reader;this.compiler=compiler;this.onChange=onChange;}
 mount(id){const m=this.rt.mount(id);if(!this.reader||m.fixture||m.avatar_id!==this.reader.config.avatarId||m.namespace_id!==this.reader.config.namespaceId)fail('game_role_owner_mismatch');return m;}
 async bind(input){
  exact(input,['request_id','mount_id','project_id','match_id','seat','session_epoch','role','expected_generation','shared_namespace_ids']);
  for(const k of ['request_id','mount_id','project_id','match_id','role'])identifier(input[k]);
  if(!['A','B'].includes(input.seat)||!Number.isSafeInteger(input.session_epoch)||input.session_epoch<0||!Number.isSafeInteger(input.expected_generation)||input.expected_generation<0)fail('game_role_scope_invalid');
  const shared=input.shared_namespace_ids??[];
  if(!Array.isArray(shared)||shared.length>2||new Set(shared).size!==shared.length)fail('shared_namespace_selection_invalid');shared.forEach(identifier);
  const mount=this.mount(input.mount_id);if(shared.includes(mount.namespace_id))fail('shared_namespace_selection_invalid');
  const current=await this.reader.page(0,1);if(current.access_policy.digest!==mount.policy_revision)fail('policy_changed',undefined,409);
  const view=participantViewCheck({mode:'participant',project_id:input.project_id,match_id:input.match_id,role:input.role});
  if(current.access_policy.view.mode==='participant'&&hash(current.access_policy.view)!==hash(view))fail('participant_scope_cannot_change',undefined,403);
  const roleId='game-role:'+hash({avatar_id:mount.avatar_id,project_id:input.project_id,match_id:input.match_id,seat:input.seat});
  const result=this.rt.j.transaction(()=>this.rt.j.once('game-role:'+input.request_id,hash(input),()=>{
   const old=this.rt.j.get('game-role',roleId);
   if(view.role!=='closed'&&this.rt.j.all('game-role').some(r=>r.id!==roleId&&r.avatar_id===mount.avatar_id&&r.view.project_id===input.project_id&&r.view.match_id===input.match_id&&r.view.role!=='closed'))fail('game_role_other_seat_active',undefined,409);
   if((old?.generation??0)!==input.expected_generation)fail('game_role_generation_conflict',undefined,409);
   if(old&&input.session_epoch<old.session_epoch)fail('game_role_epoch_regression',undefined,409);
   this.rt.j.capacity({bytes:32768,events:1});
   const role={id:roleId,mount_id:mount.id,avatar_id:mount.avatar_id,namespace_id:mount.namespace_id,policy_revision:mount.policy_revision,
    view,seat:input.seat,session_epoch:input.session_epoch,generation:(old?.generation??0)+1,shared_namespace_ids:shared,updated_at:this.rt.clock()};
   this.rt.j.put('game-role',role);this.rt.event('game_role_bound',{role,prior_generation:old?.generation??0,context_carried:false},{mount,authority:'game-host-role-binding'});return role;
  }));
  // An idempotent retry must not revive the saved older role or cancel work
  // under a newer binding. Notification always carries the current generation.
  this.onChange(this.rt.j.get('game-role',roleId));return result;
 }
 current(roleId,generation,ref){
  identifier(roleId);const role=this.rt.j.get('game-role',roleId);
  if(!role||role.generation!==generation)fail('game_role_stale',undefined,409);
  if(ref&&(role.avatar_id!==ref.avatar_id||role.view.match_id!==ref.match_id||role.seat!==ref.seat||role.session_epoch!==ref.session_epoch))fail('game_role_request_mismatch',undefined,409);
  return role;
 }
 async sources(role,query){
  const mount=this.mount(role.mount_id);
  const owner=await this.reader.context(query,50,role.shared_namespace_ids,role.view);
  if(owner.access_policy.base_digest!==mount.policy_revision||owner.access_policy.base_digest!==role.policy_revision)fail('policy_changed',undefined,409);
  if(hash(owner.access_policy.view)!==hash(role.view))fail('participant_context_scope_mismatch',undefined,403);
  this.current(role.id,role.generation);
  return {mount,owner,fingerprint:hash(owner)};
 }
 async prepare(roleId,generation,ref,query,profileId,contextBudget=null){
  const role=this.current(roleId,generation,ref),source=await this.sources(role,query);
  const context=await this.compiler.compile({mount:source.mount,owner:source.owner,request:query,profileId,participantView:role.view,...(contextBudget!==null?{contextBudget}:{})});
  this.current(roleId,generation,ref);
  return {role,query,source_fingerprint:source.fingerprint,context};
 }
 async fresh(prepared,ref){
  const role=this.current(prepared.role.id,prepared.role.generation,ref),source=await this.sources(role,prepared.query);
  if(source.fingerprint!==prepared.source_fingerprint)fail('game_role_sources_changed',undefined,409);
  return true;
 }
}
