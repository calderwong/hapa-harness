// One local model per game participant (docs/GAME_PARTICIPANT_MODELS.md). Fixture providers only:
// no model is called. Proves routing by participant, receipts naming the model actually used,
// status reporting, refusal of bad bindings, and that a single-model config is unchanged.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {randomUUID} from 'node:crypto';
import {Runtime} from '../src/runtime.mjs';
import {Application} from '../src/application.mjs';
import {GameParticipant} from '../src/game-participant.mjs';
import {hash} from '../src/contract.mjs';

async function provider(tag){
 const seen=[];
 const server=createServer(async(req,res)=>{if(req.method==='GET'){res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({data:[{id:tag}]}));return;}
  let b='';for await(const c of req)b+=c;const body=JSON.parse(b);seen.push(body);
  res.writeHead(200,{'Content-Type':'application/json'});
  res.end(JSON.stringify({model:body.model,choices:[{message:{content:JSON.stringify({summary:`plan from ${tag}`,choices:[{decision:'d1',option:'o1',why:tag,expect:'closer',risk:'exposed'}],alternative:''})},finish_reason:'stop'}],usage:{prompt_tokens:10,completion_tokens:5}}));});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 return {url:`http://127.0.0.1:${server.address().port}/v1/chat/completions`,seen,close:()=>new Promise(r=>{server.closeAllConnections();server.close(r);})};
}
const spec=(url,model)=>({kind:'openai-compatible',url,model,reasoning_effort:'none',max_tokens:200,explained_max_tokens:700});
async function setup(t,config){
 const root=mkdtempSync(join(tmpdir(),'hapa-harness-models-'));const rt=new Runtime(root);
 const cfg=join(root,'game.json');writeFileSync(cfg,JSON.stringify(config),{mode:0o600});
 const app=new Application(rt);app.game=new GameParticipant(cfg,rt);
 t.after(()=>{rt.close();rmSync(root,{recursive:true,force:true});});
 return app;
}
function decisionV2(participant){
 const view={seat:'B',tick:2},decisions=[{id:'d1',subject:'Queen at R8C5',options:[{key:'hold',text:'stay'},{key:'o1',text:'move to R6C5'}]}];
 return {schema:'hapa.versus.decision-request/v2',view,decisions,ref:{run_id:'run-1',match_id:'m1',session_epoch:1,seat:'B',controller_binding_revision:'model-assisted-shortlist.0.2.0',participant_id:participant,participant_revision:'nexus-models-1',agent_instance_id:`agent-${participant}`,agent_config_hash:'c'.repeat(64),
  tick:2,phase_id:'plan',kind:'plan',request_id:randomUUID(),choice_id:null,decision_state_hash:'abcdef0123456789',input_hash:hash({view,decisions})}};
}

test('each participant reaches its own local model; receipts and status name it', async t=>{
 const a=await provider('default'),b=await provider('thor-model'),c=await provider('leo-model');
 t.after(async()=>{await a.close();await b.close();await c.close();});
 const app=await setup(t,{provider:spec(a.url,'model-default'),providers:{ornith:spec(b.url,'ornith-1.5'),inkling:{...spec(c.url,'inkling-2-mini'),explained_max_tokens:1024}},
  participant_providers:{'versus-thor':'ornith','versus-leo':'inkling'},avatars:['red-reaper'],participants:['versus-red','versus-thor','versus-leo']});
 const red=await app.execute('game-decision',{request:decisionV2('versus-red'),deadline_ms:60000});
 const thor=await app.execute('game-decision',{request:decisionV2('versus-thor'),deadline_ms:60000});
 const leo=await app.execute('game-decision',{request:decisionV2('versus-leo'),deadline_ms:60000});
 assert.equal(a.seen.length,1);assert.equal(b.seen.length,1);assert.equal(c.seen.length,1,'one request each, to its own model');
 assert.equal(b.seen[0].model,'ornith-1.5');assert.equal(c.seen[0].model,'inkling-2-mini');
 assert.equal(c.seen[0].max_tokens,1024,'each model keeps its own token budget');
 assert.deepEqual([red.receipt.provider.model,thor.receipt.provider.model,leo.receipt.provider.model],['model-default','ornith-1.5','inkling-2-mini']);
 assert.deepEqual([red.receipt.provider.name,thor.receipt.provider.name,leo.receipt.provider.name],['default','ornith','inkling']);
 assert.equal(thor.proposal.choices[0].why,'thor-model');
 assert.notEqual(red.receipt.provider.digest,thor.receipt.provider.digest);
 const st=await app.execute('game-status');
 assert.equal(st.participant_models['versus-thor'].model,'ornith-1.5');assert.equal(st.participant_models['versus-red'].provider,'default');
 assert.deepEqual(Object.keys(st.providers).sort(),['default','inkling','ornith']);
});

test('bindings to an unadmitted participant, an unknown provider or a non-loopback model are refused', async t=>{
 const ok=spec('http://127.0.0.1:9/v1/chat/completions','m');
 for(const bad of [
  {provider:ok,providers:{x:ok},participant_providers:{'versus-nobody':'x'},avatars:['red-reaper'],participants:['versus-red']},
  {provider:ok,participant_providers:{'versus-red':'missing'},avatars:['red-reaper'],participants:['versus-red']},
  {provider:ok,providers:{x:spec('http://192.168.1.5:1234/v1/chat/completions','m')},avatars:['red-reaper']},
  {provider:ok,providers:{default:ok},avatars:['red-reaper']}]){
  await assert.rejects(setup(t,bad),e=>e.code==='game_provider_invalid');
 }
});

test('a single-model config (no providers) behaves exactly as before', async t=>{
 const a=await provider('only');t.after(()=>a.close());
 const app=await setup(t,{provider:spec(a.url,'only-model'),avatars:['red-reaper'],participants:['versus-competitor']});
 const out=await app.execute('game-decision',{request:decisionV2('versus-competitor'),deadline_ms:60000});
 assert.equal(out.receipt.provider.model,'only-model');assert.equal(out.receipt.provider.name,'default');
 const st=await app.execute('game-status');assert.equal(st.provider.model,'only-model');assert.deepEqual(Object.keys(st.providers),['default']);
});

test('game-status reports whether each model endpoint answers (no prompt is sent)', async t=>{
 const up=await provider('up');t.after(()=>up.close());
 const down=createServer();await new Promise(r=>down.listen(0,'127.0.0.1',r));const downUrl=`http://127.0.0.1:${down.address().port}/v1/chat/completions`;await new Promise(r=>down.close(r));
 const app=await setup(t,{provider:spec(up.url,'model-up'),providers:{gone:spec(downUrl,'model-gone')},participant_providers:{'versus-leo':'gone'},avatars:['red-reaper'],participants:['versus-red','versus-leo']});
 const st=await app.execute('game-status');
 assert.deepEqual(st.provider_health.default,{ok:true});
 assert.equal(st.provider_health.gone.ok,false);assert.equal(st.provider_health.gone.error,'unreachable');
 assert.equal(up.seen.length,0,'a health check never sends a prompt');
 assert.equal(st.participant_models['versus-leo'].provider,'gone','a client maps a participant to its provider health');
});
