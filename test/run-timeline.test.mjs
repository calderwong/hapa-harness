import test from 'node:test';
import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {startServer} from '../src/server.mjs';

const exec=promisify(execFile);
test('a run timeline retains sequence, clock source and only linked event metadata',async t=>{
 const root=mkdtempSync(join(tmpdir(),'hapa-timeline-'));
 const app=await startServer({root,interval:3600000});
 t.after(async()=>{await app.close();rmSync(root,{recursive:true,force:true});});
 const {j}=app.rt;
 const observed=Date.UTC(2026,11,10,12);
 const fixture={run_id:'run-A',turn_id:'turn-A',worker:'fixture:v1'};
 const native={run_id:'run-B',turn_id:'turn-B',worker:'pi:0.80.2'};
 function append(id,type,provenance,parents=[],payload={}){
  j.append({id,type,recorded_at:observed,occurred_at:observed+1,causal_parents:parents,provenance,payload});
 }
 j.transaction(()=>{
  j.put('task',{id:'task-A',objective:'Interrupted fixture',state:'outcome-unknown',active_run_id:'run-A'});
  j.put('run',{id:'run-A',task_id:'task-A',turn_id:'turn-A'});
  j.put('chat-turn',{id:'turn-B',run_id:'run-B',kind:'worker',state:'stopped',input:'Second run'});
  append('event-1','effect_intent',fixture);
  append('event-2','pi_message_end',native,[],{message:{timestamp:0,content:'private example message'}});
  append('event-3','worker_progress',fixture,['event-1'],{text:'fixture progress'});
  append('event-4','conversation_settled',native,['event-2']);
  append('event-5','worker_effect',fixture,['event-3'],{artifact:'/private/example'});
  // A turn-wide observation shares the turn, but has no run binding.
  append('event-6','stop_fence_installed',{...fixture,run_id:null});
 });
 const env={...process.env,HAPA_HARNESS_STATE:root};
 const cli=async(op,input={})=>JSON.parse((await exec(process.execPath,['src/cli.mjs',op,JSON.stringify(input)],{env})).stdout);
 const endpoint=app.url+'/v1/harness/events?run_id=run-A';
 assert.equal((await fetch(endpoint)).status,401);
 const changes=()=>j.db.prepare('SELECT total_changes() AS n').get().n;
 const initial=changes(),before=await cli('snapshot');
 j.db.exec('PRAGMA query_only=ON');
 const expected=[['event-1',1,'effect_intent',[]],['event-3',3,'worker_progress',['event-1']],
  ['event-5',5,'worker_effect',['event-3']]].map(([id,sequence,type,causal_parents])=>({
   id,sequence,type,...fixture,causal_parents,recorded_at:observed,producer_message_at:null
  }));
 const full=await cli('events',{run_id:'run-A'});
 assert.deepEqual(full,{run_id:'run-A',events:expected,next_after:null});
 const first=await cli('events',{run_id:'run-A',limit:2});
 assert.equal(first.next_after,3);
 const last=await cli('events',{run_id:'run-A',after:first.next_after,limit:2});
 assert.equal(last.next_after,null);
 assert.deepEqual([...first.events,...last.events],expected);
 assert.deepEqual((await cli('events',{run_id:'missing'})).events,[]);
 const second=await cli('events',{run_id:'run-B'});
 assert.deepEqual(second.events.map(e=>[e.sequence,e.producer_message_at]),[[2,0],[4,null]]);
 assert.ok(!JSON.stringify(second).includes('private example message'));
 for(const input of [{run_id:'',after:0},{run_id:'run-A',limit:51},{run_id:'run-A',after:-1}]){
  await assert.rejects(cli('events',input),e=>e.code===1);
 }
 if(process.env.HAPA_TEST_TIMELINE_UI==='1'){
  const {stdout}=await exec('python3',['test/helpers/run-timeline-ui.py',app.url],{env,timeout:45000});
  const seen=JSON.parse(stdout);
  assert.deepEqual(seen.response,full);
  t.diagnostic(seen.visible);
 }
 assert.equal((await cli('events')).events.length,6);
 assert.deepEqual(await cli('snapshot'),before);
 assert.equal(changes(),initial);
});
