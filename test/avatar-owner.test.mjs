import {hash} from '../src/contract.mjs';
import {realpathSync} from 'node:fs';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {runInNewContext} from 'node:vm';
import test from 'node:test';import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';import {createServer} from 'node:http';
import {mkdtempSync,rmSync,existsSync,readFileSync,writeFileSync} from 'node:fs';import {tmpdir} from 'node:os';import {join} from 'node:path';import {fileURLToPath} from 'node:url';
import {AvatarOwner} from '../src/avatar-owner.mjs';import {startServer} from '../src/server.mjs';
const script=process.env.HAPA_AVATAR_MEMORY_SCRIPT??'';
const contextConfig=process.env.HAPA_CONTEXT_TEST_CONFIG??'';
test('exact mount: real namespace owner CLI, bounded fixture Builder, API parity and no fixture execution under real identity',{skip:!existsSync(script)},async t=>{
 const root=realpathSync(mkdtempSync(join(tmpdir(),'hapa-harness-avatar-')));let app,owner,server,wrong=false;
 t.after(async()=>{await app?.close();await owner?.close();if(server)await new Promise(r=>server.close(r));rmSync(root,{recursive:true,force:true});});
 server=createServer((req,res)=>{assert.match(req.url,/mode=index/);assert.match(req.url,/limit=1/);res.setHeader('content-type','application/json');res.end(JSON.stringify({schemaVersion:'hapa.avatar-index.v1',avatars:[{id:wrong?'wrong-id':'red-reaper',primaryName:'Red',updatedAt:'fixture-revision1'}]}));});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const builderUrl=`http://127.0.0.1:${server.address().port}/`;
 const setup=await new Promise((resolve,reject)=>{
  const child=spawn('/usr/bin/python3',['-E','-s','-B',fileURLToPath(new URL('./avatar-owner-fixture.py',import.meta.url)),root,script,builderUrl],{shell:false,detached:false,env:{PATH:'/usr/bin:/bin',LANG:'en_US.UTF-8',HAPA_AVATAR_TEST_CHILD:'1'},stdio:['ignore','ignore','pipe']});
  const chunks=[];let n=0,kill;const timer=setTimeout(()=>{child.kill('SIGTERM');kill=setTimeout(()=>child.kill('SIGKILL'),750);},15000);
  child.stderr.on('data',b=>{n+=b.length;if(n<65536)chunks.push(b);else child.kill('SIGTERM');});child.on('error',reject);child.on('close',code=>{clearTimeout(timer);clearTimeout(kill);resolve({code,error:Buffer.concat(chunks).toString()});});
 });assert.equal(setup.code,0,setup.error);
 const config=join(root,'service.json');owner=new AvatarOwner(config);
 const multiline=await owner.context('Read source.\nKeep the exact output.\tDo not claim acceptance.');assert.equal(multiline.retrieval_query.truncated,false);assert.notEqual(multiline.retrieval_query.original_digest,multiline.retrieval_query.search_digest);
 await assert.rejects(owner.mount('Red'),{code:'exact_avatar_unavailable'});
 wrong=true;await assert.rejects(owner.mount('red-reaper'),{code:'builder_exact_identity_mismatch'});wrong=false;
 const save=(name,value)=>{
  const path=join(root,name);writeFileSync(path,typeof value==='string'?value:JSON.stringify(value),{mode:0o600});return path;
 };
 let compiler=null;
 if(existsSync(contextConfig)){
  const {python,profiles}=JSON.parse(readFileSync(contextConfig));
  const doc='Check the fictional sky map.';
  save('guide.md',doc);
  const catalog=JSON.stringify({contract:'hapa.skill-catalog/v1',owner:'sky',
   documents:[{id:'map',path:'guide.md',max_bytes:100,sha256:hash(doc)}],
   skills:[{id:'guide',entrypoint:'map',document_ids:['map'],purpose:'Sky map'}]});
  save('catalog.json',catalog);
  const skillsConfig=save('skills.json',{contract:'hapa.skill-mount/v2',avatar_id:'red-reaper',
   catalogs:[{owner:'sky',root,manifest:'catalog.json',sha256:hash(catalog),skill_ids:['guide']}]});
  compiler=save('compiler.json',{python,profiles:{'raon-nano':profiles['raon-nano']},skillsConfig});
 }
 app=await startServer({root:join(root,'state'),interval:60000,avatarConfig:config,contextConfig:compiler});
 const cli=async(op,input)=>{
  const p=await promisify(execFile)(process.execPath,[fileURLToPath(new URL('../src/cli.mjs',import.meta.url)),op,JSON.stringify(input)],
   {env:{HAPA_HARNESS_STATE:join(root,'state')},shell:false,timeout:12000,killSignal:'SIGKILL',maxBuffer:131072});
  return JSON.parse(p.stdout);
 };
 const auth={Authorization:`Bearer ${readFileSync(join(root,'state','operator.token'),'utf8')}`,'Content-Type':'application/json'};
 const call=async(path,body)=>{const res=await fetch(app.url+path,{method:'POST',headers:auth,body:JSON.stringify(body)});return {status:res.status,body:await res.json()};};
 const target={namespace_id:'avatar:fixture-blue',avatar_id:'fixture-blue'};
 const pair=await call('/v1/harness/memory-scope',target);
 assert.equal(pair.status,200);assert.equal(pair.body.shared_revision,2);assert.equal(pair.body.record_bodies_returned,0);
 assert.deepEqual(await cli('memory-scope',target),pair.body);
 assert(!JSON.stringify(pair.body).includes('blue'));
 assert.equal(app.rt.j.events().length,0);
 const first=await call('/v1/harness/mounts',{avatar_id:'red-reaper'});assert.equal(first.status,200);assert.equal(first.body.fixture,false);assert.equal(first.body.pack.owner_revision.sequence,0);assert.deepEqual(first.body.pack.source_records,[]);assert.equal(first.body.pack.identity.avatar_id,'red-reaper');
 const second=await call('/v1/harness/mounts',{avatar_id:'red-reaper'});assert.notEqual(second.body.actor_instance,first.body.actor_instance);
 const memory=await call('/v1/harness/avatar-memory',{mount_id:first.body.id});assert.equal(memory.status,200);assert.equal(memory.body.namespace.namespace_id,'avatar:red-reaper');
 const namespaces=await call('/v1/harness/memory-namespaces',{mount_id:first.body.id});assert.equal(namespaces.status,200);assert.equal(namespaces.body.namespaces.length,2);assert.equal(namespaces.body.write_authority_granted,false);
 const shared=await call('/v1/harness/shared-memory',{mount_id:first.body.id,namespace_id:'avatar:fixture-blue'});assert.equal(shared.status,200);assert.equal(shared.body.records.length,1);assert.equal(shared.body.records[0].owner_avatar_id,'fixture-blue');assert.equal(shared.body.records[0].authored_by.id,'fixture-blue');assert(!JSON.stringify(shared.body).includes('PRIVATE BLUE OBSERVATION'));
 const contextual=await owner.context('cobalt comet',50,['avatar:fixture-blue']);assert.equal(contextual.shared_contexts[0].records.length,1);assert.equal(contextual.shared_contexts[0].records[0].record_id,'blue-public');
 const view={mode:'participant',project_id:'fixture-game',match_id:'match1',role:'opponent'};
 const scoped=await owner.context('cobalt comet',50,['avatar:fixture-blue'],view);
 assert.equal(scoped.shared_contexts[0].records[0].record_id,'blue-public');assert.deepEqual(scoped.access_policy.view,view);
 assert.equal(scoped.access_policy.base_digest,first.body.policy_revision);
 if(existsSync(contextConfig)){
  const req={mount_id:first.body.id,profile_id:'raon-nano',request:'What was the cobalt comet observation?',view,shared_namespace_ids:['avatar:fixture-blue']};
  const game=await call('/v1/harness/game-context',req);assert.equal(game.status,200,JSON.stringify(game.body));
  assert(game.body.messages[0].content.includes('cobalt comet'));assert(!JSON.stringify(game.body).includes('PRIVATE BLUE OBSERVATION'));
  assert.equal(game.body.inference_performed,false);assert.deepEqual(game.body.participant_view,view);
  const oldContext=await call('/v1/harness/game-context',{...req,history:[{text:'private coaching'}]});assert.notEqual(oldContext.status,200);
  const roleSwitch=await call('/v1/harness/game-context',{...req,view:{...view,role:'coach'}});assert.equal(roleSwitch.status,200);assert.notEqual(roleSwitch.body.cache_fingerprint,game.body.cache_fingerprint);
  const prepare={mount_id:first.body.id,profile_id:req.profile_id,request:req.request,shared_namespace_ids:req.shared_namespace_ids,skill_ids:['sky:guide']};
  const baseline=await cli('compile-context',prepare);
  assert.equal(baseline.changes.status,'baseline');assert(!JSON.stringify(baseline).includes('PRIVATE BLUE'));
  assert(baseline.messages[0].content.includes('fictional sky map'));assert.equal(baseline.inference_performed,false);
  const edit={namespace_id:target.namespace_id,operation_id:'fix-comet',expected_sequence:2,expected_digest:shared.body.source_watermark.digest,
   record_id:'blue-public',change_type:'correct',classification:'observation',content:{text:'A cobalt comet passed the west pier.'},
   sources:[{owner:'fixture',id:'comet',revision:'2'}],reason:'Fixture correction',related_records:['blue-public'],
   visibility:{shared:true,excluded_avatar_ids:[],project_id:null,match_id:null,allowed_roles:[]},
   occurred_at:null,task_id:null,run_id:null,turn_id:null,parent_event_ids:[],about_entity_ids:[],for_principal_ids:[],claimed_author:null};
  const written=await promisify(execFile)('/usr/bin/python3',['-E','-s','-B',script,'append','--apply',
   '--access-file',join(root,'blue-fixture-access.json'),'--db',join(root,'owner.db'),'--request',save('edit.json',edit)],
   {shell:false,env:{PATH:'/usr/bin:/bin',LANG:'en_US.UTF-8'},timeout:5000,killSignal:'SIGKILL',maxBuffer:65536});
  assert.equal(JSON.parse(written.stdout).head.sequence,3);
  const js=await (await fetch(app.url+'/app.js')).text();
  const nodes={},viewNode=k=>nodes[k]??={addEventListener(){},replaceChildren(){this.selectedOptions=[];}};
  viewNode('#context-profile').value=prepare.profile_id;viewNode('#context-request').value=prepare.request;
  viewNode('#context-skills').selectedOptions=[{value:'sky:guide'}];
  const env={$:viewNode,window:{addEventListener(){}},ownerMount:first.body,sharedNamespaces:()=>({shared_namespace_ids:req.shared_namespace_ids}),
    memoryCursor:null,memoryReadNamespace:null,namespaceCursor:null,api:async(path,body)=>{
     const r=await call(path,body);if(r.status!==200)throw Error('unavailable');return r.body;
    }};
  runInNewContext(js.slice(js.indexOf('let contextGeneration='),js.indexOf('wireScopeCheck();'))+'wireContextPreparation();',env,{timeout:300});
  const submit=()=>viewNode('#context-form').onsubmit({preventDefault(){},submitter:{}});
  await submit();
  assert.match(viewNode('#context-changes').textContent,/revised.*r1 → r3/);
  assert(!viewNode('#context-result').textContent.includes('west pier'));
  const fresh=await cli('compile-context',prepare);
  assert.equal(fresh.changes.status,'compared');assert.equal(fresh.changes.changes.length,0);
  assert(fresh.messages[0].content.includes('west pier'));assert.equal(fresh.tokenizer_measured,true);
  const binding=JSON.parse(readFileSync(join(root,'access.json')));
  save('access.json',{...binding,excluded_namespace_ids:[target.namespace_id]});
  const refused=await call('/v1/harness/compile-context',prepare);
  assert.notEqual(refused.status,200);assert(!JSON.stringify(refused.body).includes('blue'));
  await submit();
  for(const key of ['#context-changes','#context-result'])assert(!/blue|comet|shared:|pier/.test(viewNode(key).textContent));
  assert.match(viewNode('#context-result').textContent,/unavailable/);
  save('access.json',binding);
  assert(!JSON.stringify(app.rt.j.events()).includes('cobalt comet'));
 }
 const access=join(root,'access.json'),original=readFileSync(access,'utf8'),revoked=JSON.parse(original);revoked.excluded_namespace_ids=['avatar:fixture-blue'];writeFileSync(access,JSON.stringify(revoked));
 await assert.rejects(owner.sharedPage('avatar:fixture-blue'),{code:'namespace_access_denied'});assert.equal((await owner.discover()).namespaces.length,1);
 const stale=await call('/v1/harness/shared-memory',{mount_id:first.body.id,namespace_id:'avatar:fixture-blue'});assert.equal(stale.body.error,'policy_changed');writeFileSync(access,original);
 const task=await call('/v1/harness/turns',{request_id:'real-no-fixture',mount_id:first.body.id,text:'Do work'});assert.equal(task.body.error,'real_execution_unqualified');assert.equal(app.rt.j.all('task').length,0);
 assert.equal(app.rt.j.events()[0].provenance.acting_avatar,'red-reaper');assert.match(app.rt.j.events()[0].provenance.authority,/owner-policy:/);
 assert(!JSON.stringify(app.rt.j.all('mount')).includes('source_records'));
});
