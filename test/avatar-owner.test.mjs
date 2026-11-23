import test from 'node:test';import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';import {createServer} from 'node:http';
import {mkdtempSync,rmSync,existsSync,readFileSync} from 'node:fs';import {tmpdir} from 'node:os';import {join} from 'node:path';import {fileURLToPath} from 'node:url';
import {AvatarOwner} from '../src/avatar-owner.mjs';import {startServer} from '../src/server.mjs';
const script=process.env.HAPA_AVATAR_MEMORY_SCRIPT??'/Users/calderwong/Documents/Codex/2026-05-25/can-you-grab-my-1-amazon/hapa_second_brain/avatar_memory.py';
test('exact mount: real namespace owner CLI, bounded fixture Builder, API parity and no fixture execution under real identity',{skip:!existsSync(script)},async t=>{
 const root=mkdtempSync(join(tmpdir(),'hapa-harness-avatar-'));let app,owner,server,wrong=false;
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
 app=await startServer({root:join(root,'state'),interval:10000,avatarConfig:config});
 const auth={Authorization:`Bearer ${readFileSync(join(root,'state','operator.token'),'utf8')}`,'Content-Type':'application/json'};
 const call=async(path,body)=>{const res=await fetch(app.url+path,{method:'POST',headers:auth,body:JSON.stringify(body)});return {status:res.status,body:await res.json()};};
 const first=await call('/v1/harness/mounts',{avatar_id:'red-reaper'});assert.equal(first.status,200);assert.equal(first.body.fixture,false);assert.equal(first.body.pack.owner_revision.sequence,0);assert.deepEqual(first.body.pack.source_records,[]);assert.equal(first.body.pack.identity.avatar_id,'red-reaper');
 const second=await call('/v1/harness/mounts',{avatar_id:'red-reaper'});assert.notEqual(second.body.actor_instance,first.body.actor_instance);
 const memory=await call('/v1/harness/avatar-memory',{mount_id:first.body.id});assert.equal(memory.status,200);assert.equal(memory.body.namespace.namespace_id,'avatar:red-reaper');
 const task=await call('/v1/harness/turns',{request_id:'real-no-fixture',mount_id:first.body.id,text:'Do work'});assert.equal(task.body.error,'real_execution_unqualified');assert.equal(app.rt.j.all('task').length,0);
 assert.equal(app.rt.j.events()[0].provenance.acting_avatar,'red-reaper');assert.match(app.rt.j.events()[0].provenance.authority,/owner-policy:/);
 assert(!JSON.stringify(app.rt.j.all('mount')).includes('source_records'));
});
