import { Vision } from './vision.mjs';
import { readFileSync, statSync } from 'node:fs';
import { resolve, join } from 'node:path';
const operation=process.argv[2]??'health';
const root=resolve(process.env.HAPA_HARNESS_STATE??'.runtime');
try{
 if(process.argv.includes('--help')){console.log('node src/cli.mjs <game-memory|game-memory-step|game-memory-status|game-status|game-decision|game-decision-cancel|game-review|game-result|vision-models|vision-analyze|health|capabilities|model-status|optimizer-status|optimizer-start|optimizer-step|optimizer-stop|optimizer-rollback|snapshot|mount|turn|inspect|steer|stop|events|context|memory|owner-memory|avatar-memory|memory-namespaces|shared-memory|compile-context|native-task|native-steer|native-resume|native-artifact|native-reconcile|chat|chat-stop|sync|sync-status> [JSON]\nReads endpoint/token privately from HAPA_HARNESS_STATE (default .runtime).');process.exit(0);}
 if(process.argv[3]==='--file'&&statSync(process.argv[4]).size>2850000)throw Error('input_file_byte_limit');
 const input=process.argv[3]==='--file'?JSON.parse(readFileSync(process.argv[4],'utf8')):process.argv[3]?JSON.parse(process.argv[3]):{};
 if(['vision-models','vision-analyze'].includes(operation)){const v=new Vision(root);console.log(JSON.stringify(operation==='vision-models'?v.inventory():await v.analyze(input)));process.exit(0);}
 const routes={'owner-memory':'/v1/harness/owner-memory',health:'/health',capabilities:'/capabilities',snapshot:'/v1/harness/snapshot',mount:'/v1/harness/mounts',turn:'/v1/harness/turns',context:'/v1/harness/context',memory:'/v1/harness/memory',events:`/v1/harness/events?after=${input.after??0}`,inspect:`/v1/harness/tasks/${encodeURIComponent(input.task_id)}`,steer:`/v1/harness/tasks/${encodeURIComponent(input.task_id)}/steer`,stop:`/v1/harness/tasks/${encodeURIComponent(input.task_id)}/stop`};
 routes['model-status']='/v1/harness/model-status';routes['memory-namespaces']='/v1/harness/memory-namespaces';routes['shared-memory']='/v1/harness/shared-memory';routes['native-resume']='/v1/harness/native-resume';routes['native-steer']='/v1/harness/native-steer';routes['native-reconcile']='/v1/harness/native-reconcile';routes['native-artifact']='/v1/harness/native-artifact';routes['native-task']='/v1/harness/native-task';routes.chat='/v1/harness/chat';routes['chat-stop']='/v1/harness/chat-stop';routes['compile-context']='/v1/harness/compile-context';routes['avatar-memory']='/v1/harness/avatar-memory';routes.sync='/v1/harness/sync';routes['sync-status']='/v1/harness/sync-status';
 for(const op of ['game-memory','game-memory-step','game-memory-status','game-status','game-decision','game-decision-cancel','game-review','game-result','optimizer-status','optimizer-start','optimizer-step','optimizer-stop','optimizer-rollback'])routes[op]='/v1/harness/'+op;
 if(!routes[operation])throw new Error('Unknown operation');
 const {url}=JSON.parse(readFileSync(join(root,'endpoint.json'),'utf8'));const token=readFileSync(join(root,'operator.token'),'utf8');
 const method=['health','capabilities','snapshot','inspect','events'].includes(operation)?'GET':'POST';
 const response=await fetch(url+routes[operation],{method,headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},...(method==='POST'?{body:JSON.stringify(input)}:{}),signal:AbortSignal.timeout(['optimizer-step','game-review'].includes(operation)?305000:operation==='game-decision'?125000:['game-memory','game-memory-step','model-status','sync','mount','avatar-memory','memory-namespaces','shared-memory','compile-context'].includes(operation)?75000:5000)});
 console.log(JSON.stringify(await response.json(),null,2));if(!response.ok)process.exitCode=1;
}catch(e){console.error(JSON.stringify({ok:false,error:e.message}));process.exitCode=1;}
