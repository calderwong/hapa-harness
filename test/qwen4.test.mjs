import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {runInNewContext} from 'node:vm';
import {Conversation} from '../src/conversation.mjs';
import {ModelStatus} from '../src/model-status.mjs';
import {previewRoute} from '../src/routing.mjs';
import {Runtime} from '../src/runtime.mjs';
import {hash} from '../src/contract.mjs';

const id='qwen4-35b-a3b-4bit';
const mockOrigin='http://127.0.0.1:'+49155;
const profiles={[id]:{id,modelId:id,baseUrl:mockOrigin+'/v1',contextWindow:12288,maxTokens:512}};
const profile=JSON.parse(readFileSync(new URL('../profiles/local.json',import.meta.url),'utf8')).profiles.find(p=>p.id===id);
const healthy={model:id,revision:profile.revision,runtime_commit:profile.runtime.mlx_lm_commit,
 verified:true,loaded:true,context_window:12288,extra:'private-canary'};
const pressure={read:async()=>null,close:async()=>{}};
function config(root,extra={}){
 const path=join(root,'native.json');
 writeFileSync(path,JSON.stringify({profiles,...extra}),{mode:0o600});
 return path;
}

test('Qwen4 preview is explicit, probe-free and fails closed for absent or automatic bindings',t=>{
 assert.equal(profile.manual_only,true);
 assert.equal(profile.artifacts.length,19);
 assert.deepEqual(profile.tools,[]);
 const root=mkdtempSync(join(tmpdir(),'hapa-manual-'));
 t.after(()=>rmSync(root,{recursive:true,force:true}));
 const status=new ModelStatus(profiles,{pressure,fetchImpl:()=>assert.fail('unexpected request')});
 const input={text:'synthetic',profile_id:id};
 const preview=previewRoute(input,{profiles},status);
 assert.equal(preview.route.mode,'explicit-profile');
 assert.equal(preview.observation.status,'unknown');
 assert.equal(preview.probes,0);
 assert.throws(()=>previewRoute(input,{profiles:{}}),{code:'route_profile_unavailable'});
 for(const extra of [{routing:{default_profile:id}},{routing:{deep_profile:id}},
  {routing:{retrieval_profile:id}},{worker:{profile_id:id}}])
  assert.throws(()=>new Conversation(null,null,null,config(root,extra)),{code:'manual_conversation_only'});
});

test('Qwen4 health requires all identity pins and returns only safe metadata',async()=>{
 const calls=[];
 for(const delta of [{model:'other'},{revision:'different'},{runtime_commit:'different'},
   {verified:false},{loaded:false},{context_window:65536},{}]){
  const status=new ModelStatus(profiles,{pressure,fetchImpl:async(url,options)=>{
   calls.push([url,options.method,options.redirect,options.body]);
   return Response.json({...healthy,...delta});
  }});
  const snapshot=await status.refresh();
  await status.close();
  assert.equal(snapshot.profiles[0].residency,Object.keys(delta).length?'unknown':'loaded');
  assert.equal(JSON.stringify(snapshot).includes('private-canary'),false);
 }
 assert.deepEqual(calls,Array(7).fill([mockOrigin+'/health','GET','error',undefined]));
});

test('synthetic Qwen4 turn checks the provider before Pi and again at transport, without fallback',async t=>{
 const root=mkdtempSync(join(tmpdir(),'hapa-manual-'));
 const rt=new Runtime(root,{maxBytes:36*1024*1024});
 const source_watermark={sequence:1};
 const owner={config:{avatarId:'paper'},context:async()=>({}),page:async()=>({access_policy:{digest:'policy'},source_watermark})};
 rt.j.put('mount',{id:'fiction',avatar_id:'paper',namespace_id:'avatar:paper',actor_instance:'test',policy_revision:'policy',fixture:false});
 const compiler={compile:async()=>({messages_digest:hash('test'),owner_revision:source_watermark,
   source_watermark,policy_digest:'policy',input_tokens:4})};
 const controller=new Conversation(rt,owner,compiler,config(root));
 t.after(async()=>{await controller.close();rt.close();rmSync(root,{recursive:true,force:true});});
 const mismatch={...healthy,verified:false},replies=[mismatch,healthy,mismatch,healthy,healthy];
 t.mock.method(globalThis,'fetch',async()=>Response.json(replies.shift()));
 const attempts=[],sent=[];
 controller.worker.run=async({runId,fileTools,profile})=>{
  attempts.push([profile.id,fileTools]);
  if(await controller.authorize(runId,'model_transport'))sent.push(profile.id);
  return {state:'worker-finished',body:'synthetic'};
 };
 for(const request_id of ['bad-first','bad-second','exact']){
  const {turn_id}=controller.admit({mount_id:'fiction',request_id,text:'synthetic',profile_id:id});
  await controller.pump();
  const turn=controller.inspect(turn_id);
  if(request_id==='exact')assert.equal(turn.state,'answered');
  else assert.equal(turn.reason,'manual_model_unavailable');
 }
 assert.deepEqual(attempts,[[id,false],[id,false]]);
 assert.deepEqual(sent,[id]);
 assert.equal(replies.length,0);
});

test('manual chat selection requires both bindings and stays disabled on withdrawal',()=>{
 const js=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
 const select={options:[{value:'auto',dataset:{},selected:true}],append(o){this.options.push(o);}};
 const show=runInNewContext(js.slice(js.indexOf('function showManualProfiles('),js.indexOf('// One local expiry'))+';showManualProfiles',
  {$:key=>{assert.equal(key,'#red-profile');return select;},document:{createElement:()=>({dataset:{}})},clearRoutePreview(){}});
 const caps={model_status:new ModelStatus(profiles,{pressure}).snapshot(),native_conversation:{configured:true}};
 show(caps);
 assert.equal(select.options[1].disabled,true);
 show({...caps,model_context:{configured:true,profiles:[{id}]}});
 assert.equal(select.options.length,2);
 assert.equal(select.options[0].selected,true);
 assert.equal(select.options[1].disabled,false);
 select.options[1].selected=true;
 show(null);
 assert.equal(select.options[1].disabled,true);
});
