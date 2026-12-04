import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
import {ModelStatus as Status} from '../src/model-status.mjs';
import {unknownPressure} from '../src/memory-pressure.mjs';
class ModelStatus extends Status {constructor(profiles,options={}){super(profiles,{pressure:{read:async()=>unknownPressure('unsupported_platform'),close:async()=>{}},...options});}}
const manifest=JSON.parse(readFileSync(new URL('../profiles/local.json',import.meta.url),'utf8'));
const profiles=Object.fromEntries(manifest.profiles.filter(p=>!p.manual_only&&p.id!=='qwen27-4bit').map(p=>[p.id,{id:p.id,modelId:p.served_id,baseUrl:`http://127.0.0.1:${p.id==='raon-nano'?8012:p.id==='raon-mini'?8011:1234}/v1`,contextWindow:p.context_window,maxTokens:64}]));
function replies(){return {
 '8012/health':{ok:true,model:profiles['raon-nano'].modelId,loaded:true,metal:true,mlx:'0.32.4',peak_memory_bytes:100,prompt_cache:{entries:2,retained_bytes:20}},
 '8011/v1/models/status':{current_model_memory:1000,final_ceiling:2000,models:[{id:profiles['raon-mini'].modelId,loaded:true,is_loading:false,max_context_window:65536,actual_size:900,model_path:'/private/path'}]},
 '8011/api/status':{status:'ok',version:'0.7.3',active_requests:1,waiting_requests:2},
 '1234/api/v1/models':{models:[{key:'hapa/qwen27-worker',size_bytes:123,loaded_instances:[]}]}
};}
test('model observations use exact owner states, share endpoint reads, expire and never infer warm capacity',async t=>{
 let now=1000,calls=0;const bodies=replies();const owner=new ModelStatus(profiles,{now:()=>now,fetchImpl:async(url,options)=>{calls++;assert.equal(options.method,'GET');assert.equal(options.redirect,'error');assert.deepEqual(options.headers,{Accept:'application/json'});return Response.json(bodies[url.replace('http://127.0.0.1:','')]);}});t.after(()=>owner.close());
 assert.equal(owner.snapshot().profiles[0].residency,'unknown');assert.equal(calls,0);
 const [a,b]=await Promise.all([owner.refresh(),owner.refresh()]);assert.deepEqual(a,b);assert.equal(calls,4);assert.equal(a.refreshing,false);assert.equal(a.profiles[0].residency,'loaded');assert.equal(a.profiles[0].context_compatible,null);assert.equal(a.profiles[0].cache.exact_prefix_hit,null);assert.equal(a.profiles[1].queue.active,1);assert.equal(a.profiles[2].residency,'not_loaded');assert.equal(a.system_memory_pressure.level,'unknown');assert(!JSON.stringify(a).includes('/private/path'));assert(a.profiles.every(p=>!p.ready_for_latency_claim));
 now=9999;await owner.refresh();assert.equal(calls,4);now=11000;assert.equal(owner.snapshot().stale,true);
 bodies['1234/api/v1/models'].models[0].loaded_instances=[{id:profiles['qwen27-worker-64k'].modelId,config:{context_length:8192,parallel:1}}];
 const c=await owner.refresh();assert.equal(calls,8);assert.equal(c.profiles[2].residency,'loaded');assert.equal(c.profiles[2].context_compatible,false);assert.equal(c.profiles[2].memory,null);assert.equal(c.profiles[3].served_id,c.profiles[2].served_id);
});
test('malformed, identity-mismatched and failed observations preserve unknown instead of unloaded/zero',async t=>{
 for(const [reply,code] of [[{ok:true,model:'another',loaded:true},'model_status_schema'],[{ok:true,model:profiles['raon-nano'].modelId},'model_status_schema'],[null,'model_status_http_401']]){
  const owner=new ModelStatus({'raon-nano':profiles['raon-nano']},{fetchImpl:async()=>reply?Response.json(reply):new Response('',{status:401})});t.after(()=>owner.close());const result=await owner.refresh();assert.equal(result.profiles[0].residency,'unknown');assert.equal(result.profiles[0].reason,code);assert.equal(result.profiles[0].memory,null);
 }
 const owner=new ModelStatus({'qwen27-worker-64k':profiles['qwen27-worker-64k']},{fetchImpl:async()=>Response.json({models:[{key:'wrong-source',loaded_instances:[{id:profiles['qwen27-worker-64k'].modelId,config:{context_length:65536}}]}]})});t.after(()=>owner.close());assert.equal((await owner.refresh()).profiles[0].reason,'model_status_identity_mismatch');
});
test('oversized responses, forbidden origins and shutdown never launch or retry an observation',async()=>{
 assert.throws(()=>new ModelStatus({nano:{...profiles['raon-nano'],baseUrl:'http://example.com/v1'}}),{code:'native_loopback_profile_required'});
 const large=new ModelStatus({'raon-nano':profiles['raon-nano']},{fetchImpl:async()=>new Response('x'.repeat(65537))});assert.equal((await large.refresh()).profiles[0].reason,'model_status_response_bound');await large.close();
 let calls=0;const owner=new ModelStatus({'raon-nano':profiles['raon-nano']},{fetchImpl:async(url,{signal})=>{calls++;return new Promise((resolve,reject)=>signal.addEventListener('abort',()=>reject(Error('private diagnostic')), {once:true}));}});
 const pending=owner.refresh();await Promise.resolve();await owner.close();const result=await pending;assert.equal(calls,1);assert.equal(result.profiles[0].reason,'model_status_timeout');assert(!JSON.stringify(result).includes('private diagnostic'));await assert.rejects(owner.refresh(),{code:'model_status_closed'});
});

test('Qwen4 requires explicit binding, verified revision, runtime and window',async t=>{
 const p=manifest.profiles.find(p=>p.id==='qwen4-35b-a3b-4bit');
 const unbound=new ModelStatus({});
 t.after(()=>unbound.close());
 assert.equal(unbound.snapshot().optional_profiles.find(o=>o.id===p.id).configured,false);
 const binding={id:p.id,modelId:p.id,baseUrl:'http://127.0.0.1:18044/v1',contextWindow:p.context_window};
 const healthy={model:p.id,revision:p.revision,runtime_commit:p.runtime.mlx_lm_commit,verified:true,loaded:true,context_window:p.context_window};
 for(const change of [{},{verified:false},{revision:'wrong'},{runtime_commit:'wrong'},{context_window:2048}]){
  const status=new ModelStatus({[p.id]:binding},{fetchImpl:async url=>{assert.equal(url,'http://127.0.0.1:18044/health');return Response.json({...healthy,...change});}});
  t.after(()=>status.close());
  assert.equal((await status.refresh()).profiles[0].residency,Object.keys(change).length?'unknown':'loaded');
 }
});
