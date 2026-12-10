import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {startServer} from '../src/server.mjs';

const fixture=JSON.parse(readFileSync(new URL('../evidence/browser-task-snapshot.json',import.meta.url)));
const kinds=['run','effect','presentation'];

test('collection snapshot matches ordered individual inspections with one decode per history row',async t=>{
 const root=mkdtempSync(join(tmpdir(),'hapa-collection-'));
 const server=await startServer({root,interval:3600000});
 t.after(async()=>{await server.close();rmSync(root,{recursive:true,force:true});});
 const {rt}=server,{j}=rt;
 const headers={Authorization:'Bearer '+readFileSync(join(root,'operator.token'),'utf8')};
 const read=async(path='/v1/harness/snapshot')=>{
  const response=await fetch(server.url+path,{headers});
  assert.equal(response.status,200);
  return response.text();
 };
 assert.deepEqual(JSON.parse(await read()).tasks,[]);
 j.transaction(()=>{
  for(const m of fixture.mounts)j.put('mount',m);
  for(const c of fixture.conversations)j.put('conversation',c);
  for(const {runs,effects,presentations,canonical_sync,...task} of fixture.tasks){
   j.put('task',task);
   for(const row of runs)j.put('run',row);
   for(const row of effects)j.put('effect',row);
   for(const row of presentations)j.put('presentation',row);
  }
  j.append({id:'fixture-event',provenance:{task_id:fixture.tasks[0].id}});
  j.put('chat-turn',{id:'turn-other',kind:'worker'});
  j.put('native-recovery',{id:'recovery-turn-other'});
 });

 // Count actual prepared SELECTs and JSON.parse calls inside the three synchronous journal reads.
 let measuring=false,childRead=false;
 let counts;
 const all=j.all.bind(j),prepare=j.db.prepare.bind(j.db),parse=JSON.parse;
 t.mock.method(j,'all',kind=>{
  childRead=measuring&&kinds.includes(kind);
  try{return all(kind);}finally{childRead=false;}
 });
 t.mock.method(j.db,'prepare',sql=>{
  if(childRead&&/^SELECT\b/i.test(sql))counts.selects++;
  return prepare(sql);
 });
 t.mock.method(JSON,'parse',(...args)=>{
  if(childRead)counts.decodes++;
  return parse(...args);
 });
 async function measure(){
  counts={selects:0,decodes:0};
  measuring=true;
  try{return {body:await read(),counts};}finally{measuring=false;}
 }

 // Replay the pre-change server expression through the same HTTP handler and database.
 const collection=rt.snapshotTasks;
 rt.snapshotTasks=()=>j.all('task').map(task=>rt.inspect(task.id));
 const changes=()=>j.db.prepare('SELECT total_changes() AS n').get().n;
 const before=changes();
 j.db.exec('PRAGMA query_only=ON');
 const old=await measure();
 rt.snapshotTasks=collection;
 const current=await measure();
 assert.equal(current.body,old.body);
 assert.deepEqual(old.counts,{selects:15,decodes:85});
 t.diagnostic('Ordered child SELECTs / JSON decodes: '+JSON.stringify({before:old.counts,after:current.counts}));
 assert.deepEqual(current.counts,{selects:3,decodes:17});
 const {tasks,chat_turns}=parse(current.body);
 assert.equal(chat_turns[0].recovery_receipt_id,'recovery-turn-other');
 assert.equal(tasks[0].canonical_sync.pending_events,1);
 for(const task of tasks){
  assert.deepEqual(parse(await read('/v1/harness/tasks/'+task.id)),task);
 }
 assert.equal(changes(),before);
 j.db.exec('PRAGMA query_only=OFF');

 // An unrelated row cannot appear on a fixture task, including an empty historical task.
 j.put('task',{id:'empty-history'});
 j.put('run',{id:'other-run',task_id:'turn-other'});
 const scoped=parse(await read()).tasks;
 assert.deepEqual(scoped.slice(0,-1),tasks);
 assert.deepEqual(scoped.at(-1),rt.inspect('empty-history'));
 assert.deepEqual(scoped.at(-1).runs,[]);
});
