import {openSync,closeSync,writeFileSync,readFileSync,fsyncSync,fstatSync,lstatSync,realpathSync,existsSync,readdirSync,linkSync,unlinkSync,constants} from 'node:fs';
import {resolve,join} from 'node:path';
import {canonical,hash,identifier,fail} from './contract.mjs';
import {assertSecretFree} from './secret-boundary.mjs';

function withPrivateFile(path,max,use){
 if(realpathSync(path)!==resolve(path))fail('native_effect_boundary');
 const fd=openSync(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
 try{
  const stat=fstatSync(fd,{bigint:true});
  if(!stat.isFile()||stat.size>max||(stat.mode&0o077n)||stat.uid!==BigInt(process.getuid()))fail('native_effect_boundary');
  return use(fd,stat);
 }finally{closeSync(fd);}
}
function read(path,max){
 return withPrivateFile(path,max,fd=>{
  const bytes=readFileSync(fd);if(bytes.length>max)fail('native_effect_boundary');return bytes;
 });
}
function flushDirectory(root){const fd=openSync(root,'r');try{fsyncSync(fd);}finally{closeSync(fd);}}
function create(path,bytes){const fd=openSync(path,constants.O_WRONLY|constants.O_CREAT|constants.O_EXCL|constants.O_NOFOLLOW,0o600);try{writeFileSync(fd,bytes);fsyncSync(fd);}finally{closeSync(fd);}}
function metadata(path,value){const pending=path+'.pending',root=resolve(path,'..');create(pending,canonical(value));linkSync(pending,path);flushDirectory(root);unlinkSync(pending);flushDirectory(root);}

// The model cannot choose a path. One bounded staging inode is linked into the
// fixed artifact name without overwrite. Intent precedes every filesystem effect;
// a crash never exposes a partially written result.txt as a completed artifact.
export function writeNativeResult(root,effectRoot,{runId,callId,text},emit){
 identifier(runId);assertSecretFree(text);
 if(typeof callId!=='string'||callId.length>512||typeof text!=='string'||Buffer.byteLength(text)>16384)fail('native_artifact_bound');
 if(realpathSync(root)!==resolve(root)||realpathSync(effectRoot)!==resolve(effectRoot))fail('native_effect_boundary');
 const operation=hash({run:runId,call:callId}),path=join(effectRoot,'result.txt'),receiptPath=join(root,operation+'.json'),intentPath=join(root,operation+'.effect.json'),stage=join(root,operation+'.artifact.pending');
 const intent={schema:'hapa.native-effect/v1',operation_id:operation,run_id:runId,artifact:'result.txt',artifact_root_run_id:effectRoot.split('/').at(-1),content_digest:hash(text),bytes:Buffer.byteLength(text)};
 const receipt={operation_id:operation,artifact:'result.txt',content_digest:intent.content_digest,bytes:intent.bytes};
 if(existsSync(receiptPath)){
  const old=JSON.parse(read(receiptPath,4096));if(hash(old)!==hash(receipt)||hash(read(path,16384).toString('utf8'))!==intent.content_digest)fail('native_effect_conflict');return old;
 }
 // An interrupted intent is inspectable, never implicitly replayable.
 if(existsSync(intentPath))fail('native_effect_reconciliation_required');
 if(existsSync(path))fail('native_effect_already_exists');
 metadata(intentPath,intent);emit('tool_intent',{operation_id:operation,tool:'write_result',content_digest:intent.content_digest,effect_intent_digest:hash(intent)});
 create(stage,text);flushDirectory(root);emit('tool_effect_prepared',{operation_id:operation,content_digest:intent.content_digest});
 linkSync(stage,path);flushDirectory(effectRoot);emit('tool_effect_published',{operation_id:operation,content_digest:intent.content_digest});
 metadata(receiptPath,receipt);emit('tool_receipt',receipt);
 unlinkSync(stage);flushDirectory(root);return receipt;
}

// Observation only: no model, retry, effect, receipt repair or lifecycle claim.
// Final-file absence does not prove that a stopped backend is quiescent.
export function inspectNativeEffects(nativeRoot,runId){
 identifier(runId);const root=join(nativeRoot,runId);
 if(!existsSync(root))return [];
 const names=readdirSync(root).filter(n=>/^[a-f0-9]{64}\.effect\.json$/.test(n));if(names.length>8)fail('native_effect_count_bound');
 return names.sort().map(name=>{
  const intent=JSON.parse(read(join(root,name),4096));
  if(intent.schema!=='hapa.native-effect/v1'||intent.run_id!==runId||name!==intent.operation_id+'.effect.json'||intent.artifact!=='result.txt'||!Number.isSafeInteger(intent.bytes)||intent.bytes<0||intent.bytes>16384||!/^[a-f0-9]{64}$/.test(intent.content_digest))fail('native_effect_intent_invalid');
  identifier(intent.artifact_root_run_id);
  if(['.','..'].includes(intent.artifact_root_run_id))fail('native_effect_boundary');
  const path=join(nativeRoot,intent.artifact_root_run_id,'result.txt'),receiptPath=join(root,intent.operation_id+'.json');
  let state='not_published',body=null,receipt=null;
  if(existsSync(path)){
   const bytes=read(path,16384);body=bytes.toString('utf8');assertSecretFree(body);
   if(bytes.length!==intent.bytes||!Buffer.from(body).equals(bytes)||hash(body)!==intent.content_digest)fail('native_effect_conflict');
   state='published_receipt_missing';
   if(existsSync(receiptPath)){
    receipt=JSON.parse(read(receiptPath,4096));if(hash(receipt)!==hash({operation_id:intent.operation_id,artifact:'result.txt',content_digest:intent.content_digest,bytes:intent.bytes}))fail('native_effect_conflict');state='committed';
   }
  }else if(existsSync(receiptPath))fail('native_effect_conflict');
  return {operation_id:intent.operation_id,intent_digest:hash(intent),state,artifact:'result.txt',content_digest:intent.content_digest,bytes:intent.bytes,body,receipt,semantic_acceptance:'not_evaluated'};
 });
}

// Publication links the operation's private staging inode into the artifact slot.
// Equal bytes alone cannot identify its writer, especially on a resumed run.
export function confirmPublishedEffect(nativeRoot,runId,effect){
 const root=join(nativeRoot,identifier(runId)),operation=effect.operation_id;
 if(effect.state!=='published_receipt_missing'||!/^[a-f0-9]{64}$/.test(operation))fail('native_recovery_unavailable',undefined,409);
 const intent=JSON.parse(read(join(root,operation+'.effect.json'),4096));
 if(hash(intent)!==effect.intent_digest||lstatSync(join(root,operation+'.json'),{throwIfNoEntry:false}))fail('native_effect_conflict',undefined,409);
 const stage=join(root,operation+'.artifact.pending'),published=join(nativeRoot,intent.artifact_root_run_id,'result.txt');
 if(!lstatSync(stage,{throwIfNoEntry:false}))fail('native_effect_writer_unconfirmed',undefined,409);
 return withPrivateFile(stage,16384,(_stageFd,source)=>withPrivateFile(published,16384,(fd,target)=>{
  if(target.dev!==source.dev||target.ino!==source.ino||target.nlink!==2n)fail('native_effect_writer_unconfirmed',undefined,409);
  const bytes=readFileSync(fd),body=bytes.toString('utf8');
  if(bytes.length!==intent.bytes||!Buffer.from(body).equals(bytes)||hash(body)!==intent.content_digest)fail('native_effect_conflict',undefined,409);
  return body;
 }));
}
