import {existsSync,readFileSync,writeFileSync,unlinkSync} from 'node:fs';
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
