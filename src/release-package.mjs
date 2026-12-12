import {assertSecretFree} from './secret-boundary.mjs';
import {createHash,randomUUID} from 'node:crypto';
import {existsSync,lstatSync,readdirSync,readFileSync,writeFileSync,mkdirSync,openSync,closeSync,fstatSync,fsyncSync,renameSync,unlinkSync,constants,realpathSync} from 'node:fs';
import {resolve,join,dirname,basename,relative,sep} from 'node:path';
import {pathToFileURL} from 'node:url';

export const RELEASE_LIMITS=Object.freeze({source_bytes:4194304,file_bytes:1048576,bundle_bytes:8388608,installation_bytes:16777216,files:128,releases:2,operations:64});
const schema='hapa.source-package/v1',stateContract='hapa.harness-state/v1';
const digest=x=>createHash('sha256').update(x).digest('hex');
function refuse(code){throw Object.assign(Error(code),{code});}
function exact(value,keys){if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(k=>!keys.includes(k)))refuse('release_shape');}
function regular(path,max){const fd=openSync(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);try{const s=fstatSync(fd);if(!s.isFile()||s.size>max)refuse('release_file_bound');return readFileSync(fd);}finally{closeSync(fd);}}
function json(path,max=1048576){return JSON.parse(regular(path,max));}
function directory(path){const s=lstatSync(path);if(!s.isDirectory()||s.isSymbolicLink())refuse('release_directory');}
function privateDirectory(path){directory(path);const s=lstatSync(path);if(s.uid!==process.getuid()||(s.mode&0o077))refuse('release_private_root');}
function cleanPath(path){return /^(src\/[a-z0-9-]+\.mjs|public\/(app\.js|index\.html|style\.css)|profiles\/[a-zA-Z0-9._-]+\.(json|yaml)|scripts\/(pack-context\.py|release\.mjs|state\.mjs)|licenses\/[a-zA-Z0-9._-]+|docs\/[a-zA-Z0-9._-]+\.md|LICENSE|LICENSING\.md|README\.md|AGENTS\.md|package\.json)$/.test(path);}
function inventory(root,prefix=''){
 const out=[];for(const name of readdirSync(join(root,prefix))){const path=prefix?prefix+'/'+name:name,s=lstatSync(join(root,path));if(s.isSymbolicLink())refuse('release_symlink');if(s.isDirectory())out.push(...inventory(root,path));else if(s.isFile())out.push(path);else refuse('release_special_file');if(out.length>512)refuse('release_inventory_bound');}return out.sort();
}
function flushDir(path){const fd=openSync(path,'r');try{fsyncSync(fd);}finally{closeSync(fd);}}
function durable(path,body){const part=path+'.pending';if(existsSync(part)&&!lstatSync(part).isFile())refuse('release_pending_type');const fd=openSync(part,constants.O_WRONLY|constants.O_CREAT|constants.O_TRUNC|constants.O_NOFOLLOW,0o600);try{writeFileSync(fd,body);fsyncSync(fd);}finally{closeSync(fd);}renameSync(part,path);flushDir(dirname(path));}
function bytes(root){let n=0;for(const p of inventory(root))n+=lstatSync(join(root,p)).size;return n;}
function within(root,path){const rel=relative(root,path);return rel===''||(!rel.startsWith('..'+sep)&&rel!=='..'&&!rel.startsWith(sep));}
function safeParents(root,path){let p=root;for(const part of path.split('/').slice(0,-1)){p=join(p,part);if(!existsSync(p))mkdirSync(p,{mode:0o700});directory(p);}}

export function buildPackage(root){
 root=realpathSync(root);
 const metadata=JSON.parse(regular(join(root,'package.json'),65536));
 if(metadata.hapa?.state_contract!==stateContract||metadata.private!==true)refuse('release_source_state_contract');
 // The reviewed, exact npm file inventory is also the installation inventory.
 // A new file under docs, profiles or src must never enter by name pattern alone.
 const paths=metadata.files;
 if(!Array.isArray(paths)||paths.length>RELEASE_LIMITS.files||new Set(paths).size!==paths.length||
    paths.some(p=>typeof p!=='string'||!cleanPath(p)))refuse('release_inventory_bound');
 let sourceBytes=0;
 const files=paths.sort().map(path=>{
  safeSourceParents(root,path);
  const body=regular(join(root,path),RELEASE_LIMITS.file_bytes);
  sourceBytes+=body.length;
  if(sourceBytes>RELEASE_LIMITS.source_bytes)refuse('release_source_bound');
  const source=body.toString('utf8');
  assertSecretFree(source);
  if(/\/(?:Users|home|Volumes)\/[^/\s]+\/|\/private\/(?:var|tmp)\/|(?:https?|wss?):\/\/(?:localhost|127\.0\.0\.1|10(?:\.\d+){3}|192\.168(?:\.\d+){2}|172\.(?:1[6-9]|2\d|3[01])(?:\.\d+){2}):\d{2,5}\b/i.test(source))
   refuse('release_private_reference');
  return {path,bytes:body.length,sha256:digest(body),body:body.toString('base64')};
 });
 const pkg={schema,state_contract:metadata.hapa.state_contract,version:metadata.version,files};const body=Buffer.from(JSON.stringify(pkg));validatePackage(body,digest(body));return {body,sha256:digest(body),files:files.length,source_bytes:files.reduce((n,f)=>n+f.bytes,0)};
}
function safeSourceParents(root,path){let p=root;for(const part of path.split('/').slice(0,-1)){p=join(p,part);directory(p);}}
export function validatePackage(body,expectedDigest){
 if(!/^[a-f0-9]{64}$/.test(expectedDigest??'')||body.length>RELEASE_LIMITS.bundle_bytes||digest(body)!==expectedDigest)refuse('release_digest_mismatch');
 const pkg=JSON.parse(body);exact(pkg,['schema','state_contract','version','files']);if(pkg.schema!==schema||pkg.state_contract!==stateContract||typeof pkg.version!=='string'||pkg.version.length>100||!Array.isArray(pkg.files)||pkg.files.length>RELEASE_LIMITS.files)refuse('release_contract');
 const seen=new Set();let total=0;for(const f of pkg.files){exact(f,['path','bytes','sha256','body']);if(typeof f.path!=='string'||!cleanPath(f.path)||seen.has(f.path)||typeof f.body!=='string'||!Number.isSafeInteger(f.bytes)||f.bytes<0||f.bytes>RELEASE_LIMITS.file_bytes)refuse('release_member');seen.add(f.path);const decoded=Buffer.from(f.body,'base64');if(decoded.toString('base64')!==f.body||decoded.length!==f.bytes||digest(decoded)!==f.sha256)refuse('release_member_digest');total+=f.bytes;}
 if(total>RELEASE_LIMITS.source_bytes)refuse('release_source_bound');
 for(const p of ['src/server.mjs','src/cli.mjs','src/build-provenance.mjs','public/app.js','public/index.html','public/style.css','package.json','scripts/pack-context.py','scripts/release.mjs','scripts/state.mjs','profiles/local.json','docs/PACKAGING.md','docs/UPSTREAM_PROVENANCE.md','docs/BUILD_STATE.md'])if(!seen.has(p))refuse('release_required_member');
 return {pkg,source_bytes:total,digest:expectedDigest};
}
export function writePackage(root,output){const built=buildPackage(root);const fd=openSync(output,'wx',0o600);try{writeFileSync(fd,built.body);fsyncSync(fd);}finally{closeSync(fd);}flushDir(dirname(resolve(output)));return {output:resolve(output),sha256:built.sha256,files:built.files,source_bytes:built.source_bytes,bundle_bytes:built.body.length};}

function manifest(pkg){return {...pkg,files:pkg.files.map(({body,...f})=>f)};}
function checkRelease(root,id){
 if(!/^[a-f0-9]{64}$/.test(id))refuse('release_id');directory(join(root,'releases'));const dir=join(root,'releases',id);directory(dir);const m=json(join(dir,'release.json'));
 // The trusted package digest is bound to the exact reconstructed serialization.
 exact(m,['schema','state_contract','version','files']);if(!Array.isArray(m.files)||m.files.length>RELEASE_LIMITS.files)refuse('release_manifest');
 const pkg={...m,files:m.files.map(f=>{exact(f,['path','bytes','sha256']);if(typeof f.path!=='string'||!cleanPath(f.path))refuse('release_member');safeSourceParents(dir,f.path);return {...f,body:regular(join(dir,f.path),RELEASE_LIMITS.file_bytes).toString('base64')};})};validatePackage(Buffer.from(JSON.stringify(pkg)),id);
 const expected=['release.json',...m.files.map(f=>f.path)].sort();if(JSON.stringify(inventory(dir))!==JSON.stringify(expected))refuse('release_unexpected_file');return {dir,manifest:m};
}
function lock(path,metadata={}){const nonce=randomUUID();let fd;try{fd=openSync(path,'wx',0o600);}catch(e){if(e.code==='EEXIST')refuse('release_locked');throw e;}try{writeFileSync(fd,JSON.stringify({pid:process.pid,nonce,role:'release-manager',...metadata}));fsyncSync(fd);}finally{closeSync(fd);}flushDir(dirname(path));return ()=>{const found=json(path,1024);if(found.nonce!==nonce)refuse('release_lock_changed');unlinkSync(path);flushDir(dirname(path));};}
function rootState(root){return existsSync(join(root,'installation.json'))?json(join(root,'installation.json')):null;}
function identity(root,stateRoot){root=resolve(root);root=join(realpathSync(dirname(root)),basename(root));stateRoot=realpathSync(stateRoot);privateDirectory(stateRoot);if(within(root,stateRoot)||within(stateRoot,root))refuse('release_state_overlap');return {root,stateRoot};}
function initialize(root){
 if(!existsSync(root)){mkdirSync(root,{mode:0o700});flushDir(dirname(root));}privateDirectory(root);
 if(!existsSync(join(root,'owner.json'))){if(readdirSync(root).some(p=>p!=='owner.json.pending'))refuse('release_unowned_directory');durable(join(root,'owner.json'),JSON.stringify({schema:'hapa.installation/v1'}));}
 if(json(join(root,'owner.json')).schema!=='hapa.installation/v1')refuse('release_owner');
 if(!existsSync(join(root,'releases')))mkdirSync(join(root,'releases'),{mode:0o700});directory(join(root,'releases'));
}
function checkState(state,stateRoot){if(state&& (state.state_root!==stateRoot||state.schema!=='hapa.installation/v1'||state.state_contract!==stateContract||!Array.isArray(state.operations)))refuse('release_state_binding');}
function sameOperation(state,requestId,intent){const prior=state?.operations.find(o=>o.request_id===requestId);if(prior&&prior.intent!==intent)refuse('release_operation_conflict');return prior;}
function request(value){if(typeof value!=='string'||!/^[a-zA-Z0-9._-]{1,100}$/.test(value))refuse('release_request_id');}

export function installPackage({root,stateRoot,bundle,sha256,requestId,dryRun=false},{checkpoint=()=>{}}={}){
 request(requestId);const parsed=validatePackage(regular(bundle,RELEASE_LIMITS.bundle_bytes),sha256);({root,stateRoot}=identity(root,stateRoot));
 const intent=digest(JSON.stringify({action:'install',sha256,stateRoot}));
 if(dryRun)return {dry_run:true,sha256,files:parsed.pkg.files.length,source_bytes:parsed.source_bytes,state_root:stateRoot,installation_bytes_cap:RELEASE_LIMITS.installation_bytes};
 initialize(root);const unlock=lock(join(root,'install.lock'),{state_root:stateRoot});let unlockState;
 try{
  const state=rootState(root);checkState(state,stateRoot);const prior=sameOperation(state,requestId,intent);if(prior)return {...prior,replayed:true,current:state.current};
  if(state?.operations.length>=RELEASE_LIMITS.operations)refuse('release_history_bound');
  unlockState=lock(join(stateRoot,'supervisor.lock'));
  if(state?.current)checkRelease(root,state.current);
  const releases=readdirSync(join(root,'releases'));if(releases.some(id=>!/^[a-f0-9]{64}$/.test(id)))refuse('release_inventory');
  if(!releases.includes(sha256)&&releases.length>=RELEASE_LIMITS.releases)refuse('release_retention_hold');
  if(bytes(root)+parsed.source_bytes+RELEASE_LIMITS.file_bytes+262144>RELEASE_LIMITS.installation_bytes)refuse('release_capacity');
  const dir=join(root,'releases',sha256);if(!existsSync(dir))mkdirSync(dir,{mode:0o700});directory(dir);
  const m=manifest(parsed.pkg),mp=join(dir,'release.json');if(existsSync(mp)){if(JSON.stringify(json(mp))!==JSON.stringify(m))refuse('release_manifest_changed');}else durable(mp,JSON.stringify(m));
  checkpoint('manifest');
  for(const f of parsed.pkg.files){safeParents(dir,f.path);const path=join(dir,f.path);if(existsSync(path)){const found=regular(path,RELEASE_LIMITS.file_bytes);if(found.length!==f.bytes||digest(found)!==f.sha256)refuse('release_installed_file_changed');}else durable(path,Buffer.from(f.body,'base64'));checkpoint('file',f.path);}
  checkRelease(root,sha256);checkpoint('verified');
  const receipt={request_id:requestId,intent,action:'install',release:sha256,previous:state?.current??null,sequence:(state?.operations.length??0)+1};
  const next={schema:'hapa.installation/v1',state_contract:stateContract,state_root:stateRoot,current:sha256,previous:state?.current===sha256?state.previous:state?.current??null,operations:[...(state?.operations??[]),receipt]};
  durable(join(root,'installation.json'),JSON.stringify(next));checkpoint('activated');return {...receipt,replayed:false};
 }finally{unlockState?.();unlock();}
}
export function rollbackInstallation({root,requestId,dryRun=false}){
 request(requestId);root=realpathSync(root);privateDirectory(root);const state=rootState(root);if(!state)refuse('release_not_installed');
 const intent=digest('rollback');const prior=sameOperation(state,requestId,intent);if(prior)return {...prior,replayed:true,current:state.current};
 if(!state.previous)refuse('release_no_previous');checkRelease(root,state.previous);
 if(dryRun)return {dry_run:true,current:state.current,target:state.previous,state_root:state.state_root};
 const unlock=lock(join(root,'install.lock'));let unlockState;try{
  const current=rootState(root);if(JSON.stringify(current)!==JSON.stringify(state))refuse('release_state_changed');
  if(state.operations.length>=RELEASE_LIMITS.operations)refuse('release_history_bound');privateDirectory(state.state_root);unlockState=lock(join(state.state_root,'supervisor.lock'));
  checkRelease(root,state.current);checkRelease(root,state.previous);
  const receipt={request_id:requestId,intent,action:'rollback',release:state.previous,previous:state.current,sequence:state.operations.length+1};
  durable(join(root,'installation.json'),JSON.stringify({...state,current:state.previous,previous:state.current,operations:[...state.operations,receipt]}));return {...receipt,replayed:false};
 }finally{unlockState?.();unlock();}
}
export function inspectInstallation(root){root=realpathSync(root);privateDirectory(root);const state=rootState(root);if(!state)refuse('release_not_installed');const verified=checkRelease(root,state.current);return {...state,verified:true,entrypoint:join(verified.dir,'src/server.mjs'),bytes:bytes(root),limits:RELEASE_LIMITS};}

// Explicit recovery of our own stale locks only. No server lock is removed.
export function recoverInstallation(root){
 root=realpathSync(root);privateDirectory(root);const path=join(root,'install.lock'),entry=json(path,1024);
 if(entry.role!=='release-manager'||!Number.isSafeInteger(entry.pid)||typeof entry.nonce!=='string')refuse('release_lock_invalid');
 try{process.kill(entry.pid,0);refuse('release_owner_running');}catch(e){if(e.code!=='ESRCH')throw e;}
 const state=rootState(root),stateRoot=entry.state_root??state?.state_root;if(stateRoot){privateDirectory(stateRoot);const sp=join(stateRoot,'supervisor.lock');if(existsSync(sp)){const sl=json(sp,1024);if(sl.role!=='release-manager'||sl.pid!==entry.pid)refuse('release_state_lock_not_owned');unlinkSync(sp);flushDir(stateRoot);}}
 if(JSON.stringify(json(path,1024))!==JSON.stringify(entry))refuse('release_lock_changed');unlinkSync(path);flushDir(root);return {recovered:true,prior_pid:entry.pid,automatic_retry:false};
}

export async function runInstallation({root,port=0,bindings={}}){
 if(!Number.isSafeInteger(port)||port<0||port>65535)refuse('release_port');exact(bindings,['ownerConfig','captureConfig','avatarConfig','contextConfig','nativeConfig','gameConfig','gameMemoryConfig']);
 for(const path of Object.values(bindings)){if(typeof path!=='string'||!path.startsWith('/'))refuse('release_binding_path');regular(path,65536);}
 root=realpathSync(root);privateDirectory(root);const unlock=lock(join(root,'install.lock'));try{const state=inspectInstallation(root);const {startServer}=await import(pathToFileURL(state.entrypoint));return await startServer({root:state.state_root,port,...bindings});}finally{unlock();}
}
