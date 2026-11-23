import test from 'node:test';import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';import {join} from 'node:path';import {tmpdir} from 'node:os';
import {Journal} from '../src/journal.mjs';
test('turn capture status separates committed replies from unrelated held or pending events',t=>{
 const root=mkdtempSync(join(tmpdir(),'hapa-turn-sync-'));const j=new Journal(root);t.after(()=>{j.close();rmSync(root,{recursive:true,force:true});});
 j.append({id:'one',provenance:{task_id:null,turn_id:'turn1'}});j.append({id:'two',provenance:{task_id:null,turn_id:'turn2'}});j.append({id:'three',provenance:{task_id:'fixture',turn_id:null}});
 j.db.prepare('UPDATE outbox SET state=? WHERE event_id=?').run('acknowledged','one');j.db.prepare('UPDATE outbox SET state=? WHERE event_id=?').run('held','two');
 assert.equal(j.syncStatus().status,'held');assert.equal(j.syncStatus(null,'turn1').status,'committed');assert.equal(j.syncStatus(null,'turn1').pending_events,0);
 assert.equal(j.syncStatus(null,'turn2').status,'held');assert.equal(j.syncStatus('fixture').pending_events,1);assert.equal(j.syncStatus(null,'missing').status,'no_events');
});
test('durable shared capture reservations constrain concurrent admission and survive restart',t=>{
 const root=mkdtempSync(join(tmpdir(),'hapa-reservations-'));let first=new Journal(root,{maxBytes:1024*1024,maxPending:30});let second=new Journal(root,{maxBytes:1024*1024,maxPending:30});t.after(()=>{first?.close();second?.close();rmSync(root,{recursive:true,force:true});});
 first.transaction(()=>first.reserve('work-a',{bytes:350000,events:12}));second.transaction(()=>second.reserve('work-b',{bytes:350000,events:12}));
 assert.throws(()=>second.transaction(()=>second.reserve('work-c',{bytes:350000,events:12})),{code:'spool_full'});assert.deepEqual(first.reservations(),{bytes:700000,events:24});
 first.close();first=new Journal(root,{maxBytes:1024*1024,maxPending:30});assert.deepEqual(first.reservations(),{bytes:700000,events:24});
 first.transaction(()=>{first.capacity({reservationId:'work-a',bytes:10000,events:1});first.append({id:'reserved-event'});});assert.deepEqual(second.reservations(),{bytes:690000,events:23});
 assert.throws(()=>first.transaction(()=>first.capacity({reservationId:'work-a',bytes:350000,events:1})),{code:'reservation_exhausted'});
 first.transaction(()=>first.release('work-a'));second.transaction(()=>second.reserve('work-c',{bytes:350000,events:12}));assert.deepEqual(second.reservations(),{bytes:700000,events:24});
 assert.throws(()=>first.transaction(()=>first.reserve('work-b',{bytes:350001,events:12})),{code:'reservation_conflict'});
});
