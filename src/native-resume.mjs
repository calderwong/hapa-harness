import {resolveStatePath} from './state-guard.mjs';
import {openSync,closeSync,fstatSync,readFileSync,realpathSync,readSync,writeFileSync,fsyncSync,constants,mkdirSync} from 'node:fs';import {join,resolve,dirname} from 'node:path';
import {assertSecretFree} from './secret-boundary.mjs';
import {identifier,hash,fail} from './contract.mjs';
function read(path,max){if(realpathSync(path)!==resolve(path))fail('native_resume_source_boundary');const fd=openSync(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);try{const s=fstatSync(fd);if(!s.isFile()||s.size>max||(s.mode&0o077)||s.uid!==process.getuid())fail('native_resume_source_boundary');const b=Buffer.alloc(max+1);let n=0,k;while(n<b.length&&(k=readSync(fd,b,n,b.length-n,null)))n+=k;if(n>max)fail('native_resume_source_boundary');return b.subarray(0,n);}finally{closeSync(fd);}}
// A new bounded lease opens a verified native checkpoint. The original result,
// checkpoint and effects remain intact; no pending tool effect is replayed.
export function prepareNativeResume(nativeRoot,parentRunId,newRoot,binding){
 identifier(parentRunId);const parentRoot=join(nativeRoot,parentRunId),parent=JSON.parse(read(join(parentRoot,'result.json'),131072));
 if(!['stopped','failed'].includes(parent.state)||!parent.native_checkpoint)fail('native_resume_state_unqualified',undefined,409);
 if(parent.resume_binding!==hash(binding))fail('native_resume_binding_changed',undefined,409);
 const checkpoint=resolve(resolveStatePath(dirname(nativeRoot),parent.native_checkpoint));if(!checkpoint.startsWith(parentRoot+'/sessions/'))fail('native_resume_checkpoint_boundary');
 const bytes=read(checkpoint,1048576);assertSecretFree(bytes.toString('utf8'));if(!Buffer.from(bytes.toString('utf8')).equals(bytes))fail('native_resume_utf8');
 const consumed=parent.run_consumption??{attempts:1,turns:parent.turns??4,tools:parent.tool_calls??8,duration_ms:parent.duration_ms??900000};
 if(!['attempts','turns','tools','duration_ms'].every(k=>Number.isSafeInteger(consumed[k])&&consumed[k]>=0))fail('native_resume_consumption_invalid');
 if(consumed.attempts>=3||consumed.turns>=12||consumed.tools>=24||consumed.duration_ms>=2700000)fail('native_resume_budget_exhausted',undefined,409);
 const effectRun=parent.artifact_root_run_id??parentRunId;identifier(effectRun);
 // One successor per completed attempt prevents branching from resetting limits.
 const claim=join(parentRoot,'resume-claim.json');const claimFd=openSync(claim,constants.O_WRONLY|constants.O_CREAT|constants.O_EXCL|constants.O_NOFOLLOW,0o600);try{writeFileSync(claimFd,JSON.stringify({successor_root:newRoot}));fsyncSync(claimFd);}finally{closeSync(claimFd);}
 const parentDir=openSync(parentRoot,'r');try{fsyncSync(parentDir);}finally{closeSync(parentDir);}
 mkdirSync(join(newRoot,'sessions'),{mode:0o700});const target=join(newRoot,'sessions','resume.jsonl');const fd=openSync(target,constants.O_WRONLY|constants.O_CREAT|constants.O_EXCL|constants.O_NOFOLLOW,0o600);
 try{writeFileSync(fd,bytes);fsyncSync(fd);}finally{closeSync(fd);}const dir=openSync(dirname(target),'r');try{fsyncSync(dir);}finally{closeSync(dir);}
 return {checkpoint:target,artifactRoot:join(nativeRoot,effectRun),artifactRun:effectRun,consumed,receipt:{parent_run_id:parentRunId,checkpoint_digest:hash(bytes.toString('utf8')),checkpoint_bytes:bytes.length,original_preserved:true}};
}
export function assertNoPendingTools(messages){const pending=new Set();for(const m of messages){if(m.role==='assistant')for(const part of m.content??[])if(part.type==='toolCall')pending.add(part.id);if(m.role==='toolResult')pending.delete(m.toolCallId);}if(pending.size)fail('native_resume_effect_reconciliation_required',undefined,409);}
