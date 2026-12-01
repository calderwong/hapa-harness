import test from 'node:test';import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtempSync,mkdirSync,rmSync,readFileSync,writeFileSync,existsSync,realpathSync} from 'node:fs';
import {join} from 'node:path';import {tmpdir} from 'node:os';import {fileURLToPath} from 'node:url';
import {Journal} from '../src/journal.mjs';import {CaptureOwner} from '../src/capture-owner.mjs';import {CaptureSync} from '../src/capture-sync.mjs';
import {createBackup,restoreBackup} from '../src/state-backup.mjs';
const ownerScript=process.env.HAPA_CAPTURE_OWNER_SCRIPT??'/Users/calderwong/Documents/Codex/2026-05-25/can-you-grab-my-1-amazon/hapa_second_brain/harness_capture.py';
if(process.env.HAPA_CAPTURE_TEST_CHILD)throw Error('Fixture child cannot reenter backup parent');
// Reuses the existing owner-schema fixture and CaptureOwner process boundary.
// Setup has one explicit Python child,20s+750ms shutdown, no retries or GUI.
async function fixture(root){
 const child=spawn('/usr/bin/python3',['-E','-s','-B',fileURLToPath(new URL('./capture-owner-fixture.py',import.meta.url)),root,ownerScript],{shell:false,env:{PATH:'/usr/bin:/bin',LANG:'en_US.UTF-8',HAPA_CAPTURE_TEST_CHILD:'1'},stdio:['ignore','pipe','pipe']});let output='',kill;
 const timer=setTimeout(()=>{child.kill('SIGTERM');kill=setTimeout(()=>child.kill('SIGKILL'),750);},20000);
 for(const s of [child.stdout,child.stderr])s.on('data',b=>{output+=b;if(output.length>65536)child.kill('SIGKILL');});
 const code=await new Promise((resolve,reject)=>{child.once('error',reject);child.once('close',resolve);}).finally(()=>{clearTimeout(timer);clearTimeout(kill);});assert.equal(code,0,output);assert.throws(()=>process.kill(child.pid,0),{code:'ESRCH'});
}
test('clean restore reconciles an already committed real-owner effect and rechecks current grants before remaining appends',{skip:!existsSync(ownerScript),timeout:30000},async t=>{
 const base=realpathSync(mkdtempSync(join(tmpdir(),'hapa-harness-capture-')));t.after(()=>rmSync(base,{recursive:true,force:true}));await fixture(base);
 const root=join(base,'state'),store=join(base,'backup'),target=join(base,'restored'),config=join(base,'service.json');
 let j=new Journal(root),owner=new CaptureOwner(config);
 j.put('mount',{id:'stable-red-mount',avatar_id:'fixture-avatar-red',namespace_id:'fixture-namespace-red',source_revision:'preserved-v7'});
 for(const id of ['committed-before-backup','pending-at-backup'])j.transaction(()=>j.append({id,type:'admitted',payload:{text:'Preserved acknowledged obligation'},provenance:{owner_namespace:'fixture-namespace-red',acting_avatar:'fixture-avatar-red',source_revisions:['preserved-v7']}}));
 const lost=await new CaptureSync(j,owner,{fault:p=>{if(p==='after_owner_commit')throw Error('lost receipt before snapshot');}}).step();assert.equal(lost.status,'pending_reconciliation');assert.equal((await owner.call('head',{})).head.sequence,1);
 const sourceBodies=j.db.prepare('SELECT body FROM events ORDER BY seq').all();await owner.close();j.close();
 mkdirSync(join(root,'private'),{mode:0o700});writeFileSync(join(root,'private','historical-grant.json'),readFileSync(join(base,'access.json')),{mode:0o600});
 const backup=createBackup({root,store,requestId:'lost-ack-edition'});const restored=restoreBackup({store,digest:backup.digest,target});assert.equal(restored.journal.pending,2);
 const access=join(base,'access.json'),original=readFileSync(access,'utf8'),grant=JSON.parse(original);grant.permissions.append=false;writeFileSync(access,JSON.stringify(grant),{mode:0o600});
 j=new Journal(target);owner=new CaptureOwner(config);try{
  const sync=new CaptureSync(j,owner);assert.equal((await sync.step()).receipt.sequence,1);assert.equal((await sync.step()).status,'pending_reconciliation');assert.equal(j.pending(),1);assert.equal((await owner.call('head',{})).head.sequence,1);
  assert.deepEqual(j.get('mount','stable-red-mount'),{id:'stable-red-mount',avatar_id:'fixture-avatar-red',namespace_id:'fixture-namespace-red',source_revision:'preserved-v7'});
  assert.deepEqual(j.db.prepare('SELECT body FROM events ORDER BY seq').all(),sourceBodies);
  writeFileSync(access,original,{mode:0o600});assert.equal((await sync.step()).receipt.sequence,2);assert.equal((await sync.step()).status,'caught_up');assert.equal(j.pending(),0);assert.equal((await owner.call('head',{})).head.sequence,2);
  assert.equal(j.db.prepare("SELECT attempts FROM outbox WHERE event_id='committed-before-backup'").get().attempts,1);
  for(const row of sourceBodies){const event=JSON.parse(row.body);assert.equal((await owner.call('read',{operation_id:event.id})).event_json,row.body);}
 }finally{await owner.close();j.close();}
});
