import {assertSecretFree} from './secret-boundary.mjs';
import {hash,fail} from './contract.mjs';
import {LOCAL_GAME_TYPES} from './game-summary.mjs';

// One explicit sync request admits one event. No timers, recursive capture or
// silent replay after a lost acknowledgment. Original requests survive restart.
export class CaptureSync {
 constructor(journal,owner,{fault=()=>{}}={}){this.j=journal;this.owner=owner;this.fault=fault;this.busy=false;}
 async step(){
  if(this.busy)fail('capture_busy',undefined,503);
  this.busy=true;
  try{
   // Never promote an old raw game row or assign a namespace to an
   // unbound game event. Preserve these immutable rows and their pressure.
   const row=this.j.db.prepare(`SELECT o.*,e.body FROM outbox o JOIN events e ON e.id=o.event_id
    WHERE o.state!='acknowledged' AND json_extract(e.body,'$.type') NOT IN (SELECT value FROM json_each(?))
    AND (?=0 OR json_extract(e.body,'$.type')='game_summary')
    AND (json_extract(e.body,'$.provenance.owner_namespace')=? OR
      (?=1 AND json_extract(e.body,'$.provenance.owner_namespace') IS NULL
       AND json_extract(e.body,'$.type') NOT GLOB 'game_*'))
    ORDER BY e.seq LIMIT 1`).get(JSON.stringify(LOCAL_GAME_TYPES),this.owner.config.namespaceId.startsWith('game:')?1:0,this.owner.config.namespaceId,
     this.owner.config.integration==='disposable-owner'?1:0);
   if(!row)return {status:this.j.pending()?'binding_caught_up':'caught_up',pending:this.j.pending(),subscriber_acknowledgment:'not_dispatched'};
   if(row.state==='held')return {status:'held',event_id:row.event_id,reason:JSON.parse(row.receipt??'{}').error??'manual_reconciliation_required'};
   let prepared=this.j.get('capture-request',row.event_id);
   const expected={namespace_id:this.owner.config.namespaceId,recorded_by:this.owner.config.principalId,event_sha256:hash(row.body),operation_id:row.event_id};
   const acknowledge=receipt=>{
    if(!receipt||receipt.contract!=='hapa.harness-capture/v1'||receipt.source_commitment!=='committed'||!Number.isSafeInteger(receipt.sequence)||receipt.sequence<1||typeof receipt.digest!=='string'||!/^[a-f0-9]{64}$/.test(receipt.digest)||Object.entries(expected).some(([k,v])=>receipt[k]!==v))fail('capture_receipt_mismatch',undefined,409);
    this.j.transaction(()=>{this.j.capacity({events:0,bytes:8192,control:true});this.j.db.prepare("UPDATE outbox SET state='acknowledged',receipt=? WHERE event_id=?").run(JSON.stringify(receipt),row.event_id);});
    return {status:'committed',event_id:row.event_id,receipt,pending:this.j.pending(),integration:this.owner.config.integration,subscriber_acknowledgment:receipt.subscriber_acknowledgment};
   };
   try{
    // Existing pre-boundary outboxes also cross the current credential gate.
    // Hold the immutable source for explicit reconciliation; never silently edit.
    const event=JSON.parse(row.body);
    assertSecretFree(event);
    if(event.type==='game_summary'){
     // A type label alone is not evidence that the game summary passed the
     // local projection. Never rewrite or send an older free-text edition.
     const payload=event.payload,match=payload?.match_id;
     const pin=typeof match==='string'?this.j.get('game-summary',match):null;
     if(!pin||pin.event_id!==row.event_id||pin.event_sha256!==expected.event_sha256||
       pin.input_digest!==payload.input_digest||pin.namespace_id!==expected.namespace_id||
       expected.namespace_id!=='game:'+payload.game?.name||payload.personal_memory!==false||
       event.provenance?.acting_avatar!==null)fail('capture_summary_unverified',undefined,409);
    }
    // Reconcile before any append, including after a supervisor crash.
    const found=await this.owner.call('lookup',{operation_id:row.event_id});
    if(found.status==='committed')return acknowledge(found.receipt);
    if(found.status!=='not_found')fail('capture_lookup_unresolved',undefined,503);
    if(!prepared){
     const state=await this.owner.call('head',{});
     if(state.namespace_id!==expected.namespace_id||!Number.isSafeInteger(state.head?.sequence)||state.head.sequence<0)fail('capture_head_mismatch');
     prepared={id:row.event_id,owner_namespace:expected.namespace_id,owner_principal:expected.recorded_by,
      source:{kind:'immutable-operational-event',id:row.event_id,sha256:expected.event_sha256},
      request:{operation_id:row.event_id,expected_sequence:state.head.sequence,expected_digest:state.head.digest,event_sha256:expected.event_sha256}};
     this.j.transaction(()=>{this.j.capacity({events:0,bytes:Buffer.byteLength(JSON.stringify(prepared))+16384,control:true});this.j.put('capture-request',prepared);});
    }
    if(prepared.owner_namespace!==expected.namespace_id||prepared.owner_principal!==expected.recorded_by||prepared.request.event_sha256!==expected.event_sha256)fail('capture_binding_changed',undefined,409);
    // Keep one immutable local source body. Prepared capture intent pins its
    // identity/hash and original CAS head; reconstruct only the transport object.
    // Existing embedded-body intents stay readable and are never migrated/deleted.
    if(prepared.source){if(prepared.source.kind!=='immutable-operational-event'||prepared.source.id!==row.event_id||prepared.source.sha256!==expected.event_sha256)fail('capture_source_reference_mismatch',undefined,409);}
    else if(prepared.request.event_json!==row.body)fail('capture_source_reference_mismatch',undefined,409);
    if(Object.hasOwn(prepared.request,'event_json')&&prepared.request.event_json!==row.body)fail('capture_source_reference_mismatch',undefined,409);
    if(row.attempts>=3)fail('capture_attempt_limit',undefined,409);
    this.j.transaction(()=>{this.j.capacity({events:0,bytes:8192,control:true});this.j.db.prepare("UPDATE outbox SET state='outcome-unknown',attempts=attempts+1 WHERE event_id=?").run(row.event_id);});
    this.fault('before_owner_append');
    const result=await this.owner.call('append',{...prepared.request,event_json:row.body});
    this.fault('after_owner_commit');
    return acknowledge(result.receipt);
   }catch(error){
    const held=['credential_content_excluded','revision_conflict','operation_id_conflict','capture_namespace_binding_conflict','capture_receipt_mismatch','capture_binding_changed','capture_source_reference_mismatch','capture_attempt_limit','capture_namespace_mismatch','capture_avatar_mismatch','capture_summary_unverified'].includes(error.code);
    this.j.transaction(()=>{this.j.capacity({events:0,bytes:8192,control:true});this.j.db.prepare('UPDATE outbox SET state=?,receipt=? WHERE event_id=?').run(held?'held':row.attempts||prepared?'outcome-unknown':'pending',JSON.stringify({error:error.code??'capture_interrupted'}),row.event_id);});
    return {status:held?'held':'pending_reconciliation',event_id:row.event_id,error:error.code??'capture_interrupted',pending:this.j.pending(),subscriber_acknowledgment:'not_dispatched'};
   }
  }finally{this.busy=false;}
 }
}
