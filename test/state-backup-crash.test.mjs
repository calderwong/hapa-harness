import test from 'node:test';import assert from 'node:assert/strict';import {spawn} from 'node:child_process';
import {mkdtempSync,mkdirSync,writeFileSync,readdirSync,rmSync,realpathSync,statSync} from 'node:fs';import {join} from 'node:path';import {tmpdir} from 'node:os';import {fileURLToPath} from 'node:url';
import {Runtime} from '../src/runtime.mjs';import {createBackup,restoreBackup,recoverBackup} from '../src/state-backup.mjs';
if(process.env.HAPA_STATE_BACKUP_CHILD)throw Error('Proof child cannot reenter parent');
// One child at a time, depth1, explicit Node argv and minimal environment, no
// shell/GUI/restarts. Four deliberate kills exercise two consecutive interruptions
// in each phase. Each killed PID must be absent before its exact locks are removed.
async function killAtBoundary(action,input){const child=spawn(process.execPath,[fileURLToPath(new URL('./state-backup-crash-child.mjs',import.meta.url)),action,JSON.stringify(input)],{shell:false,env:{PATH:'/usr/bin:/bin',HAPA_STATE_BACKUP_CHILD:'1'},stdio:['ignore','pipe','pipe']});let output='',force;const timer=setTimeout(()=>{child.kill('SIGTERM');force=setTimeout(()=>child.kill('SIGKILL'),500);},10000);for(const s of [child.stdout,child.stderr])s.on('data',b=>{output+=b;if(output.length>65536)child.kill('SIGKILL');});const result=await new Promise((resolve,reject)=>{child.once('error',reject);child.once('close',(code,signal)=>resolve({code,signal}));}).finally(()=>{clearTimeout(timer);clearTimeout(force);});assert.equal(result.signal,'SIGKILL',output);assert.throws(()=>process.kill(child.pid,0),{code:'ESRCH'});return child.pid;}
test('actual repeated SIGKILL backup/restore recovery preserves complete objects, files and accepted IDs',{timeout:30000},async t=>{
 const base=realpathSync(mkdtempSync(join(tmpdir(),'hapa-backup-crash-'))),root=join(base,'source'),store=join(base,'store'),target=join(base,'restored');mkdirSync(root,{mode:0o700});t.after(()=>rmSync(base,{recursive:true,force:true}));const rt=new Runtime(root);const mount=rt.dispatch('mount',{avatar_id:'fixture-avatar-red'});rt.close();writeFileSync(join(root,'first.json'),'first retained unit');writeFileSync(join(root,'second.json'),'second retained unit');
 let prior;
 for(let i=0;i<2;i++){const pid=await killAtBoundary('create',{root,store,requestId:'durable'});assert.equal(recoverBackup({root,store}).prior_pid,pid);prior??=readdirSync(join(store,'objects')).find(n=>!n.endsWith('.pending'));}
 const object=join(store,'objects',prior),mtime=statSync(object).mtimeMs,b=createBackup({root,store,requestId:'durable'});assert.equal(statSync(object).mtimeMs,mtime);
 for(let i=0;i<2;i++){const pid=await killAtBoundary('restore',{store,digest:b.digest,target});assert.equal(recoverBackup({target}).prior_pid,pid);}
 const first=join(target,'first.json'),created=statSync(first).mtimeMs;assert.equal(restoreBackup({store,digest:b.digest,target}).state,'reconciliation_required');assert.equal(statSync(first).mtimeMs,created);
 const restored=new Runtime(target,{recoveryOnly:true});try{assert.equal(restored.mount(mount.id).avatar_id,'fixture-avatar-red');}finally{restored.close();}
});
