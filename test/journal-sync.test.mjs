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
