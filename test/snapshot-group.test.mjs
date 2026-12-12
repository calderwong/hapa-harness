import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {Runtime} from '../src/runtime.mjs';

test('snapshot preserves inspected task bytes and sync while decoding each child once', t=>{
 const root=mkdtempSync(join(tmpdir(),'hapa-harness-snapshot-'));
 const budget=2*1024*1024;
 let rt;
 t.after(()=>{try{rt?.close();}finally{rmSync(root,{recursive:true,force:true});}});
 rt=new Runtime(root,{maxBytes:budget});
 const {j}=rt;
 assert.deepEqual(rt.snapshotTasks(),[]);
 // Deliberately interleave children. Row order differs from key order and
 // the last task has no children or events.
 const ids=['t5','t1','t4','t2','t3'];
 const children={run:[1,0,3,2,1,2,1],effect:[2,0,1,2,0,1],presentation:[3,0,3,1]};
 j.transaction(()=>{
  for(const id of ids)j.put('task',{id,objective:'Fixture '+id,generation:1});
  for(const [kind,indexes] of Object.entries(children)){
   indexes.forEach((index,i)=>j.put(kind,{id:kind+'-'+(indexes.length-i),task_id:ids[index],ordinal:i}));
  }
  for(const [i,state] of ['pending','held','acknowledged','pending','acknowledged'].entries()){
   const id='event-'+i;
   j.append({id,provenance:{task_id:ids[i%4]}});
   j.db.prepare('UPDATE outbox SET state=? WHERE event_id=?').run(state,id);
  }
 });
 assert.ok(j.bytes()<budget);
 const dbs=[j.db,rt.worker.db];
 for(const db of dbs)db.exec('PRAGMA query_only=ON');
 const changes=()=>dbs.map(db=>db.prepare('SELECT total_changes() AS n').get().n);
 const before=changes();
 const all=j.all.bind(j);
 let reads;
 j.all=kind=>{
  const rows=all(kind);
  if(Object.hasOwn(children,kind))reads[kind].push(rows.length);
  return rows;
 };
 const measure=read=>{
  reads={run:[],effect:[],presentation:[]};
  const tasks=read();
  return {tasks,bytes:Buffer.from(JSON.stringify(tasks)),reads,
   decoded:Object.values(reads).flat().reduce((n,count)=>n+count,0)};
 };
 const legacy=measure(()=>j.all('task').map(t=>rt.inspect(t.id)));
 const grouped=measure(()=>rt.snapshotTasks());
 assert.equal(legacy.decoded,85);
 assert.equal(grouped.decoded,17);
 assert.deepEqual(grouped.reads,{run:[7],effect:[6],presentation:[4]});
 assert.deepEqual(grouped.bytes,legacy.bytes);
 assert.deepEqual(grouped.tasks.map(t=>t.id),ids);
 assert.deepEqual(grouped.tasks.map(t=>t.canonical_sync.status),['pending','held','committed','pending','no_events']);
 assert.deepEqual(changes(),before);
 t.diagnostic(JSON.stringify({tasks:ids.length,legacy:legacy.decoded,grouped:grouped.decoded,
  identical_bytes:grouped.bytes.length,snapshot_writes:0,scratch_bytes:j.bytes()}));
});
