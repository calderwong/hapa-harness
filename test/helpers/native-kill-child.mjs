import {readFileSync,writeFileSync,openSync,fsyncSync,closeSync} from 'node:fs';
import {join} from 'node:path';
import {NativePi} from '../../src/native-pi.mjs';
if(process.env.HAPA_NATIVE_CRASH_CHILD!=='1')throw Error('Explicit fixture child role required');
const [root,inputPath,boundary]=process.argv.slice(2);
if(!['tool_effect_prepared','tool_effect_published'].includes(boundary))throw Error('Invalid crash boundary');
const input=JSON.parse(readFileSync(inputPath));
const worker=new NativePi(root,{authorize:async()=>true,emit:(_run,type,payload)=>{
 if(type===boundary){
  const path=join(root,'injected-crash.json');writeFileSync(path,JSON.stringify({boundary,pid:process.pid,payload}),{mode:0o600});const fd=openSync(path,'r');try{fsyncSync(fd);}finally{closeSync(fd);}
  process.kill(process.pid,'SIGKILL');
 }
}});
try{await worker.run(input);throw Error('Expected crash boundary was not reached');}finally{await worker.close();}
