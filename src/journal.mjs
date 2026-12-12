import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fail, canonical } from './contract.mjs';
// A concurrent atomic rename can invalidate one directory entry. Retry one
// complete measurement; never turn unavailable data into zero or a partial sum.
export function storageBytes(root,{readDirectory=readdirSync,stat=statSync}={}) {
 for(let attempt=0;attempt<2;attempt++){
  let bytes=0;const visit=p=>{for(const entry of readDirectory(p,{withFileTypes:true})){const path=join(p,entry.name);if(entry.isDirectory())visit(path);else if(entry.isFile())bytes+=stat(path).size;}};
  try{visit(root);return bytes;}catch(error){if(error.code==='ENOENT'&&attempt===0)continue;fail('storage_measurement_unavailable','Storage could not be measured consistently. Existing work is retained; admission remains fenced until measurement succeeds.',503);}
 }
}
export class Journal {
 constructor(root, {maxPending=10000,maxBytes=256*1024*1024}={}) {
  this.root=root; this.maxPending=maxPending; this.maxBytes=maxBytes;
  mkdirSync(root,{recursive:true,mode:0o700});
  this.db=new DatabaseSync(join(root,'journal.db'));
  this.db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA busy_timeout=3000; PRAGMA wal_autocheckpoint=64;
   CREATE TABLE IF NOT EXISTS objects(kind TEXT,id TEXT,body TEXT NOT NULL,PRIMARY KEY(kind,id));
   CREATE TABLE IF NOT EXISTS events(seq INTEGER PRIMARY KEY AUTOINCREMENT,id TEXT UNIQUE NOT NULL,body TEXT NOT NULL);
   CREATE TABLE IF NOT EXISTS outbox(event_id TEXT PRIMARY KEY,destination TEXT NOT NULL,state TEXT NOT NULL DEFAULT 'pending',attempts INTEGER NOT NULL DEFAULT 0,receipt TEXT);
   CREATE TABLE IF NOT EXISTS requests(id TEXT PRIMARY KEY,digest TEXT NOT NULL,response TEXT NOT NULL);
   CREATE TABLE IF NOT EXISTS reservations(id TEXT PRIMARY KEY,bytes INTEGER NOT NULL,events INTEGER NOT NULL,initial_bytes INTEGER NOT NULL,initial_events INTEGER NOT NULL,state TEXT NOT NULL);
   CREATE TRIGGER IF NOT EXISTS immutable_events_update BEFORE UPDATE ON events BEGIN SELECT RAISE(ABORT,'append-only events'); END;
   CREATE TRIGGER IF NOT EXISTS immutable_events_delete BEFORE DELETE ON events BEGIN SELECT RAISE(ABORT,'append-only events'); END;`);
 }
 get(kind,id) { const r=this.db.prepare('SELECT body FROM objects WHERE kind=? AND id=?').get(kind,id); return r?JSON.parse(r.body):null; }
 put(kind,value) { this.db.prepare('INSERT INTO objects VALUES(?,?,?) ON CONFLICT(kind,id) DO UPDATE SET body=excluded.body').run(kind,value.id,canonical(value)); return value; }
 all(kind) {return this.db.prepare('SELECT body FROM objects WHERE kind=? ORDER BY rowid').all(kind).map(r=>JSON.parse(r.body));}
 transaction(fn) {this.db.exec('BEGIN IMMEDIATE');try {const result=fn();this.db.exec('COMMIT');return result;}catch(e){this.db.exec('ROLLBACK');throw e;}}
 pending(){return this.db.prepare("SELECT count(*) n FROM outbox WHERE state!='acknowledged'").get().n;}
 syncStatus(taskId=null,turnId=null){
  const filters=[],params=[];
  if(taskId){filters.push("json_extract(e.body,'$.provenance.task_id')=?");params.push(taskId);}
  if(turnId){filters.push("json_extract(e.body,'$.provenance.turn_id')=?");params.push(turnId);}
  const rows=this.db.prepare('SELECT o.state,count(*) n FROM outbox o JOIN events e ON e.id=o.event_id '+(filters.length?'WHERE '+filters.join(' AND ')+' ':'')+'GROUP BY o.state').all(...params);
  const counts=Object.fromEntries(rows.map(r=>[r.state,r.n]));const total=rows.reduce((n,r)=>n+r.n,0),pending=total-(counts.acknowledged??0);
  return {status:counts.held?'held':pending?'pending':total?'committed':'no_events',owner:'second-brain',pending_events:pending,counts,subscriber_acknowledgment:'not_dispatched'};
 }
 bytes(){return storageBytes(this.root); }
 reservations(){const r=this.db.prepare("SELECT coalesce(sum(bytes),0) bytes,coalesce(sum(events),0) events FROM reservations WHERE state='active'").get();return {bytes:Number(r.bytes),events:Number(r.events)};}
 remainingCapacity(){
  // Admission budget only. Never offer the separate stop/reconciliation reserve.
  const reserved=this.reservations(),pending=this.pending(),used=this.bytes();
  return {max_events:this.maxPending,pending_events:pending,reserved_events:reserved.events,
   remaining_events:Math.max(0,this.maxPending-pending-reserved.events),
   max_bytes:this.maxBytes,used_bytes:used,reserved_bytes:reserved.bytes,
   remaining_bytes:Math.max(0,this.maxBytes-used-reserved.bytes)};
 }
 reserve(id,{bytes,events}){
  // Local-only work still reserves disk, but consumes no outbox slots.
  if(!Number.isSafeInteger(bytes)||bytes<1||!Number.isSafeInteger(events)||events<0)fail('invalid_reservation');
  const old=this.db.prepare('SELECT * FROM reservations WHERE id=?').get(id);
  if(old){if(old.initial_bytes!==bytes||old.initial_events!==events)fail('reservation_conflict');return old;}
  this.capacity({bytes:bytes+16384,events});
  this.db.prepare("INSERT INTO reservations VALUES(?,?,?,?,?,'active')").run(id,bytes,events,bytes,events);return {id,bytes,events,state:'active'};
 }
 release(id){this.db.prepare("UPDATE reservations SET bytes=0,events=0,state='released' WHERE id=?").run(id);}
 capacity({events=16,bytes=131072,control=false,reservationId=null}={}) {
  // 1 MiB / 128 events reserved for shutdown/control and reconciliation.
  const eventLimit=this.maxPending+(control?128:0), byteLimit=this.maxBytes+(control?1048576:0);
  const reserved=this.reservations();
  if(reservationId){
   const lease=this.db.prepare("SELECT * FROM reservations WHERE id=? AND state='active'").get(reservationId);
   if(!lease||lease.bytes<bytes||lease.events<events)fail('reservation_exhausted','The admitted capture allocation is exhausted.',503);
   if(this.pending()+reserved.events>eventLimit||this.bytes()+reserved.bytes>byteLimit)fail('spool_full','Reserved capture space is unavailable; existing evidence retained.',503);
   this.db.prepare('UPDATE reservations SET bytes=bytes-?,events=events-? WHERE id=?').run(bytes,events,reservationId);return;
  }
  if(this.pending()+reserved.events+events>eventLimit || this.bytes()+reserved.bytes+bytes>byteLimit) fail('spool_full','Capture capacity exhausted; existing evidence retained.',503);
 }
 // capture=false: a local-only event. It is journaled like any other but never queued for
 // Second Brain, so it does not count toward maxPending.
 append(event,{capture=true}={}) {const r=this.db.prepare('INSERT INTO events(id,body) VALUES(?,?)').run(event.id,canonical(event));if(capture)this.db.prepare("INSERT INTO outbox(event_id,destination) VALUES(?,'second-brain')").run(event.id);return Number(r.lastInsertRowid);}
 events(after=0,limit=200) { if(!Number.isSafeInteger(after)||after<0)fail('invalid_cursor');return this.db.prepare('SELECT seq,body FROM events WHERE seq>? ORDER BY seq LIMIT ?').all(after,Math.min(200,Math.max(1,limit))).map(r=>({sequence:r.seq,...JSON.parse(r.body)})); }
 once(requestId,digest,fn){const r=this.db.prepare('SELECT * FROM requests WHERE id=?').get(requestId);if(r){if(r.digest!==digest)fail('request_conflict','Request ID was reused with different content.',409);return JSON.parse(r.response);} const result=fn();this.db.prepare('INSERT INTO requests VALUES(?,?,?)').run(requestId,digest,canonical(result));return result;}
 close(){this.db.close();}
}
