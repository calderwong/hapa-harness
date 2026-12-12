import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,existsSync,readFileSync,writeFileSync} from 'node:fs';
import {join,isAbsolute} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {createServer} from 'node:http';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {runInNewContext} from 'node:vm';
import {AvatarOwner} from '../src/avatar-owner.mjs';
import {startServer} from '../src/server.mjs';

const script = process.env.HAPA_AVATAR_MEMORY_SCRIPT;
const local = name => fileURLToPath(new URL(name,import.meta.url));
const env = {PATH:'/usr/bin:/bin',LANG:'en_US.UTF-8'};
const run = (file,args,vars) => promisify(execFile)(file,args,{
  shell:false,windowsHide:true,env:{...env,...vars},timeout:15000,killSignal:'SIGKILL',maxBuffer:65536
});

test('disposable Brain, Builder index fixture, authenticated HTTP, CLI and panel agree', {
  skip: !script && 'Provide the local avatar_memory.py path to exercise its disposable database'
},async t=>{
  assert(isAbsolute(script) && script.endsWith('/avatar_memory.py') && existsSync(script));
  const root=mkdtempSync(join(tmpdir(),'hapa-harness-avatar-')), state=join(root,'state');
  const load=name=>JSON.parse(readFileSync(join(root,name),'utf8'));
  function save(name,data){
    const path=join(root,name);
    writeFileSync(path,JSON.stringify(data),{mode:0o600,flag:'wx'});
    return path;
  }
  let app;
  const ids=['red-reaper','fixture-blue'];
  const builder=createServer((req,res)=>{
    const u=new URL(req.url,'http://fixture.invalid');
    const i=Number(u.searchParams.get('offset'));
    if(req.method!=='GET'||u.pathname!=='/api/avatars'||u.searchParams.get('mode')!=='index'||
       u.searchParams.get('limit')!=='1'||!ids[i])return res.writeHead(400).end();
    res.setHeader('Content-Type','application/json');
    res.end(JSON.stringify({schemaVersion:'hapa.avatar-index.v1',avatars:[
      {id:ids[i],primaryName:'private display',updatedAt:'revision-'+i}
    ]}));
  });
  t.after(async()=>{
    try{await app?.close();}finally{
      if(builder.listening)await new Promise(resolve=>builder.close(resolve));
      rmSync(root,{recursive:true,force:true});
    }
  });
  await new Promise((resolve,reject)=>builder.once('error',reject).listen(0,'127.0.0.1',resolve));
  const url='http://127.0.0.1:'+builder.address().port+'/';
  await run('/usr/bin/python3',['-E','-s','-B',local('./avatar-owner-fixture.py'),root,script,url],
    {HAPA_AVATAR_TEST_CHILD:'1'});
  const config=load('service.json');
  assert.equal(config.db,join(root,'owner.db'));
  assert.equal(config.integration,'disposable-owner');
  // Pin the two fixture namespace digests once. The supervisory request
  // must independently query both and reject a later withdrawal.
  const owner=new AvatarOwner(join(root,'service.json'));
  const {namespaces}=await owner.discover();
  await owner.close();
  const actors=ids.map((avatar_id,i)=>{
    const ns=namespaces.find(n=>n.owner_avatar_id===avatar_id);
    const accessFile=save('access-'+i+'.json',{...load('access.json'),acting_avatar_id:avatar_id,write_avatar_ids:[]});
    const owner_config=save('reader-'+i+'.json',{...config,avatarId:avatar_id,namespaceId:ns.namespace_id,builderOffset:i,accessFile});
    return {participant_id:'guest-'+i,avatar_id,namespace_digest:ns.digest,owner_config};
  });
  const gameConfig=save('game.json',{provider:{kind:'openai-compatible',url,model:'offline-fixture',max_tokens:64},
    avatars:ids,participants:actors.map(a=>a.participant_id)});
  const npcConfig=save('pair.json',{actors});
  app=await startServer({root:state,interval:60000,gameConfig,npcConfig});
  const path='/v1/harness/npc-roster';
  const post=(body,headers={})=>fetch(app.url+path,{method:'POST',redirect:'error',headers,
    body:JSON.stringify(body),signal:AbortSignal.timeout(12000)});
  assert.equal((await post({})).status,401);
  const auth={Authorization:'Bearer '+readFileSync(join(state,'operator.token'),'utf8')};
  const reference=await post({},auth);
  assert.equal(reference.status,200);
  const expected=await reference.json();
  assert.deepEqual(expected,{schema:'hapa.npc-roster/v1',seats:ids.map((avatar_id,i)=>({
    seat:i?'B':'A',avatar_id,participant_id:'guest-'+i,identity_revision:'revision-'+i
  }))});
  const cli=await run(process.execPath,[local('../src/cli.mjs'),'npc-roster','{"swap":true}'],{HAPA_HARNESS_STATE:state});
  const swapped=JSON.parse(cli.stdout);
  assert.deepEqual(swapped.seats,[{...expected.seats[1],seat:'A'},{...expected.seats[0],seat:'B'}]);

  // Use the actual served handler with a minimal DOM and first-party session.
  // No live browser, theme or layout claim.
  const headers={Origin:app.url,'Sec-Fetch-Site':'same-origin','X-Hapa-Intent':'first-party'};
  const session=await fetch(app.url+'/session',{method:'POST',headers});
  assert.equal(session.status,200);
  headers.Cookie=session.headers.get('set-cookie').split(';')[0];
  assert.equal((await post({},{Cookie:headers.Cookie})).status,403);
  const js=await (await fetch(app.url+'/app.js')).text();
  const html=await (await fetch(app.url+'/')).text();
  const elements={};
  for(const id of ['npc-roster-check','npc-roster-swap','npc-roster-status']){
    assert(html.includes('id="'+id+'"'));
    elements['#'+id]={};
  }
  let result;
  const api=async (route,data)=>{
    assert.equal(route,path);
    const res=await post(data,headers);
    if(!res.ok)throw Error('unavailable');
    result=await res.json();
    return result;
  };
  runInNewContext(js.slice(js.indexOf('async function checkNpcRoster'),js.indexOf('function renderModelStatus')),
    {api,$:id=>elements[id]},{timeout:500});
  await elements['#npc-roster-swap'].onclick();
  assert.deepEqual(result,swapped);
  const panel=elements['#npc-roster-status'];
  assert.match(panel.textContent,/Seat A\s+Participant +guest-1\s+Avatar +fixture-blue\s+Revision +revision-1/);
  const access=load('access-1.json');
  writeFileSync(join(root,'access-1.json'),JSON.stringify({...access,excluded_namespace_ids:['avatar:fixture-blue']}));
  await elements['#npc-roster-check'].onclick();
  assert.match(panel.textContent,/unavailable/);
  assert.doesNotMatch(panel.textContent,/guest-|revision-|fixture-blue/);
  assert.equal(app.rt.j.all('mount').length,0);
  assert.equal(app.rt.j.all('game-request').length,0);
  await app.close();
  assert(!existsSync(join(state,'supervisor.lock')));
});
