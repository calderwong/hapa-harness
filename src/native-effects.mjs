import {openSync,closeSync,writeFileSync,readFileSync,fsyncSync,fstatSync,lstatSync,realpathSync,existsSync,readdirSync,linkSync,unlinkSync,constants} from 'node:fs';
import {resolve,join} from 'node:path';
import {canonical,hash,identifier,fail} from './contract.mjs';
import {assertSecretFree} from './secret-boundary.mjs';

function read(path,max){
 if(realpathSync(path)!==resolve(path))fail('native_effect_boundary');
 const fd=openSync(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
 try{const s=fstatSync(fd);if(!s.isFile()||s.size>max||(s.mode&0o077)||s.uid!==process.getuid())fail('native_effect_boundary');const b=readFileSync(fd);if(b.length>max)fail('native_effect_boundary');return b;}finally{closeSync(fd);}
}
function flushDirectory(root){const fd=openSync(root,'r');try{fsyncSync(fd);}finally{closeSync(fd);}}
function create(path,bytes){const fd=openSync(path,constants.O_WRONLY|constants.O_CREAT|constants.O_EXCL|constants.O_NOFOLLOW,0o600);try{writeFileSync(fd,bytes);fsyncSync(fd);}finally{closeSync(fd);}}
function metadata(path,value){const pending=path+'.pending',root=resolve(path,'..');create(pending,canonical(value));linkSync(pending,path);flushDirectory(root);unlinkSync(pending);flushDirectory(root);}
const receiptFor=({operation_id,artifact,content_digest,bytes})=>({operation_id,artifact,content_digest,bytes});

// The model cannot choose a path. One bounded staging inode is linked into the
// fixed artifact name without overwrite. Intent precedes every filesystem effect;
// a crash never exposes a partially written result.txt as a completed artifact.
export function writeNativeResult(root,effectRoot,{runId,callId,text},emit){
 identifier(runId);assertSecretFree(text);
 if(typeof callId!=='string'||callId.length>512||typeof text!=='string'||Buffer.byteLength(text)>16384)fail('native_artifact_bound');
 if(realpathSync(root)!==resolve(root)||realpathSync(effectRoot)!==resolve(effectRoot))fail('native_effect_boundary');
 const operation=hash({run:runId,call:callId}),path=join(effectRoot,'result.txt'),receiptPath=join(root,operation+'.json'),intentPath=join(root,operation+'.effect.json'),stage=join(root,operation+'.artifact.pending');
 const intent={schema:'hapa.native-effect/v1',operation_id:operation,run_id:runId,artifact:'result.txt',artifact_root_run_id:effectRoot.split('/').at(-1),content_digest:hash(text),bytes:Buffer.byteLength(text)};
 const receipt=receiptFor(intent);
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
  const path=join(nativeRoot,intent.artifact_root_run_id,'result.txt'),receiptPath=join(root,intent.operation_id+'.json');
  let state='not_published',body=null,receipt=null;
  if(existsSync(path)){
   const bytes=read(path,16384);body=bytes.toString('utf8');assertSecretFree(body);
   if(bytes.length!==intent.bytes||!Buffer.from(body).equals(bytes)||hash(body)!==intent.content_digest)fail('native_effect_conflict');
   state='published_receipt_missing';
   if(existsSync(receiptPath)){
    receipt=JSON.parse(read(receiptPath,4096));if(hash(receipt)!==hash(receiptFor(intent)))fail('native_effect_conflict');state='committed';
   }
  }else if(existsSync(receiptPath))fail('native_effect_conflict');
  return {operation_id:intent.operation_id,intent_digest:hash(intent),state,artifact:'result.txt',content_digest:intent.content_digest,bytes:intent.bytes,body,receipt,semantic_acceptance:'not_evaluated'};
 });
}

// Called only after the supervisor verifies the current grants and the
// append-only tool intent. A published artifact still has its staging link
// until the receipt is durable. Never publish a merely prepared artifact.
export function recoverNativeReceipt(nativeRoot,runId,effect){
 const root=join(nativeRoot,identifier(runId)),op=effect.operation_id;
 const conflict=()=>fail('native_effect_conflict',undefined,409);
 if(!/^[a-f0-9]{64}$/.test(op))conflict();
 const intent=JSON.parse(read(join(root,op+'.effect.json'),4096));
 if(hash(intent)!==effect.intent_digest||intent.run_id!==runId||intent.operation_id!==op||
    intent.artifact!=='result.txt'||hash(receiptFor(intent))!==hash(receiptFor(effect)))conflict();
 const stage=join(root,op+'.artifact.pending');
 const artifact=join(nativeRoot,identifier(intent.artifact_root_run_id),'result.txt');
 const receipt=join(root,op+'.json'),pending=receipt+'.pending';
 const samePair=(a,b)=>{
  const x=lstatSync(a),y=lstatSync(b);
  if(!x.isFile()||!y.isFile()||x.dev!==y.dev||x.ino!==y.ino||x.nlink!==2)conflict();
 };
 const data=read(artifact,16384);
 if(!data.equals(Buffer.from(effect.body))||hash(effect.body)!==intent.content_digest)conflict();
 const encoded=Buffer.from(canonical(receiptFor(intent)));
 const staged=existsSync(stage);
 if(staged)samePair(stage,artifact);
 // A second interruption can leave a fsynced pending receipt, both names,
 // or the final receipt alone before the journal commit. Reuse exact bytes.
 if(existsSync(pending)&&!read(pending,4096).equals(encoded))conflict();
 if(!existsSync(receipt)){
  if(!staged||effect.state!=='published_receipt_missing')conflict();
  flushDirectory(resolve(artifact,'..'));
  if(!existsSync(pending))create(pending,encoded);
  else{
   if(lstatSync(pending).nlink!==1)conflict();
   const fd=openSync(pending,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
   try{fsyncSync(fd);}finally{closeSync(fd);}
  }
  linkSync(pending,receipt);
 }
 if(!read(receipt,4096).equals(encoded))conflict();
 flushDirectory(root);
 if(existsSync(pending)){samePair(pending,receipt);unlinkSync(pending);}
 if(staged)unlinkSync(stage);
 flushDirectory(root);
}
