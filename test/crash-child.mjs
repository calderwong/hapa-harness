import {Runtime} from '../src/runtime.mjs';
if(process.env.HAPA_TEST_ROLE!=='crash-child')throw Error('Explicit crash child role required');
const [root,boundary]=process.argv.slice(2);let now=100000;let count=0;
const r=new Runtime(root,{clock:()=>now+=10000,fault:point=>{if(point===boundary && ++count===(point==='after_worker_advance'?2:1))process.kill(process.pid,'SIGKILL');}});
const mount=r.j.all('mount')[0]??r.dispatch('mount',{avatar_id:'fixture-avatar-red'});
r.dispatch('turn',{request_id:'crash-admission',mount_id:mount.id,text:'Crash recovery artifact'});
if(boundary==='after_admission')process.kill(process.pid,'SIGKILL');
for(let i=0;i<12;i++)r.tick();r.close();throw Error('Crash boundary not reached');
