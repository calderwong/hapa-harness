import {OwnerCommandTransport} from './capture-owner.mjs';
import {exact,fail,hash,identifier} from './contract.mjs';
import {assertSecretFree} from './secret-boundary.mjs';

// Separate explicit write binding. The ordinary AvatarOwner remains read-only.
export class GameMemoryOwner extends OwnerCommandTransport {
 constructor(path){super(path,{commands:['mount','lookup','append'],contract:'hapa.avatar-memory/v1',configKeys:['avatarId']});identifier(this.config.avatarId);}
}

// A cited post-game review is a generated proposal, never automatic fact/canon.
// Each step is explicit; source commitment precedes the separate memory append.
export class GameMemory {
 constructor(runtime,{reader,writer,capture,game}){this.rt=runtime;this.j=runtime.j;this.reader=reader;this.writer=writer;this.capture=capture;this.game=game;this.busy=false;}
 status(){return {configured:Boolean(this.writer&&this.reader&&this.capture&&this.game),classification:'generated_proposal',automatic:false,canonical_owner:'hapa-second-brain',source_and_memory_commitments:'separate',jobs:this.j.all('game-memory').map(r=>this.public(r))};}
 async access(mountId){
  if(!this.writer||!this.reader||!this.capture||!this.game)fail('game_memory_unconfigured',undefined,503);
  const m=this.rt.mount(mountId),w=this.writer.config,r=this.reader.config,c=this.capture.owner.config;
  if(m.fixture||m.avatar_id!==w.avatarId||m.avatar_id!==r.avatarId||m.namespace_id!==w.namespaceId||m.namespace_id!==r.namespaceId||m.namespace_id!==c.namespaceId)fail('game_memory_owner_mismatch',undefined,403);
  const page=await this.reader.page(0,1);if(page.access_policy.digest!==m.policy_revision)fail('policy_changed',undefined,409);
  return m;
 }
 async locked(fn){if(this.busy)fail('game_memory_busy',undefined,503);this.busy=true;try{return await fn();}finally{this.busy=false;}}
 async admit(input){return this.locked(async()=>{
  exact(input,['request_id','mount_id','review_id','request_digest']);identifier(input.request_id);identifier(input.review_id);
  const mount=await this.access(input.mount_id),saved=this.game.result({kind:'review',request_id:input.review_id,request_digest:input.request_digest});
  if(saved.state!=='completed'||saved.result?.receipt.outcome!=='review')fail('game_review_not_completed',undefined,409);
  const result=saved.result;if(result.receipt.participant_id!==mount.avatar_id)fail('game_memory_participant_mismatch',undefined,403);
  assertSecretFree(result);
  const jobId=`game-memory:${hash({namespace:mount.namespace_id,review:input.review_id})}`;
  return this.j.transaction(()=>this.j.once(input.request_id,hash({operation:'game-memory',input}),()=>{
   const old=this.j.get('game-memory',jobId);
   if(old){if(old.result_digest!==saved.result_digest)fail('request_conflict',undefined,409);return this.public(old);}
   this.j.reserve(jobId,{bytes:2097152,events:4});this.j.capacity({reservationId:jobId,bytes:262144,events:1});
   const sequence=this.rt.event('game_review_memory_source',{review:result.review,receipt:result.receipt,classification:'generated_proposal',match_result:'host-supplied; not independently verified by Harness',proposal_digest:saved.result_digest},{mount,authority:`owner-policy:${mount.policy_revision}`,native:{author_kind:'model',worker:'participant-game:http/v1',profile:`participant-game:${result.receipt.provider.model}`,profile_digest:result.receipt.provider.digest}});
   const event=this.j.events(sequence-1,1)[0];
   const job={id:jobId,mount_id:mount.id,namespace_id:mount.namespace_id,avatar_id:mount.avatar_id,review_id:input.review_id,match_id:result.receipt.match_id,
    request_digest:input.request_digest,result_digest:saved.result_digest,source_event_id:event.id,source_event_sha256:hash(this.j.db.prepare('SELECT body FROM events WHERE id=?').get(event.id).body),state:'pending_source'};
   this.j.put('game-memory',job);return this.public(job);
  }));
 });}
 public(job){const {result,prepared,...out}=job;return {...out,classification:'generated_proposal',subscriber_acknowledgment:'not_dispatched'};}
 async step(input){return this.locked(async()=>{
  exact(input,['job_id','mount_id']);identifier(input.job_id);
  let job=this.j.get('game-memory',input.job_id);if(!job)fail('game_memory_missing',undefined,404);
  const mount=await this.access(input.mount_id??job.mount_id);
  if(mount.avatar_id!==job.avatar_id||mount.namespace_id!==job.namespace_id)fail('game_memory_owner_mismatch',undefined,403);
  if(mount.id!==job.mount_id)this.j.transaction(()=>{this.j.capacity({events:0,bytes:32768,control:true});job={...job,mount_id:mount.id};this.j.put('game-memory',job);});
  // Recheck the admitted participant/capsule policy before any read or effect.
  const saved=this.game.result({kind:'review',request_id:job.review_id,request_digest:job.request_digest});
  if(saved.result_digest!==job.result_digest)fail('game_result_integrity',undefined,409);
  if(job.state==='committed')return this.public(job);
  const source=this.j.db.prepare('SELECT state,receipt FROM outbox WHERE event_id=?').get(job.source_event_id);
  if(source?.state!=='acknowledged'){
   const sync=await this.capture.step();return {...this.public(job),source_sync:sync};
  }
  const sourceReceipt=JSON.parse(source.receipt);
  if(sourceReceipt.source_commitment!=='committed'||sourceReceipt.namespace_id!==job.namespace_id||sourceReceipt.event_sha256!==job.source_event_sha256||sourceReceipt.operation_id!==job.source_event_id)fail('game_memory_source_mismatch',undefined,409);
  const operation_id=job.id;
  const found=await this.writer.call('lookup',{namespace_id:job.namespace_id,operation_id});
  if(found.status==='committed')return this.commit(job,found.record,sourceReceipt);
  if(found.status!=='not_found')fail('game_memory_lookup_unresolved',undefined,503);
  if(job.state==='held')return this.public(job);
  if(!job.prepared){
   const current=await this.writer.call('mount',{namespace_id:job.namespace_id,after_sequence:0,limit:1});
   if(current.namespace.owner_avatar_id!==job.avatar_id)fail('game_memory_owner_mismatch',undefined,403);
   const receipt=saved.result.receipt;
   const prepared={namespace_id:job.namespace_id,operation_id,expected_sequence:current.owner_revision.sequence,expected_digest:current.owner_revision.digest,
    record_id:job.id,change_type:'append',classification:'generated_proposal',content:{kind:'post-match-review',match_id:job.match_id,review:saved.result.review,
     producing_model:receipt.provider,review_receipt:receipt,claim_status:'Model interpretation of host-supplied evidence; no independent fact or canon acceptance.',
     source_commitment:{event_id:job.source_event_id,sequence:sourceReceipt.sequence,digest:sourceReceipt.digest}},
    sources:[{owner:'hapa-second-brain',contract:'hapa.harness-capture/v1',namespace_id:job.namespace_id,id:job.source_event_id,revision:String(sourceReceipt.sequence),digest:sourceReceipt.digest}],
    reason:'Explicit source-linked post-match review retention; not automatic canon promotion.',related_records:[],
    visibility:{shared:true,excluded_avatar_ids:[],project_id:'hapa-versus',match_id:job.match_id,allowed_roles:['post-match']},
    occurred_at:null,task_id:job.id,run_id:receipt.run_id,turn_id:job.review_id,parent_event_ids:[job.source_event_id],about_entity_ids:[job.avatar_id,job.match_id].sort(),for_principal_ids:[],claimed_author:null};
   this.j.transaction(()=>{this.j.capacity({reservationId:job.id,bytes:262144,events:0});job={...job,prepared,state:'source_committed',attempts:0};this.j.put('game-memory',job);});
  }
  if(job.attempts>=3)fail('game_memory_attempt_limit',undefined,409);
  this.j.transaction(()=>{job={...job,state:'outcome_unknown',attempts:job.attempts+1};this.j.put('game-memory',job);});
  try{const appended=await this.writer.call('append',job.prepared);return this.commit(job,appended.record,sourceReceipt);}
  catch(error){this.j.transaction(()=>{job={...job,state:['revision_conflict','operation_id_conflict','write_not_granted','record_write_denied','owned_write_not_granted'].includes(error.code)?'held':'outcome_unknown',error:error.code??'game_memory_interrupted'};this.j.put('game-memory',job);});return this.public(job);}
 });}
 commit(job,record,sourceReceipt){
  if(!job.prepared||!record||record.namespace_id!==job.namespace_id||record.operation_id!==job.id||record.record_id!==job.id||record.owner_avatar_id!==job.avatar_id||record.classification!=='generated_proposal'||hash(record.content)!==hash(job.prepared.content)||hash(record.sources)!==hash(job.prepared.sources)||hash(record.visibility)!==hash(job.prepared.visibility)||!Number.isSafeInteger(record.sequence)||!/^[a-f0-9]{64}$/.test(record.digest??''))fail('game_memory_receipt_mismatch',undefined,409);
  return this.j.transaction(()=>{
   this.j.capacity({reservationId:job.id,bytes:262144,events:1});
   const completed={...job,state:'committed',memory_record:{record_id:record.record_id,sequence:record.sequence,digest:record.digest},source_receipt:sourceReceipt};
   this.j.put('game-memory',completed);this.rt.event('game_memory_committed',{job_id:job.id,source_event_id:job.source_event_id,memory_record:completed.memory_record,classification:'generated_proposal'},{mount:this.rt.mount(job.mount_id),authority:'second-brain:avatar-memory-receipt'});
   this.j.release(job.id);return this.public(completed);
  });
 }
}
