import {spawn} from 'node:child_process';
import {readFileSync,statSync} from 'node:fs';
import {fail,identifier} from './contract.mjs';
// Read-only adapter to the discovered Second Brain owner CLI, never its database.
export class CharacterOwner {
 constructor(configPath){const st=statSync(configPath);if(st.size>4096||st.mode&0o077)fail('private_owner_config_required');const config=JSON.parse(readFileSync(configPath,'utf8')).secondBrain;
  if(!config||!['python','script','accessFile'].every(k=>typeof config[k]==='string'&&config[k].startsWith('/')))fail('invalid_owner_configuration');
  this.config=config;this.active=null;
 }
 async read(avatarId,scope={projectId:'global',branchId:null,sceneId:null}){
  identifier(avatarId);if(this.active)fail('owner_busy',undefined,503);
  const c=this.config;const payload=JSON.stringify({owner:'hapa-avatar-builder',avatarId,scope});if(Buffer.byteLength(payload)>4096)fail('owner_request_limit');
  const args=['-E','-s','-B',c.script,'read','--access-file',c.accessFile,'--request','-','--request-limit-bytes','4096','--output-limit-bytes','262144'];
  let child,timer,killTimer;let failure;let bytes=0;const chunks=[];
  try{return await new Promise((resolve,reject)=>{
   child=spawn(c.python,args,{shell:false,detached:false,env:{PATH:'/usr/bin:/bin',LANG:'en_US.UTF-8',HAPA_CHARACTER_MEMORY_WORKER:'1'},stdio:['pipe','pipe','pipe']});this.active=child;
   const stop=code=>{if(failure)return;failure=code;child.kill('SIGTERM');killTimer=setTimeout(()=>child.kill('SIGKILL'),750);};
   timer=setTimeout(()=>stop('owner_timeout'),15000);
   child.stdout.on('data',chunk=>{bytes+=chunk.length;if(bytes>262144)stop('owner_output_limit');else chunks.push(chunk);});
   let errors=0;child.stderr.on('data',chunk=>{errors+=chunk.length;if(errors>65536)stop('owner_diagnostic_limit');});
   child.stdin.on('error',()=>{});child.on('error',()=>{failure='owner_launch_failed';});
   child.on('close',code=>{if(failure)return reject(Object.assign(new Error(failure),{code:failure,status:503}));let result;try{result=JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{return reject(Object.assign(new Error('Invalid owner response'),{code:'owner_response_invalid',status:503}));}if(code!==0||!result.ok)return reject(Object.assign(new Error('Owner denied or unavailable'),{code:typeof result.error==='string'?result.error:result.error?.code??'owner_unavailable',status:503}));resolve({...result,integration:'real-owner',adapter:'read-only',write_authority:false});});
   child.stdin.end(payload);
  });}finally{clearTimeout(timer);clearTimeout(killTimer);this.active=null;}
 }
 async close(){const child=this.active;if(child){child.kill('SIGTERM');const timer=setTimeout(()=>child.kill('SIGKILL'),750);try{await new Promise(resolve=>child.once('close',resolve));}finally{clearTimeout(timer);}}}
}
