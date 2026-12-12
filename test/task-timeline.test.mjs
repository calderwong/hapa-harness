import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {runInNewContext} from 'node:vm';
import {Runtime} from '../src/runtime.mjs';

// Single-process synthetic timeline. Fixed clocks, no server, timers, worker
// dispatch or retry. One 2 MiB disposable SQLite + WAL/SHM budget per test.
function fixture(t){
 const root=mkdtempSync(join(tmpdir(),'hapa-timeline-'));
 const rt=new Runtime(root,{clock:()=>2000,maxBytes:2*1024*1024});
 t.after(()=>{try{rt.close();}finally{rmSync(root,{recursive:true,force:true});}});
 const mount_id=rt.dispatch('mount',{avatar_id:'fixture-avatar-red'}).id;
 const create=request_id=>rt.dispatch('turn',{mount_id,request_id,text:'PRIVATE objective'});
 const first=create('first'),other=create('other');
 const {task_id,conversation_id}=first;
 rt.dispatch('steer',{task_id,expected_generation:1,request_id:'steer',text:'PRIVATE steer'});
 const otherTask=rt.inspect(other.task_id),task=rt.inspect(task_id);
 const [a,b]=task.runs;
 for(let i=0;i<13;i++){
  for(const run of [a,b]){
   rt.ingest(task,run,{events:[{id:run.id+'-'+i,type:'progress',observed_at:1000-i,
    payload:{text:'PRIVATE progress',nested:{body:'PRIVATE source'}}}]});
  }
  rt.event('worker_progress',{text:'PRIVATE unrelated'},{task:otherTask,run:otherTask.runs[0]});
 }
 rt.event('worker_progress',{native_event_id:'legacy',text:'PRIVATE legacy'},{task,run:a});
 rt.event('verification_completed',{artifact:'PRIVATE path'},{task,run:b});
 const status=rt.dispatch('turn',{kind:'status',request_id:'status',mount_id,conversation_id,task_id,text:'PRIVATE question'});
 const dbs=[rt.j.db,rt.worker.db];
 dbs.forEach(db=>db.exec('PRAGMA query_only=ON'));
 const changes=()=>dbs.map(db=>db.prepare('SELECT total_changes() AS n').get().n);
 const baseline=changes();
 const unchanged=()=>assert.deepEqual(changes(),baseline);
 const read=(input={})=>rt.dispatch('task-timeline',{task_id,...input});
 return {read,task:rt.inspect(task_id),a,b,status,otherTask,unchanged};
}

test('sequence pagination isolates each task, run and turn despite tied observations and reversed source clocks',t=>{
 const {read,task,a,b,status,otherTask,unchanged}=fixture(t);
 const all=read({limit:100});
 assert.equal(all.events.length,32);
 assert.doesNotMatch(JSON.stringify(all),/PRIVATE|payload|artifact|principal|owner_namespace|actor_instance/);
 assert.equal(all.last_event.sequence,all.events.at(-1).sequence);
 assert.equal(all.last_event.turn_id,status.turn_id);
 const page=read({limit:4});
 assert.ok(page.has_more);
 assert.deepEqual(page.last_event,all.last_event);
 assert.equal(page.next_after,page.events.at(-1).sequence);
 const rest=read({limit:100,after:page.next_after});
 assert.deepEqual([...page.events,...rest.events],all.events);
 assert.equal(rest.next_after,null);
 const run=read({run_id:a.id});
 assert.equal(run.events.length,14);
 assert.deepEqual(run.events,all.events.filter(e=>e.run_id===a.id));
 assert.ok(run.events.every(e=>e.observed_at===2000));
 assert.deepEqual(run.events.map(e=>e.source_at),[1000,999,998,997,996,995,994,993,992,991,990,989,988,null]);
 assert.equal(run.ended_at,null);
 assert.equal(read({run_id:b.id}).ended_at,2000);
 assert.deepEqual(read({turn_id:task.turn_id,limit:100}).events,all.events.filter(e=>e.turn_id===task.turn_id));
 assert.deepEqual(read({turn_id:status.turn_id}).events.map(e=>e.type),['admitted','presentation_committed']);
 const empty=read({run_id:a.id,turn_id:status.turn_id});
 assert.deepEqual([empty.last_event,empty.ended_at,empty.events],[null,null,[]]);
 for(const input of [{run_id:otherTask.runs[0].id},{turn_id:otherTask.turn_id},{after:-1},{limit:101},{limit:0},{body:true}])
  assert.throws(()=>read(input));
 unchanged();
});

function element(tag){
 return {tag,children:[],dataset:{},append(...nodes){this.children.push(...nodes);},
  before(panel){this.panel=panel;},remove(){this.removed=true;},setAttribute(k,v){this[k]=v;}};
}

test('the actual Timeline control and runtime agree on last event, page cursor and open end, with zero writes',async t=>{
 const {task,read,a,unchanged}=fixture(t);
 const js=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
 const calls=[];
 const card=runInNewContext(
  js.slice(js.indexOf('function button('),js.indexOf('function showError('))+
  js.slice(js.indexOf('function taskCard('),js.indexOf('async function refresh('))+
  js.slice(js.indexOf('async function showTaskTimeline('))+'\ntaskCard(task,false)',{
   task,document:{createElement:element},showError:assert.fail,
   api:(path,input)=>{assert.equal(path,'/v1/harness/task-timeline');calls.push(structuredClone(input));return read(input);}
  },{timeout:500});
 const actions=card.children.find(n=>n.className==='actions'),details=card.children.find(n=>n.tag==='details');
 const pre=details.children.find(n=>n.tag==='pre');
 assert.deepEqual(calls,[]);
 await actions.children.find(n=>n.textContent==='Timeline').onclick();
 assert.ok(details.open&&pre.hidden);
 const [label,summary,list,nav]=pre.panel.children,filter=label.children[0];
 const [,next,close]=nav.children;
 const first=read();
 assert.ok(summary.textContent.includes('#'+first.last_event.sequence+' · presentation committed'));
 assert.ok(!next.disabled);
 await next.onclick();
 assert.equal(calls.at(-1).after,first.next_after);
 assert.equal(next.disabled,true);
 assert.doesNotMatch(list.textContent,/PRIVATE/);
 filter.value='1';await filter.onchange();
 assert.deepEqual(calls.at(-1),{task_id:task.id,run_id:a.id,after:0});
 assert.ok(summary.textContent.includes('#'+read({run_id:a.id}).last_event.sequence+' · worker progress'));
 assert.match(summary.textContent,/End open/);
 assert.match(list.textContent,/Observed 1970-01-01T00:00:02.000Z/);
 assert.match(list.textContent,/Source   unknown/);
 await close.onclick();
 assert.ok(pre.panel.removed&&!pre.hidden);
 unchanged();
});
