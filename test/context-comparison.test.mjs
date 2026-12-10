import test from 'node:test';
import assert from 'node:assert/strict';
import {execFile,spawnSync} from 'node:child_process';
import {promisify} from 'node:util';
import {mkdtempSync,writeFileSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {startServer} from '../src/server.mjs';
import {AvatarOwner} from '../src/avatar-owner.mjs';
import {ModelContext} from '../src/model-context.mjs';
import {NativePi} from '../src/native-pi.mjs';
import {hash} from '../src/contract.mjs';

const exec=promisify(execFile);
test('two Prepare receipts disclose only current owner-visible differences after revocation',async t=>{
 const root=mkdtempSync(join(tmpdir(),'hapa-context-diff-'));
 let app;
 t.after(async()=>{try{await app?.close();}finally{rmSync(root,{recursive:true,force:true});}});
 function config(name,obj){
  const path=join(root,name);writeFileSync(path,JSON.stringify(obj),{mode:0o600});return path;
 }
 const request='Review the fixture project',red='avatar:red',blue='avatar:blue',hidden='avatar:hidden-canary';
 const hiddenId='withheld-record-canary',hiddenBody='withheld body canary';
 let policy='first',revision=1,refuseRead=false,finalGate=false,primaryReads=0,packCalls=0,modelCalls=0;
 const reads=[];
 t.mock.method(NativePi.prototype,'run',()=>{modelCalls++;throw Error('unexpected inference');});
 t.mock.method(AvatarOwner.prototype,'identity',async()=>({avatar_id:'red',revision:'synthetic'}));
 t.mock.method(AvatarOwner.prototype,'call',async(op,args)=>{
  const ns=args.namespace_id;
  reads.push([op,ns]);
  if(op==='discover')return {namespaces:[red,blue,...(policy==='current'?[]:[hidden])].map(namespace_id=>({namespace_id})),next_after:null};
  if(refuseRead&&op==='context')throw Error(hiddenId+' '+hiddenBody);
  if(op==='mount')primaryReads++;
  if(ns===hidden&&policy==='current')throw Error(hiddenId+' '+hiddenBody);
  const owner=ns.slice(7),record_id=ns===hidden?hiddenId:'project-note';
  const body=ns===hidden?hiddenBody:'synthetic blue revision '+revision;
  const record={record_id,owner_avatar_id:owner,namespace_id:ns,sequence:revision,digest:hash(body),
   content:{text:body},classification:'observation',sources:[],related_records:[]};
  return {namespace:{owner_avatar_id:owner,namespace_id:ns,trust_domain_id:'test'},
   access_policy:{digest:finalGate&&op==='mount'&&primaryReads===2?'rotated-again':policy,view:{mode:'author'}},
   records:ns===red?[]:[record],mandatory_records:[],owner_revision:{sequence:revision},source_watermark:{sequence:revision}};
 });
 const packer=fileURLToPath(new URL('../scripts/pack-context.py',import.meta.url));
 t.mock.method(ModelContext.prototype,'invoke',async input=>{
  packCalls++;
  const body=spawnSync('python3',['-I','-B','-c',`import json, runpy, sys
class Counter:
 def encode(self, text, **kwargs): return text.split()
 def apply_chat_template(self, msgs, **kwargs): return json.dumps(msgs).split()
print(json.dumps(runpy.run_path(sys.argv[1])['pack'](json.load(sys.stdin), Counter())))`,packer],{input,encoding:'utf8'});
  assert.equal(body.status,0);
  return JSON.parse(body.stdout);
 });
 const unused=join(root,'unused');
 app=await startServer({root,interval:3600000,avatarConfig:config('owner.json',{python:unused,script:unused,
  accessFile:unused,db:unused,avatarId:'red',namespaceId:red,principalId:'fixture',integration:'disposable-owner',
  builderUrl:'http://127.0.0.1:1/',builderOffset:0}),
  contextConfig:config('context.json',{python:unused,profiles:{'raon-nano':{artifactDirectory:unused}}})});
 const cli=async(op,input)=>{
  const r=await exec(process.execPath,['src/cli.mjs',op,JSON.stringify(input)],{env:{...process.env,HAPA_HARNESS_STATE:root}});
  assert.equal(r.stderr,'');
  return JSON.parse(r.stdout);
 };
 const mount=await cli('mount',{avatar_id:'red'});
 const args={mount_id:mount.id,request,profile_id:'raon-nano',shared_namespace_ids:[blue,hidden]};
 const unavailable={status:'comparison_unavailable'};
 await cli('compile-context',args);
 const compare={mount_id:mount.id,request,shared_namespace_ids:[blue,hidden]};
 assert.deepEqual(await cli('compare-context',compare),unavailable);
 const first=await cli('compile-context',{...args,retain_manifest:true});
 revision++;
 const second=await cli('compile-context',{...args,retain_manifest:true});
 for(const [receipt,rev] of [[first,1],[second,2]]){
  assert.deepEqual(receipt.dependencies.map(r=>[r.record_id,r.revision]),[['project-note',rev],[hiddenId,rev]]);
 }
 policy='current';
 const remount=await cli('mount',{avatar_id:'red'});
 const authorized={...compare,authority_mount_id:remount.id};
 const expected={status:'compared',scope:'policy changed; current owner-visible records',
  changes:[{namespace_id:blue,owner_avatar_id:'blue',record_id:'project-note',change:'revised',before_revision:1,after_revision:2}]};
 const j=app.rt.j,changes=()=>j.db.prepare('SELECT total_changes() AS n').get().n;
 const before=changes(),events=j.events();
 assert.deepEqual(events.filter(e=>e.type==='context_compiled').map(e=>e.payload.source_bodies_copied),[false,false,false]);
 assert.ok(!JSON.stringify(events).includes(hiddenId)&&!JSON.stringify(events).includes(hiddenBody));
 j.db.exec('PRAGMA query_only=ON');
 const url=app.url+'/v1/harness/compare-context';
 assert.equal((await fetch(url,{method:'POST',body:JSON.stringify(authorized)})).status,401);
 reads.length=0;
 const result=await cli('compare-context',authorized);
 assert.deepEqual(result,expected);
 assert.deepEqual(reads,[['mount',red],['discover',undefined],['context',red],['context',blue],['mount',red]]);
 const headers={Authorization:'Bearer '+readFileSync(join(root,'operator.token'),'utf8'),'Content-Type':'application/json'};
 const res=await fetch(url,{method:'POST',headers,body:JSON.stringify(authorized)});
 assert.deepEqual(await res.json(),result);
 for(const input of [compare,{...authorized,request:'Different purpose'},
   {...authorized,mount_id:remount.id}]){
  assert.deepEqual(await cli('compare-context',input),unavailable);
 }
 assert.deepEqual(await cli('compare-context',{...authorized,shared_namespace_ids:[blue]}),result);
 refuseRead=true;
 assert.deepEqual(await cli('compare-context',authorized),unavailable);
 refuseRead=false;primaryReads=0;finalGate=true;
 assert.deepEqual(await cli('compare-context',authorized),unavailable);
 assert.equal(changes(),before);
 assert.deepEqual(j.events(),events);
 assert.equal(packCalls,3);
 assert.equal(modelCalls,0);
 t.diagnostic(JSON.stringify(result));
});
