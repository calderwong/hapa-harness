import {exact,identifier,fail,hash} from './contract.mjs';

// Narrow consumer access to existing durable reviews and approved proposal writes.
// Session references replace arbitrary mounts; no owner body or broader grant is exposed.
export class GameRoleReview {
 constructor(rt,{game,memory,transport=null}){this.rt=rt;this.game=game;this.memory=memory;this.transport=transport;}
 session(id){
  identifier(id);const s=this.rt.j.get('game-role-session',id),r=s?.role;
  if(s?.state!=='closed'||!r||r.view.role!=='closed')fail('game_review_requires_closed_session',undefined,409);
  const current=this.rt.j.get('game-role',r.id);
  if(current?.generation!==r.generation||current.view.role!=='closed')fail('game_role_stale',undefined,409);
  if(!this.game?.admitted(r.avatar_id))fail('participant_avatar_not_admitted',undefined,403);
  return s;
 }
 binding(sessionId,reviewId){
  const s=this.session(sessionId);identifier(reviewId);
  const b=this.rt.j.get('game-role-review',reviewId);
  if(!b||b.session_id!==s.id)fail('game_review_session_mismatch',undefined,403);
  return {s,b};
 }
 async review(input){
  exact(input,['session_id','request','deadline_ms']);const s=this.session(input.session_id),r=input.request?.ref;
  if(!r||r.match_id!==s.role.view.match_id||r.seat!==s.role.seat||r.participant_id!==s.role.avatar_id||String(r.participant_revision)!==s.identity_revision)fail('game_review_session_mismatch',undefined,403);
  const call={request:input.request,deadline_ms:input.deadline_ms};this.game.checkReview(input.request);
  if(!Number.isSafeInteger(input.deadline_ms)||input.deadline_ms<1000||input.deadline_ms>120000)fail('review_deadline_invalid');
  const b={id:r.review_id,session_id:s.id,request_digest:hash(call),state:'intent'};
  this.rt.j.transaction(()=>{
   const old=this.rt.j.get('game-role-review',b.id);if(old)fail(old.session_id===b.session_id&&old.request_digest===b.request_digest?'review_duplicate':'request_conflict',undefined,409);
   this.rt.j.capacity({bytes:32768,events:0});this.rt.j.put('game-role-review',b);
  });
  // Intent survives an interruption before provider admission. Recovery reads only;
  // it never automatically repeats a possibly consumed call.
  return this.game.review(call,{compact:true,...(this.transport?{templateVariables:this.transport.templateVariables,ready:()=>this.transport.ready()}:{})});
 }
 result(input){
  exact(input,['session_id','review_id']);this.session(input.session_id);identifier(input.review_id);
  if(!this.rt.j.get('game-role-review',input.review_id))return {state:'not_admitted',result:null,memory:null,replay_allowed:false};
  const {s,b}=this.binding(input.session_id,input.review_id);
  try{const saved=this.game.result({kind:'review',request_id:b.id,request_digest:b.request_digest});const job=this.rt.j.get('game-memory','game-memory:'+hash({namespace:s.role.namespace_id,review:b.id}));return {...saved,memory:job&&job.mount_id===s.role.mount_id?this.memory.public(job):null};}
  catch(e){if(e.code==='game_request_missing')return {state:'outcome_unknown',result:null,replay_allowed:false,reason:'review_intent_without_admission_receipt'};throw e;}
 }
 cancel(input){exact(input,['session_id','review_id']);const {b}=this.binding(input.session_id,input.review_id);return this.game.cancel({request_id:b.id});}
 async retain(input){
  exact(input,['session_id','review_id']);const {s,b}=this.binding(input.session_id,input.review_id);
  if(!this.memory)fail('game_memory_unconfigured',undefined,503);
  return this.memory.admit({request_id:'role-memory:'+hash({session:s.id,review:b.id}),mount_id:s.role.mount_id,review_id:b.id,request_digest:b.request_digest});
 }
 async step(input){
  exact(input,['session_id','review_id']);const {s,b}=this.binding(input.session_id,input.review_id);
  if(!this.memory)fail('game_memory_unconfigured',undefined,503);
  const job='game-memory:'+hash({namespace:s.role.namespace_id,review:b.id});
  const current=this.rt.j.get('game-memory',job);
  if(!current||current.mount_id!==s.role.mount_id||current.review_id!==b.id)fail('game_review_memory_not_admitted',undefined,409);
  return this.memory.step({job_id:job,mount_id:s.role.mount_id});
 }
}
