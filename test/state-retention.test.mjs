import test from 'node:test';import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,readdirSync,rmSync,existsSync,realpathSync,statSync,unlinkSync} from 'node:fs';
import {join} from 'node:path';import {tmpdir} from 'node:os';import {createHash} from 'node:crypto';
import {Runtime} from '../src/runtime.mjs';import {stateLease} from '../src/state-guard.mjs';
import {createBackup,inspectBackup,restoreBackup,planBackupRetirement,retireBackup} from '../src/state-backup.mjs';
const hash=s=>createHash('sha256').update(s).digest('hex');
function setup(t){
 const base=realpathSync(mkdtempSync(join(tmpdir(),'hapa-retention-'))),root=join(base,'source'),store=join(base,'store'),target=join(base,'restored');mkdirSync(root,{mode:0o700});t.after(()=>rmSync(base,{recursive:true,force:true}));
 const rt=new Runtime(root),mount=rt.dispatch('mount',{avatar_id:'fixture-avatar-red'});rt.close();
 writeFileSync(join(root,'old-a'),'old unique a');writeFileSync(join(root,'old-b'),'old unique b');writeFileSync(join(root,'shared'),'shared retained payload');
 const old=createBackup({root,store,requestId:'old'});unlinkSync(join(root,'old-a'));unlinkSync(join(root,'old-b'));writeFileSync(join(root,'new'),'new accepted payload');const keep=createBackup({root,store,requestId:'new'});
 return {base,root,store,target,old,keep,mount,retireDigest:old.digest,keepDigest:keep.digest,requestId:'retirement'};
}
const prepare=f=>{restoreBackup({...f,digest:f.keep.digest});const plan=planBackupRetirement(f);return {...f,planDigest:plan.plan_digest,plan};};
test('reviewed retirement requires replacement restore, keeps shared content and tombstones exact old retries',t=>{
 const f=setup(t);assert.throws(()=>planBackupRetirement(f),{code:'backup_replacement_restore_required'});assert(inspectBackup({...f,digest:f.old.digest}).verified);
 const p=prepare(f);assert.equal(p.plan.destructive_action_performed,false);assert.equal(p.plan.plan.remove_objects.length,2);
 const shared=join(f.store,'objects',hash('shared retained payload')),mtime=statSync(shared).mtimeMs;
 const result=retireBackup(p);assert.equal(result.removed_objects,2);assert.equal(statSync(shared).mtimeMs,mtime);assert.equal(readdirSync(join(f.store,'manifests')).length,1);assert(inspectBackup({...f,digest:f.keep.digest}).verified);
 assert.equal(retireBackup(p).replayed,true);assert.throws(()=>createBackup({...f,requestId:'old'}),{code:'backup_edition_retired'});
 assert.throws(()=>planBackupRetirement({...f,retireDigest:f.keep.digest}),{code:'backup_keep_required'});
 const restored=new Runtime(f.target,{recoveryOnly:true});try{assert.equal(restored.mount(f.mount.id).avatar_id,'fixture-avatar-red');}finally{restored.close();}
});
test('unfinished frozen third request protects referenced old objects and completes after retirement',t=>{
 const f=setup(t);writeFileSync(join(f.root,'borrowed'),'old unique a');assert.throws(()=>createBackup({...f,requestId:'third'}),{code:'backup_retention_review_required'});
 const p=prepare(f);assert.equal(p.plan.plan.remove_objects.length,1);const object=join(f.store,'objects',hash('old unique a')),mtime=statSync(object).mtimeMs;retireBackup(p);
 const third=createBackup({...f,requestId:'third'});assert(third.verified);assert.equal(statSync(object).mtimeMs,mtime);assert.equal(readdirSync(join(f.store,'manifests')).length,2);
});
test('reader lease excludes retention and restore; changed reviewed proof refuses before deletion',t=>{
 const f=setup(t),p=prepare(f),release=stateLease(f.store,'backup-reader');
 try{assert.throws(()=>retireBackup(p),{code:'state_operation_locked'});assert.throws(()=>restoreBackup({...f,target:join(f.base,'other'),digest:f.keep.digest}),{code:'state_operation_locked'});}finally{release();}
 const proof=join(f.store,'restore-proofs',f.keep.digest+'.json'),v=JSON.parse(readFileSync(proof));v.verified_at='changed review';writeFileSync(proof,JSON.stringify(v));assert.throws(()=>retireBackup(p),{code:'backup_retirement_plan_changed'});assert(existsSync(join(f.store,'manifests',f.old.digest+'.json')));
});
test('two retirement interruptions preserve the replacement and resume one frozen deletion set',t=>{
 const p=prepare(setup(t));
 for(const boundary of ['retirement_manifest_removed','retirement_object_removed']){
  assert.throws(()=>retireBackup({...p,fault:point=>{if(point===boundary)throw Error('interrupted retirement');}}),/interrupted retirement/);
  assert(inspectBackup({...p,digest:p.keep.digest}).verified);assert.throws(()=>createBackup({...p,requestId:'later'}),{code:'backup_retirement_pending'});assert.throws(()=>restoreBackup({...p,digest:p.keep.digest,target:join(p.base,'later')}),{code:'backup_retirement_pending'});
 }
 const result=retireBackup(p);assert.equal(result.removed_objects,2);assert(!existsSync(join(p.store,'retirement.pending.json')));assert.equal(retireBackup(p).replayed,true);
});
test('replacement corruption cannot retire the last valid old generation',t=>{
 const p=prepare(setup(t)),object=join(p.store,'objects',hash('new accepted payload'));writeFileSync(object,'corrupt');assert.throws(()=>retireBackup(p),{code:'backup_object_corrupt'});assert(inspectBackup({...p,digest:p.old.digest}).verified);assert(!existsSync(join(p.store,'retirement.pending.json')));
});
