// Offline content-addressed state backup. No child/model/network/GUI, retries or
// owner database copies. A frozen manifest becomes visible only after all objects
// verify. A restore reuses complete files after interruption, never a fresh tree.
import {existsSync,lstatSync,readdirSync,readFileSync,writeFileSync,mkdirSync,openSync,closeSync,fstatSync,ftruncateSync,fsyncSync,renameSync,unlinkSync,realpathSync,constants} from 'node:fs';
import {join,resolve,dirname,basename,relative,sep} from 'node:path';
import {createHash} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {stateLease,verifyStateLease} from './state-guard.mjs';
export const BACKUP_LIMITS=Object.freeze({source_bytes:64*1048576,store_bytes:128*1048576,file_bytes:32*1048576,manifest_bytes:2*1048576,files:4096,editions:2});
const hash=x=>createHash('sha256').update(x).digest('hex');
const fail=code=>{throw Object.assign(Error(code),{code});};
const ignored=new Set(['operator.token','endpoint.json','supervisor.lock','state-operation.lock']);
function privateDir(p){const s=lstatSync(p);if(!s.isDirectory()||s.isSymbolicLink()||s.uid!==process.getuid()||(s.mode&0o077))fail('backup_private_directory');}
function safeRoot(p,{create=false}={}){p=resolve(p);const parent=realpathSync(dirname(p));if(parent!==dirname(p))fail('backup_parent_symlink');if(create&&!existsSync(p))mkdirSync(p,{mode:0o700});privateDir(p);return p;}
function regular(p,max=BACKUP_LIMITS.file_bytes){const fd=openSync(p,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);try{const st=fstatSync(fd);if(!st.isFile()||st.nlink!==1||st.uid!==process.getuid()||st.size>max)fail('backup_file_bound');const b=readFileSync(fd);if(b.length!==st.size)fail('backup_source_changed');return b;}finally{closeSync(fd);}}
function flush(p){const fd=openSync(p,'r');try{fsyncSync(fd);}finally{closeSync(fd);}}
function durable(p,b){const part=p+'.pending',fd=openSync(part,constants.O_WRONLY|constants.O_CREAT|constants.O_NOFOLLOW,0o600);try{const st=fstatSync(fd);if(!st.isFile()||st.nlink!==1||st.uid!==process.getuid())fail('backup_pending_type');ftruncateSync(fd,0);writeFileSync(fd,b);fsyncSync(fd);}finally{closeSync(fd);}renameSync(part,p);flush(dirname(p));}
function json(p,max=BACKUP_LIMITS.manifest_bytes){return JSON.parse(regular(p,max));}
function safePath(p){return typeof p==='string'&&p.length<=512&&/^[A-Za-z0-9_.\/-]+$/.test(p)&&!p.startsWith('/')&&!p.split('/').some(s=>!s||s==='.'||s==='..');}
function parent(root,path){let at=root;for(const s of path.split('/').slice(0,-1)){at=join(at,s);if(!existsSync(at))mkdirSync(at,{mode:0o700});privateDir(at);}}
function scan(root,{source=false,allowUnsettled=false}={}){
 let bytes=0;const files=[];
 function visit(dir,prefix=''){for(const name of readdirSync(dir).sort()){
  const path=prefix?prefix+'/'+name:name;if(source&&ignored.has(path))continue;
  if(!safePath(path))fail('backup_path');const abs=join(dir,name),s=lstatSync(abs);
  if(s.isSymbolicLink())fail('backup_symlink');if(s.isDirectory()){if(source){if(s.uid!==process.getuid()||(s.mode&0o022))fail('backup_source_directory');}else privateDir(abs);visit(abs,path);}else{
   if(!s.isFile()||s.nlink!==1)fail('backup_special_file');if(source&&!allowUnsettled&&(name.endsWith('.lock')||name.endsWith('.pending')||name.endsWith('-wal')||name.endsWith('-shm')))fail('backup_unsettled_source');
   bytes+=s.size;files.push({path,bytes:s.size});if(files.length>BACKUP_LIMITS.files||bytes>(source?BACKUP_LIMITS.source_bytes:BACKUP_LIMITS.store_bytes))fail('backup_capacity');
  }
 }}visit(root);return {bytes,files};
}
function separate(a,b){const r=relative(a,b);return r.startsWith('..'+sep)||r==='..'||r.startsWith(sep);}
function databaseInfo(root){
 const path=join(root,'journal.db');if(!existsSync(path))fail('backup_journal_missing');
 const db=new DatabaseSync(path);try{
  if(db.prepare('PRAGMA quick_check').get().quick_check!=='ok')fail('backup_journal_integrity');
  const head=db.prepare('SELECT max(seq) sequence,count(*) count FROM events').get();
  const pending=db.prepare("SELECT count(*) count FROM outbox WHERE state!='acknowledged'").get().count;
  const identities=db.prepare("SELECT kind,id,body FROM objects WHERE kind IN ('mount','registry') ORDER BY kind,id").all().map(x=>({kind:x.kind,id:x.id,body_sha256:hash(x.body)}));
  return {head,pending,identities};
 }finally{db.close();}
}
function sourceInventory(root){const inventory=scan(root,{source:true});const files=inventory.files.map(f=>({...f,sha256:hash(regular(join(root,f.path)))}));return {...inventory,files};}
function requireIdle(root){if(existsSync(join(root,'supervisor.lock')))fail('backup_supervisor_must_be_closed');if(existsSync(join(root,'vision','worker.lock')))fail('backup_vision_must_be_closed');if(existsSync(join(root,'recovery.json'))||existsSync(join(root,'superseded.json')))fail('backup_source_not_active_edition');}
export function createBackup({root,store,requestId,sourceLease=null,fault=()=>{}}){
 root=safeRoot(root);store=safeRoot(store,{create:true});if(!separate(root,store)||!separate(store,root))fail('backup_root_overlap');if(!/^[a-zA-Z0-9_-]{1,80}$/.test(requestId??''))fail('backup_request_id');
 const unlock=stateLease(store,'backup-store',{source_root:root});let unlockSource,unlockSupervisor;
 try{
  if(existsSync(join(store,'retirement.pending.json')))fail('backup_retirement_pending');
  requireIdle(root);if(sourceLease)verifyStateLease(root,sourceLease);else unlockSource=stateLease(root,'state-backup');requireIdle(root);
  const supervisor=join(root,'supervisor.lock');writeFileSync(supervisor,JSON.stringify({pid:process.pid,role:'state-backup'}),{flag:'wx',mode:0o600});unlockSupervisor=()=>unlinkSync(supervisor);
  for(const dir of ['objects','manifests','requests']){const p=join(store,dir);if(!existsSync(p))mkdirSync(p,{mode:0o700});privateDir(p);}
  const requestPath=join(store,'requests',requestId+'.json');
  if(existsSync(requestPath)){const old=json(requestPath);if(old.source_root!==root)fail('backup_request_conflict');if(old.retired)fail('backup_edition_retired');return {...inspectBackupHeld({store,digest:old.digest}),replayed:true};}
  const before=sourceInventory(root),info=databaseInfo(root);
  const manifest={schema:'hapa.state-backup/v1',state_contract:'hapa.harness-state/v1',source_root:root,created_at:new Date().toISOString(),journal:info,files:before.files,source_bytes:before.bytes,excluded:[...ignored],configuration_policy:'historical configuration only; grants require current owner binding',owner_data:'canonical references only; external owner databases and model/media sources are not copied'};
  const body=Buffer.from(JSON.stringify(manifest)),digest=hash(body);if(body.length>BACKUP_LIMITS.manifest_bytes)fail('backup_manifest_capacity');
  const retained=scan(store).bytes,missing=before.files.filter(f=>!existsSync(join(store,'objects',f.sha256)));if(retained+missing.reduce((n,f)=>n+f.bytes,0)+2*body.length+65536>BACKUP_LIMITS.store_bytes)fail('backup_store_capacity');
  // Freeze the plan before copying; retries use the same plan rather than a new edition.
  const planPath=join(store,'requests',requestId+'.plan');
  let plan=manifest;
  if(existsSync(planPath)){plan=json(planPath);if(plan.source_root!==root||JSON.stringify(plan.journal)!==JSON.stringify(info)||JSON.stringify(plan.files)!==JSON.stringify(before.files))fail('backup_frozen_source_changed');}
  else durable(planPath,body);
  if(readdirSync(join(store,'manifests')).filter(p=>p.endsWith('.json')).length>=BACKUP_LIMITS.editions&&!existsSync(join(store,'manifests',hash(JSON.stringify(plan))+'.json')))fail('backup_retention_review_required');
  for(const f of plan.files){const p=join(store,'objects',f.sha256);if(existsSync(p)){if(hash(regular(p))!==f.sha256)fail('backup_object_corrupt');continue;}const bytes=regular(join(root,f.path));if(hash(bytes)!==f.sha256)fail('backup_source_changed');durable(p,bytes);fault('object_committed',f.path);}
  if(JSON.stringify(sourceInventory(root).files)!==JSON.stringify(plan.files)||JSON.stringify(databaseInfo(root))!==JSON.stringify(info))fail('backup_source_changed');
  const finalBody=Buffer.from(JSON.stringify(plan)),finalDigest=hash(finalBody);durable(join(store,'manifests',finalDigest+'.json'),finalBody);fault('manifest_committed');
  durable(requestPath,JSON.stringify({source_root:root,digest:finalDigest}));durable(join(store,'latest.json'),JSON.stringify({digest:finalDigest}));
  return {...inspectBackupHeld({store,digest:finalDigest}),replayed:false};
 }finally{unlockSupervisor?.();unlockSource?.();unlock();}
}
export function inspectBackup({store,digest}){store=safeRoot(store);const release=stateLease(store,'backup-reader');try{return inspectBackupHeld({store,digest});}finally{release();}}
function inspectBackupHeld({store,digest}){
 store=safeRoot(store);if(!/^[a-f0-9]{64}$/.test(digest??''))fail('backup_digest_required');
 privateDir(join(store,'manifests'));privateDir(join(store,'objects'));const body=regular(join(store,'manifests',digest+'.json'),BACKUP_LIMITS.manifest_bytes);if(hash(body)!==digest)fail('backup_manifest_digest');const m=JSON.parse(body);
 if(m.schema!=='hapa.state-backup/v1'||m.state_contract!=='hapa.harness-state/v1'||!Array.isArray(m.files)||m.files.length>BACKUP_LIMITS.files||typeof m.source_root!=='string'||!m.source_root.startsWith('/'))fail('backup_manifest_contract');
 let bytes=0;const seen=new Set();for(const f of m.files){if(!safePath(f.path)||seen.has(f.path)||ignored.has(f.path)||!Number.isSafeInteger(f.bytes)||f.bytes<0||!/^[a-f0-9]{64}$/.test(f.sha256??''))fail('backup_member');seen.add(f.path);const b=regular(join(store,'objects',f.sha256));if(b.length!==f.bytes||hash(b)!==f.sha256)fail('backup_object_corrupt');bytes+=b.length;}
 if(bytes!==m.source_bytes||bytes>BACKUP_LIMITS.source_bytes||!seen.has('journal.db'))fail('backup_source_capacity');
 return {digest,verified:true,files:m.files.length,source_bytes:bytes,journal:m.journal,source_root:m.source_root,store_bytes:scan(store).bytes,manifest:m};
}
export function restoreBackup({store,digest,target,fault=()=>{}}){
 store=safeRoot(store);const storeLease=stateLease(store,'backup-reader');try{
 if(existsSync(join(store,'retirement.pending.json')))fail('backup_retirement_pending');
 const inspected=inspectBackupHeld({store,digest});target=safeRoot(target,{create:true});if(!separate(store,target)||!separate(target,store)||!separate(inspected.source_root,target)||!separate(target,inspected.source_root))fail('restore_root_overlap');
 const lease=stateLease(target,'state-restore',{backup_digest:digest,store_root:store});try{
  const marker=join(target,'recovery.json');
  if(existsSync(marker)){const prior=json(marker);if(prior.backup_digest!==digest||!['restoring','reconciliation_required'].includes(prior.state))fail('restore_target_consumed');}
  else{if(readdirSync(target).some(p=>p!=='state-operation.lock'))fail('restore_target_not_empty');durable(marker,JSON.stringify({schema:'hapa.state-recovery/v1',state:'restoring',backup_digest:digest,source_root:inspected.source_root}));}
  for(const f of inspected.manifest.files){const path=f.path.startsWith('private/')?'recovery-configuration/'+f.path.slice(8):f.path;if(['recovery.json','superseded.json'].includes(path)||path.startsWith('recovery-configuration/')){if(!f.path.startsWith('private/'))fail('restore_reserved_path');}
   parent(target,path);const dest=join(target,path);if(existsSync(dest)){if(hash(regular(dest))!==f.sha256)fail('restore_existing_file_changed');continue;}durable(dest,regular(join(store,'objects',f.sha256)));fault('file_restored',path);
  }
  // Keep historical absolute paths and immutable event bytes intact. Runtime
  // resolution uses this origin map; no source identity or owner record is edited.
  const result={schema:'hapa.state-recovery/v1',state:'reconciliation_required',backup_digest:digest,source_root:inspected.source_root,target_root:target,source_inventory_digest:hash(JSON.stringify(inspected.manifest.files)),journal:databaseInfo(target),configuration:'quarantined; explicit current owner bindings required',automatic_work:false,external_owner_backup:false};
  if(JSON.stringify(result.journal)!==JSON.stringify(inspected.journal))fail('restore_journal_mismatch');durable(marker,JSON.stringify(result));
  const proofs=join(store,'restore-proofs');if(!existsSync(proofs))mkdirSync(proofs,{mode:0o700});privateDir(proofs);
  const proof={schema:'hapa.backup-restore-proof/v1',digest,target_root:target,source_inventory_digest:result.source_inventory_digest,journal:result.journal,files:inspected.files,source_bytes:inspected.source_bytes,verified_at:new Date().toISOString()};
  if(scan(store).bytes+Buffer.byteLength(JSON.stringify(proof))+65536>BACKUP_LIMITS.store_bytes)fail('backup_store_capacity');
  durable(join(proofs,digest+'.json'),JSON.stringify(proof));return result;
 }finally{lease();}
 }finally{storeLease();}
}

// Explicit recovery only after the exact owner PID is absent. No process is
// killed, no ordinary supervisor/vision lock is removed, and no work is retried.
export function recoverBackup({store,root,target}){
 const sourceOnly=!target&&!store;const base=safeRoot(target??store??root),primary=join(base,'state-operation.lock');
 const held=json(primary,4096),allowed=target?['state-restore','state-activate']:sourceOnly?['state-backup']:['backup-store','backup-reader','backup-retention'];
 if(!allowed.includes(held.role)||!Number.isSafeInteger(held.pid)||held.pid<1)fail('backup_lock_not_owned');
 try{process.kill(held.pid,0);fail('backup_owner_running');}catch(e){if(e.code!=='ESRCH')throw e;}
 if(held.role==='backup-store'&&safeRoot(root)!==held.source_root)fail('backup_recovery_scope');
 const paths=[[primary,held.role]];
 if(held.role==='state-restore'&&held.store_root)paths.push([join(safeRoot(held.store_root),'state-operation.lock'),'backup-reader']);
 if(held.role==='backup-store')paths.push([join(root,'state-operation.lock'),'state-backup'],[join(root,'supervisor.lock'),'state-backup']);
 if(held.role==='state-activate'){
  paths.push([join(base,'supervisor.lock'),'state-activate']);
  if(existsSync(held.source_root)){const source=safeRoot(held.source_root);paths.push([join(source,'state-operation.lock'),'state-activate'],[join(source,'supervisor.lock'),'state-activate']);}
 }
 const found=[];for(const [path,role] of paths)if(existsSync(path)){const value=json(path,4096);if(value.pid===held.pid&&value.role===role)found.push({path,value});}
 for(const f of found){if(JSON.stringify(json(f.path,4096))!==JSON.stringify(f.value))fail('backup_lock_changed');unlinkSync(f.path);flush(dirname(f.path));}return {recovered:true,prior_pid:held.pid,locks:found.length,automatic_retry:false};
}
export function activateRestore({target,digest}){
 target=safeRoot(target);const marker=join(target,'recovery.json'),r=json(marker);
 if(r.backup_digest!==digest||!['reconciliation_required','activated'].includes(r.state))fail('restore_activation_state');if(r.state==='activated')return {...r,replayed:true};
 const leases=[],supervisors=[];try{
  leases.push(stateLease(target,'state-activate',{source_root:r.source_root,backup_digest:digest}));
  const hold=root=>{const p=join(root,'supervisor.lock');try{writeFileSync(p,JSON.stringify({pid:process.pid,role:'state-activate'}),{flag:'wx',mode:0o600});}catch(e){if(e.code==='EEXIST')fail('restore_supervisor_must_be_closed');throw e;}supervisors.push(p);};
  hold(target);
  if(existsSync(r.source_root)){
   const source=safeRoot(r.source_root);leases.push(stateLease(source,'state-activate'));hold(source);
   if(existsSync(join(source,'vision','worker.lock')))fail('restore_vision_must_be_closed');
   const current=databaseInfo(source);if(JSON.stringify(current.head)!==JSON.stringify(r.journal.head)||hash(JSON.stringify(sourceInventory(source).files.filter(f=>f.path!=='superseded.json')))!==r.source_inventory_digest)fail('restore_source_advanced');
   const fence=join(source,'superseded.json'),value={schema:'hapa.state-superseded/v1',target_root:target,backup_digest:digest};
   if(existsSync(fence)&&JSON.stringify(json(fence))!==JSON.stringify(value))fail('restore_source_already_superseded');durable(fence,JSON.stringify(value));
  }
  const active={...r,state:'activated',activated_at:new Date().toISOString(),journal_at_activation:databaseInfo(target),authority:'current external owner bindings required; historical grants are not activated',recovery_gap:'Only the frozen backup edition is restored; later unavailable source work is unknown'};
  durable(marker,JSON.stringify(active));return active;
 }finally{for(const p of supervisors.toReversed())unlinkSync(p);for(const release of leases.toReversed())release();}
}
// Reserve direct-writer exclusion before requesting the authenticated supervisor
// fence. One request, bounded exit observation, no signal, process start or retry.
export async function withQuiescedState({root},operation){
 root=safeRoot(root);if(typeof operation!=='function')fail('backup_operation_required');
 const sourceLease=stateLease(root,'state-backup');try{
  const endpoint=json(join(root,'endpoint.json'),4096),url=new URL(endpoint.url);
  if(url.protocol!=='http:'||url.hostname!=='127.0.0.1'||url.username||url.password||url.search||url.hash||url.pathname!=='/'||!Number.isSafeInteger(endpoint.pid)||endpoint.pid<1||endpoint.pid===process.pid)fail('backup_supervisor_identity');
  process.kill(endpoint.pid,0);if(scan(root,{source:true,allowUnsettled:true}).bytes>BACKUP_LIMITS.source_bytes)fail('backup_capacity');
  const token=regular(join(root,'operator.token'),1024).toString('utf8');
  const response=await fetch(endpoint.url+'/v1/harness/quiesce',{method:'POST',redirect:'error',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({lease_nonce:sourceLease.nonce}),signal:AbortSignal.timeout(10000)});
  const answer=await response.json();if(response.status!==202||!answer.dispatch_fenced)fail(answer.error??'backup_quiesce_refused');
  let exited=false;for(let i=0;i<100;i++){try{process.kill(endpoint.pid,0);}catch(e){if(e.code!=='ESRCH')throw e;exited=true;break;}await new Promise(r=>setTimeout(r,100));}
  if(!exited||existsSync(join(root,'supervisor.lock')))fail('backup_shutdown_unconfirmed');
  return await operation({root,sourceLease,closed_supervisor_pid:endpoint.pid});
 }finally{sourceLease();}
}
export async function createLiveBackup(input){return withQuiescedState(input,({sourceLease})=>createBackup({...input,sourceLease}));}

// Explicit, reviewed generation retirement. Plan is read-only except its bounded
// lease. Apply consumes that exact plan; startup never cleans up backups.
function retirementId(id){if(!/^[A-Za-z0-9_-]{1,80}$/.test(id??''))fail('backup_retirement_id');}
function retentionReferences(store,retireDigest,retiredRequests){
 const protectedObjects=new Set(),references=[];
 for(const name of readdirSync(join(store,'manifests')).filter(n=>n.endsWith('.json')).sort()){
  const digest=name.slice(0,-5);if(digest===retireDigest)continue;
  const b=inspectBackupHeld({store,digest});references.push(['manifest',digest]);for(const f of b.manifest.files)protectedObjects.add(f.sha256);
 }
 for(const name of readdirSync(join(store,'requests')).filter(n=>n.endsWith('.plan')).sort()){
  const id=name.slice(0,-5);if(retiredRequests.includes(id))continue;
  const receipt=join(store,'requests',id+'.json');if(existsSync(receipt)){const r=json(receipt);if(!r.retired&&!existsSync(join(store,'manifests',r.digest+'.json')))fail('backup_reference_missing');continue;}
  const p=json(join(store,'requests',name));if(!Array.isArray(p.files))fail('backup_plan_contract');
  if(hash(JSON.stringify(p))===retireDigest)fail('backup_retirement_unresolved_request');
  references.push(['unfinished-plan',id,hash(JSON.stringify(p))]);
  for(const f of p.files){if(!/^[a-f0-9]{64}$/.test(f.sha256??''))fail('backup_plan_contract');protectedObjects.add(f.sha256);}
 }
 return {protectedObjects,digest:hash(JSON.stringify(references))};
}
function replacementProof(store,keep){
 const path=join(store,'restore-proofs',keep.digest+'.json');if(!existsSync(path))fail('backup_replacement_restore_required');const p=json(path);
 if(p.schema!=='hapa.backup-restore-proof/v1'||p.digest!==keep.digest||p.source_inventory_digest!==hash(JSON.stringify(keep.manifest.files))||JSON.stringify(p.journal)!==JSON.stringify(keep.journal)||p.files!==keep.files||p.source_bytes!==keep.source_bytes)fail('backup_replacement_restore_invalid');
 return hash(regular(path,BACKUP_LIMITS.manifest_bytes));
}
function retirementPlanHeld({store,retireDigest,keepDigest,requestId}){
 retirementId(requestId);if(existsSync(join(store,'retirement.pending.json')))fail('backup_retirement_pending');
 if(retireDigest===keepDigest)fail('backup_keep_required');
 const old=inspectBackupHeld({store,digest:retireDigest}),keep=inspectBackupHeld({store,digest:keepDigest});
 if(old.source_root!==keep.source_root||json(join(store,'latest.json')).digest!==keepDigest)fail('backup_replacement_scope');
 const proofDigest=replacementProof(store,keep),retiredRequests=[];
 for(const name of readdirSync(join(store,'requests')).filter(n=>n.endsWith('.json')).sort()){
  const r=json(join(store,'requests',name));if(r.digest===retireDigest&&!r.retired)retiredRequests.push(name.slice(0,-5));
 }
 const refs=retentionReferences(store,retireDigest,retiredRequests),unique=new Map(old.manifest.files.map(f=>[f.sha256,f.bytes]));
 const removeObjects=[...unique].filter(([digest])=>!refs.protectedObjects.has(digest)).sort(([a],[b])=>a.localeCompare(b)).map(([digest,bytes])=>({digest,bytes}));
 const plan={schema:'hapa.backup-retirement/v1',store_root:store,source_root:old.source_root,request_id:requestId,retire_digest:retireDigest,keep_digest:keepDigest,replacement_restore_proof:proofDigest,reference_digest:refs.digest,retired_requests:retiredRequests,remove_objects:removeObjects,object_bytes:removeObjects.reduce((n,f)=>n+f.bytes,0),retired_files:old.files,retired_source_bytes:old.source_bytes};
 if(Buffer.byteLength(JSON.stringify(plan))>BACKUP_LIMITS.manifest_bytes)fail('backup_retirement_capacity');return {plan,plan_digest:hash(JSON.stringify(plan))};
}
export function planBackupRetirement(input){
 const store=safeRoot(input.store),release=stateLease(store,'backup-reader');try{return {...retirementPlanHeld({...input,store}),destructive_action_performed:false};}finally{release();}
}
export function retireBackup({store,retireDigest,keepDigest,requestId,planDigest,fault=()=>{}}){
 store=safeRoot(store);retirementId(requestId);if(!/^[a-f0-9]{64}$/.test(planDigest??''))fail('backup_retirement_plan_required');
 const release=stateLease(store,'backup-retention');try{
  const receipts=join(store,'retirements'),receiptPath=join(receipts,requestId+'.json'),pending=join(store,'retirement.pending.json');
  if(existsSync(receiptPath)){const r=json(receiptPath);if(r.plan_digest!==planDigest||r.retire_digest!==retireDigest||r.keep_digest!==keepDigest)fail('backup_retirement_request_conflict');if(existsSync(pending)){const p=json(pending);if(p.plan_digest===planDigest){unlinkSync(pending);flush(store);}}return {...r,replayed:true};}
  let frozen;
  if(existsSync(pending)){frozen=json(pending);if(frozen.plan_digest!==planDigest||frozen.plan.request_id!==requestId||frozen.plan.retire_digest!==retireDigest||frozen.plan.keep_digest!==keepDigest)fail('backup_retirement_pending');}
  else{
   frozen=retirementPlanHeld({store,retireDigest,keepDigest,requestId});if(frozen.plan_digest!==planDigest)fail('backup_retirement_plan_changed');
   const bytes=Buffer.byteLength(JSON.stringify(frozen));if(scan(store).bytes+2*bytes+frozen.plan.retired_requests.length*1024+65536>BACKUP_LIMITS.store_bytes)fail('backup_store_capacity');
   durable(pending,JSON.stringify(frozen));fault('retirement_intent_committed');
  }
  const p=frozen.plan;if(hash(JSON.stringify(p))!==planDigest||p.store_root!==store)fail('backup_retirement_plan_corrupt');
  const keep=inspectBackupHeld({store,digest:keepDigest});if(json(join(store,'latest.json')).digest!==keepDigest||keep.source_root!==p.source_root||replacementProof(store,keep)!==p.replacement_restore_proof)fail('backup_replacement_changed');
  const refs=retentionReferences(store,retireDigest,p.retired_requests);if(refs.digest!==p.reference_digest||p.remove_objects.some(f=>refs.protectedObjects.has(f.digest)))fail('backup_references_changed');
  // Tombstone exact old request identities before removing their payloads, so an
  // old retry cannot manufacture a new snapshot or resurrect a retired edition.
  for(const id of p.retired_requests)durable(join(store,'requests',id+'.json'),JSON.stringify({source_root:p.source_root,digest:retireDigest,retired:true,replacement:keepDigest,retirement_request:requestId,plan_digest:planDigest}));
  const manifest=join(store,'manifests',retireDigest+'.json');if(existsSync(manifest)){if(hash(regular(manifest,BACKUP_LIMITS.manifest_bytes))!==retireDigest)fail('backup_manifest_digest');unlinkSync(manifest);flush(dirname(manifest));}fault('retirement_manifest_removed');
  for(const id of p.retired_requests){const path=join(store,'requests',id+'.plan');if(existsSync(path)){if(hash(regular(path,BACKUP_LIMITS.manifest_bytes))!==retireDigest)fail('backup_retired_plan_changed');unlinkSync(path);flush(dirname(path));}}
  for(const f of p.remove_objects){const path=join(store,'objects',f.digest);if(existsSync(path)){const b=regular(path);if(b.length!==f.bytes||hash(b)!==f.digest)fail('backup_retired_object_changed');unlinkSync(path);flush(dirname(path));fault('retirement_object_removed',f.digest);}}
  if(!existsSync(receipts))mkdirSync(receipts,{mode:0o700});privateDir(receipts);
  const result={schema:'hapa.backup-retirement-receipt/v1',request_id:requestId,plan_digest:planDigest,retire_digest:retireDigest,keep_digest:keepDigest,retired_files:p.retired_files,retired_source_bytes:p.retired_source_bytes,removed_objects:p.remove_objects.length,removed_object_bytes:p.object_bytes,replacement_restore_proof:p.replacement_restore_proof,completed_at:new Date().toISOString(),replayed:false};
  inspectBackupHeld({store,digest:keepDigest});durable(receiptPath,JSON.stringify(result));fault('retirement_receipt_committed');unlinkSync(pending);flush(store);return result;
 }finally{release();}
}
