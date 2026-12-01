import {exact,fail,hash,identifier,id} from './contract.mjs';

// Narrow consumer attachment. The game page receives identity/role metadata,
// never the author's mount pack, grant, canonical source bodies or token.
export class GameRoleSession {
 constructor(rt,{reader,game,roles}){this.rt=rt;this.reader=reader;this.game=game;this.roles=roles;}
 configured(){return Boolean(this.reader&&this.game&&this.roles);}
 async open(input){
  exact(input,['request_id','avatar_id','match_id','seat','session_epoch','role']);
  for(const k of ['request_id','avatar_id','match_id'])identifier(input[k]);
  if(!['A','B'].includes(input.seat)||!Number.isSafeInteger(input.session_epoch)||input.session_epoch<0)fail('game_role_scope_invalid');
  if(!this.configured()||input.avatar_id!==this.reader.config.avatarId||!this.game.admitted(input.avatar_id))fail('game_role_session_unavailable',undefined,503);
  const knowledgeRole=input.role??'opponent';if(!['coach','opponent'].includes(knowledgeRole))fail('game_role_scope_invalid');
  const digest=hash(input),saved=this.rt.j.get('game-role-session',input.request_id);
  if(saved?.state==='closed')fail('game_role_session_closed',undefined,409);
  if(saved){if(saved.request_digest!==digest)fail('request_conflict',undefined,409);this.roles.current(saved.role.id,saved.role.generation);return saved;}
  const {identity,memory}=await this.reader.mount(input.avatar_id);
  if(memory.access_policy.view.mode!=='author')fail('game_role_session_requires_author_mount',undefined,403);
  const roleId='game-role:'+hash({avatar_id:input.avatar_id,project_id:'hapa-versus',match_id:input.match_id,seat:input.seat});
  const result=this.rt.j.transaction(()=>{
   // close() may have left a tombstone while the owner read was pending.
   const now=this.rt.j.get('game-role-session',input.request_id);
   if(now?.state==='closed')fail('game_role_session_closed',undefined,409);
   if(now){if(now.request_digest!==digest)fail('request_conflict',undefined,409);return now;}
   const prior=this.rt.j.get('game-role',roleId);if(prior&&prior.view.role!=='closed')fail('game_role_generation_conflict',undefined,409);
   if(this.rt.j.all('game-role').some(r=>r.avatar_id===input.avatar_id&&r.view.project_id==='hapa-versus'&&r.view.match_id===input.match_id&&r.view.role!=='closed'))fail('game_role_other_seat_active',undefined,409);
   if(prior&&input.session_epoch<prior.session_epoch)fail('game_role_epoch_regression',undefined,409);
   const mount={id:id('mount'),avatar_id:input.avatar_id,actor_instance:id('actor'),namespace_id:memory.namespace.namespace_id,fixture:false,identity_status:'exact-owner-index',policy_revision:memory.access_policy.digest,memory_status:'available',owner_revision:memory.owner_revision,source_watermark:memory.source_watermark,identity,pack_digest:hash({identity,memory}),source_dependencies:memory.records.map(r=>({id:r.record_id,sequence:r.sequence,digest:r.digest})),integration:this.reader.config.integration};
   const role={id:roleId,mount_id:mount.id,avatar_id:mount.avatar_id,namespace_id:mount.namespace_id,policy_revision:mount.policy_revision,view:{mode:'participant',project_id:'hapa-versus',match_id:input.match_id,role:knowledgeRole},seat:input.seat,session_epoch:input.session_epoch,generation:(prior?.generation??0)+1,shared_namespace_ids:[],updated_at:this.rt.clock()};
   const session={id:input.request_id,state:'open',request_digest:digest,role,identity_revision:String(identity.revision??'unknown')};
   if(Buffer.byteLength(JSON.stringify({mount,role,session}))>32768)fail('game_role_session_metadata_bound');
   this.rt.j.capacity({bytes:131072,events:1});this.rt.j.put('mount',mount);this.rt.j.put('game-role',role);this.rt.j.put('game-role-session',session);
   this.rt.event('game_role_session_opened',{session,source_bodies_copied:false},{mount,authority:'game-host-role-session'});return session;
  });
  this.roles.onChange(result.role);return result;
 }
 close(input){
  exact(input,['request_id','session_id']);identifier(input.request_id);identifier(input.session_id);
  const result=this.rt.j.transaction(()=>this.rt.j.once('game-role-close:'+input.request_id,hash(input),()=>{
   const saved=this.rt.j.get('game-role-session',input.session_id);
   if(saved?.state==='closed')return saved;
   this.rt.j.capacity({bytes:131072,events:1});
   const current=saved?.role&&this.rt.j.get('game-role',saved.role.id);
   // Do not replace a newer role established outside this consumer session.
   const role=current&&saved?.role&&current.generation===saved.role.generation?{...current,generation:current.generation+1,view:{...current.view,role:'closed'},updated_at:this.rt.clock()}:null;
   if(role)this.rt.j.put('game-role',role);
   const closed={...(saved??{id:input.session_id,request_digest:null}),state:'closed',role:role??saved?.role??null};this.rt.j.put('game-role-session',closed);
   const mount=saved?.role?this.rt.mount(saved.role.mount_id):null;
   this.rt.event('game_role_session_closed',{session_id:input.session_id,role_id:role?.id??null,generation:role?.generation??null,pending_open_fenced:!saved},{...(mount?{mount}:{}),authority:'game-host-role-session'});return closed;
  }));
  if(result.role)this.roles.onChange(this.rt.j.get('game-role',result.role.id));return result;
 }
}
