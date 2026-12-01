import {spawn} from 'node:child_process';

export const PRESSURE_SOURCE='macos-kern.memorystatus_vm_pressure_level';
export const PRESSURE_REASONS=['not_observed','unsupported_platform','query_failed','invalid_response','unmapped_level','timeout','cancelled','output_bound','cleanup_unconfirmed','closed'];
const levels={1:'normal',2:'warning',4:'critical'};
export const unknownPressure=reason=>({source:PRESSURE_SOURCE,level:'unknown',raw_code:null,observed_at:null,reason});

// One explicit read, one fixed native child, depth1, no shell/window/retry.
// XNU sysctl returns dispatch flags, not the internal VM pressure enum.
// See docs/MODEL_AVAILABILITY.md for Apple source and lifecycle contract.
export class MemoryPressure {
 constructor({platform=process.platform,spawnImpl=spawn,now=Date.now}={}){this.platform=platform;this.spawn=spawnImpl;this.now=now;this.child=null;this.pending=null;this.closed=false;}
 read({signal}={}){
  if(this.closed)return Promise.resolve(unknownPressure('closed'));
  if(this.pending)return this.pending;
  if(this.child)return Promise.resolve(unknownPressure('cleanup_unconfirmed'));
  if(this.platform!=='darwin')return Promise.resolve(unknownPressure('unsupported_platform'));
  if(signal?.aborted)return Promise.resolve(unknownPressure('cancelled'));
  let finish;
  const job=new Promise(resolve=>{finish=resolve;});this.pending=job;
  let timer,force,cleanup,reason=null,output='',bytes=0,settled=false,stopping=false;
  const settle=result=>{if(settled)return;settled=true;this.pending=null;finish(result);};
  const abort=()=>stop('cancelled');
  const stop=why=>{
   if(stopping||!this.child)return;stopping=true;reason=why;clearTimeout(timer);
   const child=this.child;
   force=setTimeout(()=>{try{child?.kill('SIGKILL');}catch{}},250);
   cleanup=setTimeout(()=>settle(unknownPressure('cleanup_unconfirmed')),1250);
   try{child?.kill('SIGTERM');}catch{}
   // An unconfirmed child stays owned and excludes future queries until close.
  };
  this.stop=abort;
  try{
   const child=this.spawn('/usr/sbin/sysctl',['-n','kern.memorystatus_vm_pressure_level'],{shell:false,detached:false,windowsHide:true,stdio:['ignore','pipe','pipe'],env:{LC_ALL:'C',HAPA_HARNESS_PROCESS_ROLE:'memory-pressure-query'}});
   this.child=child;
   const collect=(chunk,isOutput)=>{bytes+=chunk.length;if(bytes>4096){stop('output_bound');return;}if(isOutput)output+=chunk.toString('utf8');};
   child.stdout.on('data',chunk=>collect(chunk,true));child.stderr.on('data',chunk=>collect(chunk,false));
   child.once('error',()=>{reason='query_failed';});
   child.once('close',code=>{
    clearTimeout(timer);clearTimeout(force);clearTimeout(cleanup);signal?.removeEventListener('abort',abort);this.child=null;this.stop=null;
    if(reason||code!==0){settle(unknownPressure(reason??'query_failed'));return;}
    const text=output.trim();if(!/^\d{1,10}$/.test(text)||Number(text)>0xffffffff){settle(unknownPressure('invalid_response'));return;}
    const raw_code=Number(text);settle({source:PRESSURE_SOURCE,level:levels[raw_code]??'unknown',raw_code,observed_at:this.now(),reason:levels[raw_code]?null:'unmapped_level'});
   });
   timer=setTimeout(()=>stop('timeout'),1000);
   signal?.addEventListener('abort',abort,{once:true});if(signal?.aborted)abort();
  }catch{this.child=null;this.stop=null;settle(unknownPressure('query_failed'));}
  return job;
 }
 async close(){this.closed=true;this.stop?.();await this.pending;}
}

export function pressureSnapshot(value,now=Date.now()){
 const p=value??unknownPressure('not_observed');const age_ms=p.observed_at===null?null:Math.max(0,now-p.observed_at);
 return {...p,age_ms,stale:age_ms===null||age_ms>=10000};
}
