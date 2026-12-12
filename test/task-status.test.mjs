import test from 'node:test';
import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {runInNewContext} from 'node:vm';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {tmpdir} from 'node:os';
import {mkdtempSync,rmSync} from 'node:fs';
import {startServer} from '../src/server.mjs';

function element(tag){
  return {tag,children:[],dataset:{},append(...nodes){this.children.push(...nodes);},
    setAttribute(k,v){this[k]=v;}};
}

test('two inline Status clicks read the selected task like CLI inspect and preserve the final reply',async t=>{
  const root=mkdtempSync(join(tmpdir(),'hapa-harness-status-'));
  let app;
  t.after(async()=>{await app?.close();rmSync(root,{recursive:true,force:true});});
  app=await startServer({root,interval:60000});
  const rt=app.rt;
  let now=1000;
  rt.clock=()=>now;
  const mount=rt.dispatch('mount',{avatar_id:'fixture-avatar-red'});
  const create=id=>rt.dispatch('turn',{request_id:id,text:'Fixture '+id,mount_id:mount.id});
  const a=create('active');
  now+=1000;rt.tick();
  create('another');
  const session=await fetch(app.url+'/session',{method:'POST',headers:{
    Origin:app.url,'Sec-Fetch-Site':'same-origin','X-Hapa-Intent':'first-party'
  }});
  assert.equal(session.status,200);
  const Cookie=session.headers.get('set-cookie').split(';')[0];
  const wire=await fetch(app.url+'/v1/harness/snapshot',{headers:{Cookie}});
  assert.equal(wire.status,200);
  const {tasks}=await wire.json();
  assert.deepEqual(tasks,rt.j.all('task').map(t=>rt.inspect(t.id)));
  const selected=tasks.find(t=>t.id===a.task_id);
  const js=await (await fetch(app.url+'/app.js')).text();
  const requests=[];
  const card=runInNewContext(
    js.slice(js.indexOf('async function api('),js.indexOf('function message('))+
    js.slice(js.indexOf('function button('),js.indexOf('function showError('))+
    js.slice(js.indexOf('function taskCard('),js.indexOf('async function refresh('))+
    'taskCard(task,false)',{
      task:selected,document:{createElement:element},showError:assert.fail,
      fetch:(path,options)=>{
        requests.push([options.method,path]);
        assert.equal(options.method,'GET');
        assert.equal(path,'/v1/harness/tasks/'+a.task_id);
        return fetch(app.url+path,{...options,headers:{Cookie},redirect:'error',signal:AbortSignal.timeout(3000)});
      }
    },{timeout:500});
  const actions=card.children.find(c=>c.className==='actions');
  const status=actions.children.find(c=>c.textContent==='Status');
  const details=card.children.find(c=>c.tag==='details');
  const snapshot=()=>({
    events:rt.j.events().length,turns:rt.j.all('turn').length,pending:rt.j.pending(),
    generation:rt.j.get('conversation',a.conversation_id).generation,
    task:rt.inspect(a.task_id),writes:rt.j.db.prepare('SELECT total_changes() AS n').get().n
  });
  const before=snapshot();
  const {stdout}=await promisify(execFile)(process.execPath,[
    fileURLToPath(new URL('../src/cli.mjs',import.meta.url)),'inspect',JSON.stringify({task_id:a.task_id})
  ],{env:{HAPA_HARNESS_STATE:root},shell:false,timeout:7000,killSignal:'SIGKILL',maxBuffer:65536});
  const cli=JSON.parse(stdout);
  assert.deepEqual(cli,before.task);
  for(let i=0;i<2;i++){
    await status.onclick();
    assert.equal(details.open,true);
    assert.equal(status.disabled,false);
    assert.deepEqual(JSON.parse(details.children.find(c=>c.tag==='pre').textContent),cli);
    assert.deepEqual(snapshot(),before);
  }
  assert.equal(requests.length,2);
  for(let i=0;i<18&&rt.task(a.task_id).state!=='succeeded';i++){now+=1000;rt.tick();}
  const finished=rt.inspect(a.task_id);
  assert.equal(finished.state,'succeeded');
  assert.deepEqual(finished.presentations.map(p=>p.kind),['final']);
  assert.equal(finished.presentations[0].conversation_generation,before.generation);
});
