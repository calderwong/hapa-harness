import test from 'node:test';
import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {mkdtempSync, readFileSync, writeFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {startServer} from '../src/server.mjs';
import {Conversation} from '../src/conversation.mjs';
import {NativePi} from '../src/native-pi.mjs';
import {ModelStatus} from '../src/model-status.mjs';
import {MemoryPressure} from '../src/memory-pressure.mjs';
import {routeTurn} from '../src/routing.mjs';

const exec=promisify(execFile);
test('draft preview uses the admission planner and only the cached profile observation',async t=>{
 const root=mkdtempSync(join(tmpdir(),'hapa-preview-'));
 let server;
 t.after(async()=>{try{await server?.close();}finally{rmSync(root,{recursive:true,force:true});}});
 function configFile(name,value){
  const path=join(root,name);
  writeFileSync(path,JSON.stringify(value),{mode:0o600});
  return path;
 }
 const catalog=JSON.parse(readFileSync(new URL('../profiles/local.json',import.meta.url)));
 const profiles=Object.fromEntries(catalog.profiles.filter(p=>['raon-mini','raon-nano'].includes(p.id)).map(p=>[
  p.id,{id:p.id,modelId:p.served_id,contextWindow:p.context_window,maxTokens:64,baseUrl:'http://127.0.0.1:1/v1'}
 ]));
 const config={profiles,routing:{default_profile:'raon-nano',deep_profile:'raon-mini'}};
 const unused=join(root,'unused');
 const calls=[];
 for(const [type,name] of [[Conversation,'admit'],[NativePi,'run'],[ModelStatus,'read'],[ModelStatus,'refresh'],[MemoryPressure,'read']]){
  t.mock.method(type.prototype,name,()=>{calls.push(type.name+'.'+name);throw Error('Unexpected work during preview');});
 }
 // Seed a recording and a fixed clock without exercising any model or pressure endpoint.
 let last=null;
 const snapshot=ModelStatus.prototype.snapshot;
 t.mock.method(ModelStatus.prototype,'snapshot',function(){
  return snapshot.call({...this,last,now:()=>13100});
 });
 server=await startServer({root,interval:3600000,nativeConfig:configFile('native.json',config),
  contextConfig:configFile('context.json',{python:unused,profiles:{}}),
  avatarConfig:configFile('owner.json',{python:unused,script:unused,accessFile:unused,db:unused,principalId:'fixture',
   namespaceId:'avatar:red',avatarId:'red',builderUrl:'http://127.0.0.1:1/',builderOffset:0,integration:'disposable-owner'})});
 const env={...process.env,HAPA_HARNESS_STATE:root};
 const cli=async(op,input={})=>JSON.parse((await exec(process.execPath,['src/cli.mjs',op,JSON.stringify(input)],{env})).stdout);
 const draft={profile_id:'auto',text:'Analyze this design'};
 const url=server.url+'/v1/harness/route-preview';
 const denied=await fetch(url,{method:'POST',body:JSON.stringify(draft)});
 assert.equal(denied.status,401);
 const before={snapshot:await cli('snapshot'),events:await cli('events')};
 const unchecked=await cli('route-preview',draft);
 assert.equal(unchecked.route.profile_id,'raon-mini');
 assert.equal(unchecked.observation.age_ms,null);
 assert.equal(unchecked.observation.memory,null);
 last={observed_at:100,profiles:[
  {profile_id:'raon-mini',residency:'loaded',memory:{model_allocation_bytes:0,backend_model_allocation_bytes:256,
   backend_ceiling_bytes:null,scope:'owner allocation report; not total system RAM'},context_compatible:false},
  {profile_id:'raon-nano',residency:'loaded',memory:{peak_device_allocated_bytes:4096,
   scope:'backend process peak; not current model residency'},context_compatible:null}
 ]};
 const explicit={...draft,profile_id:'raon-nano'};
 const expected=[];
 for(const input of [draft,explicit]){
  const preview=await cli('route-preview',input);
  assert.deepEqual(preview.route,routeTurn({input,kind:'chat',config}));
  assert.equal(preview.model_id,profiles[preview.route.profile_id].modelId);
  assert.equal(preview.observation.age_ms,13000);
  assert.equal(preview.observation.stale,true);
  assert.equal(preview.additional_memory_bytes,null);
  assert.equal(preview.latency_ms,null);
  expected.push(preview);
 }
 assert.equal(expected[0].observation.memory.model_allocation_bytes,0);
 assert.equal(expected[1].observation.memory.model_allocation_bytes,undefined);
 await assert.rejects(cli('route-preview',{...draft,profile_id:'constructor'}),e=>JSON.parse(e.stdout).error==='route_profile_unavailable');
 if(process.env.HAPA_TEST_PREVIEW_UI==='1'){
  const result=await exec('python3',['test/helpers/route-preview-ui.py',server.url],{env,timeout:45000});
  const screens=JSON.parse(result.stdout);
  assert.deepEqual(screens.map(s=>s.response),expected);
  for(const screen of screens)t.diagnostic(screen.wording);
 }
 assert.deepEqual(await cli('snapshot'),before.snapshot);
 assert.deepEqual(await cli('events'),before.events);
 assert.deepEqual(calls,[]);
});
