import {openSync,closeSync,fstatSync,lstatSync,realpathSync,constants,existsSync,readFileSync,writeFileSync,unlinkSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {randomUUID} from 'node:crypto';
import {fail} from './contract.mjs';
export function assertStateWritable(root){
 if(recoveryState(root)&&recoveryState(root).state!=='activated')fail('restored_state_requires_activation',undefined,409);
 if(existsSync(join(root,'superseded.json')))fail('state_owner_superseded',undefined,409);
}
// Backup and direct vision mutations share this lease; the supervisor additionally
// owns supervisor.lock. No automatic dead-owner recovery or background retries.
export function stateLease(root,role,metadata={}){
 const path=join(root,'state-operation.lock'),nonce=randomUUID();
 try{writeFileSync(path,JSON.stringify({pid:process.pid,role,nonce,...metadata}),{flag:'wx',mode:0o600});}catch(e){if(e.code==='EEXIST')fail('state_operation_locked',undefined,409);throw e;}
 const release=()=>{const held=JSON.parse(readFileSync(path,'utf8'));if(held.nonce!==nonce)fail('state_operation_owner_changed');unlinkSync(path);};
 return Object.assign(release,{root:resolve(root),nonce,role,pid:process.pid});
}
export function recoveryState(root){return existsSync(join(root,'recovery.json'))?JSON.parse(readFileSync(join(root,'recovery.json'),'utf8')):null;}
export function resolveStatePath(root,path){const recovery=recoveryState(root);if(recovery?.source_root&&typeof path==='string'&&path.startsWith(recovery.source_root+'/'))return root+path.slice(recovery.source_root.length);return path;}

export function verifyStateLease(root,lease){if(typeof lease!=='function'||lease.root!==resolve(root)||lease.pid!==process.pid||lease.role!=='state-backup')fail('backup_source_lease');const held=JSON.parse(readFileSync(join(root,'state-operation.lock'),'utf8'));if(held.nonce!==lease.nonce||held.pid!==process.pid||held.role!==lease.role)fail('backup_source_lease');}

// A PID probe can disprove liveness, never ownership, shutdown intent or
// effect settlement. Even ESRCH is not permission to unlink a lease.
export function inspectStateLock(path,concurrentVision=false){
 let fd;
 try{
  fd=openSync(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
  const s=fstatSync(fd);
  if(!s.isFile()||s.nlink!==1||s.uid!==process.getuid()||s.size>4096)return 'invalid';
  const {pid,role,nonce}=JSON.parse(readFileSync(fd,'utf8'));
  if(concurrentVision&&(!['vision-analyze','vision-reconcile'].includes(role)||
    typeof nonce!=='string'||!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(nonce)))return 'invalid';
  if(!Number.isSafeInteger(pid)||pid<1||pid>2147483647)return 'invalid';
  try{process.kill(pid,0);return 'process-present';}
  catch(e){return e.code==='ESRCH'?'process-absent':'unverified';}
 }catch(e){
  if(e.code==='ENOENT'&&fd===undefined)return 'absent';
  return e.code==='ELOOP'||e instanceof SyntaxError?'invalid':'unverified';
 }finally{if(fd!==undefined)closeSync(fd);}
}

export function inspectStateOwnership({root}){
 if(typeof root!=='string'||root!==resolve(root)||realpathSync(root)!==root)fail('canonical_state_root_required');
 const s=lstatSync(root);
 if(!s.isDirectory()||s.uid!==process.getuid())fail('state_root_owner_required');
 const supervisor=inspectStateLock(join(root,'supervisor.lock'));
 const operation=inspectStateLock(join(root,'state-operation.lock'));
 function presence(name){
  try{
   const f=lstatSync(join(root,name));
   if(!f.isFile()||f.nlink!==1||f.uid!==s.uid)return 'unverified';
   return f.size?'present':'empty';
  }catch(e){return e.code==='ENOENT'?'absent':'unverified';}
 }
 const wal=presence('journal.db-wal'),shm=presence('journal.db-shm');
 return {schema:'hapa.state-ownership/v1',supervisor,operation,wal,shm,
  reconciliation_required:[supervisor,operation,wal,shm].some(x=>x!=='absent'),
  stop_intent:'unknown',pending_effects:null,automatic_restart:false,locks_removed:false};
}
