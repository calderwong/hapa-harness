import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';
import {execFile} from 'node:child_process';
import {runInNewContext} from 'node:vm';
import {startServer} from '../src/server.mjs';
import {ModelStatus} from '../src/model-status.mjs';
import {routeTurn,previewRoute} from '../src/routing.mjs';

const origin='http://127.0.0.1';
const profile=(id,modelId)=>({id,modelId,contextWindow:16384,maxTokens:512,baseUrl:origin+'/v1'});
const nano=profile('raon-nano','KRAFTON/Raon-1-nano-mlx'),mini=profile('raon-mini','Raon-1-mini-preview-mlx');
const config={profiles:{[nano.id]:nano,[mini.id]:mini},routing:{default_profile:nano.id,deep_profile:mini.id}};
const draft={text:'Analyze the fictional moon garden',profile_id:'auto'};
const sample=now=>({observed_at:now,profiles:[nano,mini].map(p=>({profile_id:p.id,served_id:p.modelId,
 configured_context_window:p.contextWindow,residency:'loaded',context_compatible:true,memory:{model_allocation_bytes:1048576}})),
 pressure:{observed_at:now,level:'normal'}});

test('preview follows chat routing, never looks up a model or quotes mismatched observations',async t=>{
 const now=Date.now(),status=new ModelStatus(config.profiles,{fetchImpl:assert.fail,now:()=>now});
 t.after(()=>status.close());
 assert.equal(previewRoute(draft,config,status).observation.status,'unknown');
 status.last=sample(now-100);
 const p=previewRoute(draft,config,status);
 assert.deepEqual(p.route,routeTurn({input:draft,kind:'chat',config}));
 assert.equal(p.route.profile_id,mini.id);
 assert.equal(p.observation.pressure,'normal');
 assert.equal(p.observation.allocation_bytes,1048576);
 assert.equal(p.estimated_cost,null);
 assert.equal(p.prompt_tokens,null);
 assert(!JSON.stringify(p).includes('garden'));
 status.last.profiles[1].served_id='other';
 assert.equal(previewRoute(draft,config,status).observation.status,'unknown');
 assert.throws(()=>previewRoute({...draft,profile_id:'constructor'},config,status),{code:'route_profile_unavailable'});
 assert.throws(()=>previewRoute({...draft,refresh:true},config,status),{code:'invalid_fields'});
});

const element=tag=>({tag,children:[],append(...items){this.children.push(...items);},setAttribute(){},
 addEventListener(name,listener){this['on'+name]=listener;}});
test('operator UI, API and CLI read stale routes, separate demo windows and interrupted tasks without dispatch',{timeout:16000},async t=>{
 const root=mkdtempSync(join(tmpdir(),'hh-readouts-'));
 let app;
 t.after(async()=>{try{await app?.close();}finally{rmSync(root,{recursive:true,force:true});}});
 const save=(name,x)=>{const p=join(root,name);writeFileSync(p,JSON.stringify(x),{mode:0o600});return p;};
 const absent=join(root,'no-executable');
 const avatarConfig=save('reader.json',{integration:'disposable-owner',namespaceId:'avatar:fixture',principalId:'fixture',
  avatarId:'fixture',python:absent,script:absent,db:absent,accessFile:absent,builderOffset:0,builderUrl:origin});
 const contextConfig=save('compiler.json',{python:absent,profiles:{}});
 const observed=Date.now()-12000,original=ModelStatus.prototype.snapshot;
 // Inject a cache, never perform a model probe.
 t.mock.method(ModelStatus.prototype,'snapshot',function(){
  this.last=sample(observed);this.now=()=>observed+12000;
  return original.call(this);
 });
 const refresh=t.mock.method(ModelStatus.prototype,'refresh',assert.fail);
 app=await startServer({root,avatarConfig,contextConfig,nativeConfig:save('native.json',config),interval:60000});
 const headers={Origin:app.url,'X-Hapa-Intent':'first-party','Sec-Fetch-Site':'same-origin'};
 const get=(path,opts={})=>fetch(app.url+path,{...opts,redirect:'error',signal:AbortSignal.timeout(2500)});
 const session=await get('/session',{method:'POST',headers});
 headers.Cookie=session.headers.get('set-cookie').split(';')[0];await session.arrayBuffer();
 const api=async(path,body)=>{
  const response=await get(path,{method:'POST',headers,body:JSON.stringify(body)});
  assert.equal(response.status,200);
  return response.json();
 };
 const cli=async(op,body)=>{
  const {stdout}=await promisify(execFile)(process.execPath,[fileURLToPath(new URL('../src/cli.mjs',import.meta.url)),op,JSON.stringify(body)],
   {env:{HAPA_HARNESS_STATE:root},timeout:3500,killSignal:'SIGKILL',shell:false,windowsHide:true,maxBuffer:65536});
  return JSON.parse(stdout);
 };
 const html=await (await get('/')).text(),js=await (await get('/app.js')).text();
 const rt=app.rt;rt.clock=()=>12345;
 const mount=rt.dispatch('mount',{avatar_id:'fixture-avatar-red'});
 const turn=rt.dispatch('turn',{request_id:'one',mount_id:mount.id,text:'fictional task'});
 rt.tick();
 const task=rt.inspect(turn.task_id);
 const changes=()=>rt.j.db.prepare('SELECT total_changes() AS n').get().n;
 const before=changes();
 const nodes={};for(const [,id] of html.matchAll(/id="([^"]+)"/g))nodes['#'+id]=element('input');
 const $=k=>nodes[k];const timeouts=new Map();let nonce=0,clock=Date.now();
 const doc={...element('document'),createElement:element};
 const sandbox={$,api,document:doc,window:element('window'),Date:class extends Date {static now(){return clock;}},
  setTimeout:(fn,ms)=>{assert(ms>0&&ms<=60000);timeouts.set(++nonce,fn);return nonce;},clearTimeout:id=>timeouts.delete(id)};
 runInNewContext(js.slice(js.indexOf('function wireRoutePreview('),js.indexOf("$('#red-compose').onsubmit=")),sandbox,{timeout:400});
 const profile=$('#red-profile'),message=$('#red-prompt'),preview=$('#route-preview'),reading=$('#route-reading');
 profile.value='auto';message.value=draft.text;
 await preview.onclick();
 const viaCli=await cli('route-preview',draft);
 assert.deepEqual(viaCli,await api('/v1/harness/route-preview',draft));
 assert.equal(viaCli.observation.status,'stale');
 assert.equal(viaCli.observation.residency,'unknown');
 assert(reading.textContent.includes(viaCli.route.profile_id));
 assert.match(reading.textContent,/Stale reading \(12 s/);
 assert(!reading.textContent.includes('loaded'));
 const late=preview.onclick();profile.value=nano.id;profile.onchange();await late;
 assert.equal(reading.hidden,true);await preview.onclick();
 assert(reading.textContent.includes(nano.id));
 assert.equal(message.value,draft.text);
 message.oninput();assert.equal(reading.hidden,true);
 const picker=$('#allowance-provider'),read=$('#allowance-read'),balance=$('#allowance-reading');
 const stable=({age_ms,...other})=>other;
 for(const [id,unit,count] of [['demo-orbit','requests',7],['demo-tide','tokens',3200]]){
  picker.value=id;picker.onchange();assert.match(balance.textContent,/No sample/);
  await read.onclick();
  const input={provider_id:id,observed_at:clock};
  const result=await cli('provider-allowance',input);
  assert.deepEqual(stable(await api('/v1/harness/provider-allowance',input)),stable(result));
  assert.equal(result.unit,unit);
  if(result.status==='current')assert(balance.textContent.includes(count+' of '+result.limit+' '+unit));
  assert(timeouts.size<=1);
 }
 clock+=61000;for(const fn of timeouts.values())fn();
 assert(!balance.textContent.includes('3200 of'));
 picker.value='demo-orbit';picker.onchange();
 assert.match(balance.textContent,/expired/);assert(!balance.textContent.includes('7 of'));
 const expired=await cli('provider-allowance',{provider_id:'demo-orbit',observed_at:observed-65000});
 assert.equal(expired.status,'expired');assert.equal(expired.remaining,null);
 const target={task_id:task.id};
 const timeline=await cli('task-timeline',target);
 assert.deepEqual(timeline,await api('/v1/harness/task-timeline',target));
 assert.equal(timeline.ended_at,null);
 const details=element('details'),pre=element('pre');pre.before=node=>details.append(node);
 await runInNewContext(js.slice(js.indexOf('async function showTaskTimeline('))+'\nshowTaskTimeline(task,details,pre)',
  {...sandbox,task,details,pre,button:(textContent,onclick)=>({textContent,onclick})},{timeout:400});
 const [label,status,list]=details.children[0].children;
 assert(status.textContent.startsWith('Last event #'+timeline.last_event.sequence+' ·'));
 assert.match(status.textContent,/End open/);assert(!list.textContent.includes('fictional task'));
 const filter=label.children[0];filter.value='1';await filter.onchange();
 const run=await api('/v1/harness/task-timeline',{...target,run_id:task.runs[0].id});
 assert(status.textContent.startsWith('Last event #'+run.last_event.sequence+' ·'));
 assert.equal(changes(),before);assert.equal(refresh.mock.callCount(),0);
 assert.equal(rt.j.all('chat-turn').length,0);
});
