import {exact,fail,hash,identifier,canonical} from './contract.mjs';
import {assertSecretFree} from './secret-boundary.mjs';

// Same local journal and aggregate quota as the supervisor. Request and receipt events are
// local-only (capture:false): Second Brain receives one game summary per match instead
// (game-summary.mjs), so a long game run cannot fill the capture outbox.
// No packet/body copy
// at admission: only its digest, identity, deadline and reservation are retained.
export class GameRequests {
 constructor(runtime){
  if(!runtime?.j)fail('game_journal_required',undefined,503);
  this.rt=runtime;this.j=runtime.j;
 }
 key(kind,rid){return `${kind}:${rid}`;}
 legacy(kind,rid){return this.j.db.prepare("SELECT 1 FROM events WHERE json_extract(body,'$.type')=? AND json_extract(body,?)=? LIMIT 1")
  .get(`game_${kind}`,kind==='decision'?'$.payload.request_id':'$.payload.review_id',rid);}
 admit(kind,input,participant){
  const rid=kind!=='review'?input.request.ref.request_id:input.request.ref.review_id,id=this.key(kind,rid),digest=hash(input);
  return this.j.transaction(()=>{
   const prior=this.j.get('game-request',id);
   if(prior&&prior.request_digest!==digest)fail('request_conflict','Game request ID was reused with different content.',409);
   if(prior||this.legacy(kind,rid))fail(`${kind}_duplicate`,'This game request was already consumed; use game-result to inspect retained work.',409);
   const reservation_id=`game:${id}`;
   this.j.reserve(reservation_id,{bytes:1048576,events:2});
   this.j.capacity({reservationId:reservation_id,bytes:65536,events:1});
   const record={id,kind,request_id:rid,request_digest:digest,participant_id:participant,capsule_hash:input.request.capsule?.hash??null,
    supervisor_instance:this.rt.instance,state:'admitted',reservation_id,admitted_at:this.rt.clock(),deadline_ms:input.deadline_ms};
   this.j.put('game-request',record);
   this.rt.event('game_request_admitted',record,{authority:`participant-game:${participant}`,capture:false});
   return record;
  });
 }
 finish(record,result,provenance){
  assertSecretFree(result);
  if(Buffer.byteLength(canonical(result))>131072)fail('game_result_limit',undefined,413);
  result=JSON.parse(canonical(result));
  return this.j.transaction(()=>{
   const current=this.j.get('game-request',record.id);
   if(current?.state!=='admitted'||current.request_digest!==record.request_digest)fail('game_request_state_conflict',undefined,409);
   this.j.capacity({reservationId:record.reservation_id,bytes:524288,events:1});
   // Result and event commit together before the caller can acknowledge them.
   this.j.put('game-request',{...current,state:'completed',completed_at:this.rt.clock(),result,result_digest:hash(result)});
   this.rt.event(`game_${record.kind}`,result.receipt,{...provenance,capture:false});
   this.j.release(record.reservation_id);
   return result;
  });
 }
 read(input,{admitted,capsules,active}){
  exact(input,['kind','request_id','request_digest']);
  if(!['decision','review','chat'].includes(input.kind))fail('game_request_kind_invalid');
  identifier(input.request_id);
  if(!/^[a-f0-9]{64}$/.test(String(input.request_digest)))fail('game_request_digest_invalid');
  const r=this.j.get('game-request',this.key(input.kind,input.request_id));
  if(!r){if(this.legacy(input.kind,input.request_id))return {state:'legacy_receipt_only',result:null,replay_allowed:false};fail('game_request_missing',undefined,404);}
  if(!admitted(r.participant_id)||(r.capsule_hash&&!capsules.includes(r.capsule_hash)))fail('participant_avatar_not_admitted',undefined,403);
  if(r.request_digest!==input.request_digest)fail('request_conflict',undefined,409);
  if(r.result&&hash(r.result)!==r.result_digest)fail('game_result_integrity',undefined,409);
  return {state:r.state==='completed'?'completed':active.has(r.id)?'in_progress':'outcome_unknown',request_digest:r.request_digest,
   result:r.result??null,result_digest:r.result_digest??null,replay_allowed:false,match_admission:'game host owns current epoch, state and consumption fences'};
 }
 count(kind){return this.j.db.prepare("SELECT count(*) n FROM objects WHERE kind='game-request' AND json_extract(body,'$.kind')=?").get(kind).n;}
}

// Bound transport output before retaining/parsing it; a token limit alone does
// not bound a misbehaving provider's JSON, usage fields or hidden reasoning.
export async function gameResponse(response){
 const reader=response.body?.getReader();if(!reader)fail('game_provider_response_invalid');
 const chunks=[];let bytes=0;
 try{for(;;){const {done,value}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>65536)fail('game_provider_response_limit');chunks.push(Buffer.from(value));}}
 catch(e){await reader.cancel().catch(()=>{});throw e;}finally{reader.releaseLock();}
 return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}
