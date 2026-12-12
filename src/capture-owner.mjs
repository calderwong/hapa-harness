import {spawn} from 'node:child_process';
import {openSync,closeSync,fstatSync,readFileSync,constants} from 'node:fs';
import {fail,exact,identifier} from './contract.mjs';

export class OwnerCommandTransport {
 constructor(configPath,{commands,contract,configKeys=[]}){
  const fd=openSync(configPath,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
  let config;
  try{const st=fstatSync(fd);if(!st.isFile()||st.size>8192||(st.mode&0o077)||st.uid!==process.getuid())fail('private_capture_config_required');config=JSON.parse(readFileSync(fd,'utf8'));}finally{closeSync(fd);}
  exact(config,['python','script','accessFile','db','namespaceId','principalId','integration',...configKeys]);
  if(!['python','script','accessFile','db'].every(k=>typeof config[k]==='string'&&config[k].startsWith('/')))fail('invalid_capture_config');
  identifier(config.namespaceId);identifier(config.principalId);
  if(!['disposable-owner','live-owner'].includes(config.integration))fail('invalid_capture_integration');
  this.config=config;this.active=null;this.commands=commands;this.contract=contract;
 }
 async call(command,request){
  if(!this.commands.includes(command))fail('owner_operation_denied');
  if(this.active)fail('capture_busy',undefined,503);
  const payload=JSON.stringify(request);if(Buffer.byteLength(payload)>262144)fail('capture_request_limit');
  const c=this.config,args=['-E','-s','-B',c.script,command,'--access-file',c.accessFile,'--db',c.db];
  // Builder reads stdin directly and has no --request or --apply switches.
  if(this.contract==='hapa.builder-memory/v1'){
   if(c.integration!=='disposable-owner'||!['snapshot','replace'].includes(command))fail('owner_operation_denied');
  }else args.push('--request','-');
  if(command==='append')args.push('--apply');
  let child,timer,killTimer,failure;const chunks=[];let bytes=0,diagnostics=0;
  try{return await new Promise((resolve,reject)=>{
   child=spawn(c.python,args,{shell:false,detached:false,env:{PATH:'/usr/bin:/bin',LANG:'en_US.UTF-8',HAPA_CAPTURE_OWNER_CHILD:'1'},stdio:['pipe','pipe','pipe']});this.active=child;
   const stop=code=>{if(failure)return;failure=code;child.kill('SIGTERM');killTimer=setTimeout(()=>child.kill('SIGKILL'),750);};
   timer=setTimeout(()=>stop('capture_timeout'),15000);
   child.stdout.on('data',chunk=>{bytes+=chunk.length;if(bytes>524288)stop('capture_response_limit');else chunks.push(chunk);});
   child.stderr.on('data',chunk=>{diagnostics+=chunk.length;if(diagnostics>65536)stop('capture_diagnostic_limit');});
   child.stdin.on('error',()=>{});child.on('error',()=>{failure='capture_launch_failed';});
   child.on('close',code=>{
    if(failure)return reject(Object.assign(new Error(failure),{code:failure,status:503}));
    let value;try{value=JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{return reject(Object.assign(new Error('capture_response_invalid'),{code:'capture_response_invalid',status:503}));}
    if(code!==0||!value.ok||value.contract!==this.contract)return reject(Object.assign(new Error('Owner refused'),{code:value.error?.code??'capture_owner_unavailable',status:503}));
    resolve(value);
   });
   child.stdin.end(payload);
  });}finally{clearTimeout(timer);clearTimeout(killTimer);this.active=null;}
 }
 async close(){const child=this.active;if(child){child.kill('SIGTERM');const timer=setTimeout(()=>child.kill('SIGKILL'),750);try{await new Promise(resolve=>child.once('close',resolve));}finally{clearTimeout(timer);}}}
}
export class CaptureOwner extends OwnerCommandTransport {
 constructor(configPath){super(configPath,{commands:['head','lookup','append','read'],contract:'hapa.harness-capture/v1'});}
}
