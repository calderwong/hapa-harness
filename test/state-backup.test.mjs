import test from 'node:test';import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,readdirSync,rmSync,statSync,symlinkSync,existsSync,realpathSync} from 'node:fs';
import {join} from 'node:path';import {tmpdir} from 'node:os';
import {Runtime} from '../src/runtime.mjs';import {startServer} from '../src/server.mjs';
import {createBackup,inspectBackup,restoreBackup,activateRestore} from '../src/state-backup.mjs';
import {resolveStatePath,stateLease} from '../src/state-guard.mjs';
function setup(t){const base=realpathSync(mkdtempSync(join(tmpdir(),'hapa-state-backup-'))),root=join(base,'source'),store=join(base,'backup'),target=join(base,'restored');mkdirSync(root,{mode:0o700});const rt=new Runtime(root);const mount=rt.dispatch('mount',{avatar_id:'fixture-avatar-red'});const task=rt.dispatch('turn',{request_id:'accepted-request',mount_id:mount.id,text:'Preserve this accepted result'});let time=0;rt.clock=()=>time;for(let i=0;i<9;i++){time+=1000;rt.tick();}const before=rt.inspect(task.task_id);assert.equal(before.state,'succeeded');rt.close();mkdirSync(join(root,'private'),{mode:0o700});writeFileSync(join(root,'private','historical-access.json'),'historical grant, not current authority',{mode:0o600});writeFileSync(join(root,'operator.token'),'synthetic-secret',{mode:0o600});t.after(()=>rmSync(base,{recursive:true,force:true}));return {base,root,store,target,task,before};}

test('versioned restore preserves accepted task, immutable events, artifact and identity while fencing automatic work',async t=>{
 const f=setup(t);mkdirSync(join(f.root,'sdk-sessions'),{mode:0o755});writeFileSync(join(f.root,'sdk-sessions','checkpoint.json'),'retained native checkpoint');const backup=createBackup({...f,requestId:'one'});assert(backup.verified);assert.equal(createBackup({...f,requestId:'one'}).digest,backup.digest);assert.equal(inspectBackup({store:f.store,digest:backup.digest}).journal.head.count,backup.journal.head.count);
 const restored=restoreBackup({...f,digest:backup.digest});assert.equal(restored.state,'reconciliation_required');assert(!existsSync(join(f.target,'operator.token')));assert(!existsSync(join(f.target,'private','historical-access.json')));assert(existsSync(join(f.target,'recovery-configuration','historical-access.json')));
 assert.throws(()=>new Runtime(f.target),{code:'restored_state_requires_activation'});await assert.rejects(startServer({root:f.target}),{code:'restored_state_requires_activation'});
 const server=await startServer({root:f.target,recoveryOnly:true,interval:5});try{
  const rt=server.rt;assert.deepEqual(rt.inspect(f.task.task_id),f.before);assert.equal(rt.tick().recovery_only,true);assert.throws(()=>rt.dispatch('mount',{avatar_id:'fixture-avatar-red'}),{code:'recovery_mutation_fenced'});
  const receipt=f.before.effects[0].receipt;assert(rt.worker.verify(f.before.runs[0],receipt).ok);assert.equal(readFileSync(resolveStatePath(f.target,receipt.artifact),'utf8'),readFileSync(receipt.artifact,'utf8'));
  const token=readFileSync(join(f.target,'operator.token'),'utf8'),r=await fetch(server.url+'/v1/harness/turns',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({request_id:'forbidden',mount_id:f.task.mount_id,text:'No automatic work'})});assert.equal(r.status,409);
 }finally{await server.close();}
 const activated=activateRestore({target:f.target,digest:backup.digest});assert.equal(activated.state,'activated');assert.throws(()=>new Runtime(f.root),{code:'state_owner_superseded'});
 const rt=new Runtime(f.target);try{assert.equal(rt.inspect(f.task.task_id).state,'succeeded');}finally{rt.close();}
});

test('two interrupted backup and restore leases reuse completed objects and files',t=>{
 const f=setup(t);let first;
 for(let i=0;i<2;i++)assert.throws(()=>createBackup({...f,requestId:'recoverable',fault:point=>{if(point==='object_committed'){first??=readdirSync(join(f.store,'objects')).find(n=>!n.endsWith('.pending'));throw Error('injected interruption');}}}),/injected interruption/);
 const object=join(f.store,'objects',first),mtime=statSync(object).mtimeMs,b=createBackup({...f,requestId:'recoverable'});assert.equal(statSync(object).mtimeMs,mtime);
 let restoredFirst;
 for(let i=0;i<2;i++)assert.throws(()=>restoreBackup({...f,digest:b.digest,fault:(point,path)=>{if(point==='file_restored'){restoredFirst??=path;throw Error('interrupted restore');}}}),/interrupted restore/);
 const file=join(f.target,restoredFirst),written=statSync(file).mtimeMs;assert.equal(restoreBackup({...f,digest:b.digest}).state,'reconciliation_required');assert.equal(statSync(file).mtimeMs,written);
});

test('backup refuses active writers, corruption, symlinks and source advancement before activation',async t=>{
 const f=setup(t),release=stateLease(f.root,'vision-analyze');try{assert.throws(()=>createBackup({...f,requestId:'busy'}),{code:'state_operation_locked'});}finally{release();}
 const server=await startServer({root:f.root});try{assert.throws(()=>createBackup({...f,requestId:'running'}),{code:'backup_supervisor_must_be_closed'});}finally{await server.close();}
 const b=createBackup({...f,requestId:'snapshot'});restoreBackup({...f,digest:b.digest});
 writeFileSync(join(f.root,'later-result.json'),'new accepted source work');assert.throws(()=>activateRestore({target:f.target,digest:b.digest}),{code:'restore_source_advanced'});assert(!existsSync(join(f.root,'superseded.json')));
 const object=join(f.store,'objects',b.manifest.files[0].sha256);writeFileSync(object,'corrupted');assert.throws(()=>inspectBackup({store:f.store,digest:b.digest}),{code:'backup_object_corrupt'});
 symlinkSync(join(f.root,'journal.db'),join(f.root,'alias'));assert.throws(()=>createBackup({...f,requestId:'symlink'}),{code:'backup_symlink'});
});

test('idle supervisor quiescence hands the same source lease to backup without a signal or admission gap',async t=>{
 const f=setup(t),server=await startServer({root:f.root,interval:5});const token=readFileSync(join(f.root,'operator.token'),'utf8');let lease;
 try{
  const request=nonce=>fetch(server.url+'/v1/harness/quiesce',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({lease_nonce:nonce})});
  lease=stateLease(f.root,'state-backup');assert.equal((await request('wrong-lease')).status,400);
  const closed=new Promise(r=>server.server.once('quiesced',r)),response=await request(lease.nonce);assert.equal(response.status,202);assert.equal((await response.json()).dispatch_fenced,true);await closed;
  assert(!existsSync(join(f.root,'supervisor.lock')));assert(existsSync(join(f.root,'state-operation.lock')));
  const backup=createBackup({...f,requestId:'quiesced',sourceLease:lease});assert(backup.verified);assert(existsSync(join(f.root,'state-operation.lock')));assert.equal(backup.journal.head.count,f.before.canonical_sync.pending_events+1);
 }finally{lease?.();await server.close();}
});
