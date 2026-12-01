import test from 'node:test';import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';import {tmpdir} from 'node:os';import {join} from 'node:path';
import {Runtime} from '../src/runtime.mjs';import {Application} from '../src/application.mjs';
import {GameRole} from '../src/game-role.mjs';import {RoleGameDecision} from '../src/game-role-decision.mjs';
import {GameParticipant} from '../src/game-participant.mjs';import {hash} from '../src/contract.mjs';
import {config,gameInput,gameOutput} from './helpers/game-recovery-fixture.mjs';
async function fixture(t){
 const root=mkdtempSync(join(tmpdir(),'hapa-role-decision-'));let rt;const conf={...config,provider:{...config.provider,model:'hapa-harness-qwen27-worker-64k'},role_context:{profile_id:'qwen27-worker-64k',context_window:65536}};
 writeFileSync(join(root,'game.json'),JSON.stringify(conf),{mode:0o600});let count=0,version=1,tokenCount=2000,loaded=true,intercept=null;
 const reader={config:{avatarId:'red-reaper',namespaceId:'avatar:red-reaper'},page:async()=>({access_policy:{digest:'p',view:{mode:'author'}}}),context:async(q,n,s,view)=>({access_policy:{base_digest:'p',digest:hash(view),view},records:[{text:'unrelated permitted shared history',version}],namespace:{namespace_id:'avatar:red-reaper',owner_avatar_id:'red-reaper'}})};
 const compiler={compile:async({owner,request,contextBudget})=>{assert.equal(contextBudget,8192);return {context_budget:contextBudget,context_tokens:1800,mandatory_count:1,selected_ids:['history'],omitted_for_budget:2,messages:[{role:'system',content:JSON.stringify(owner.records)},{role:'user',content:request}],messages_digest:hash(owner)};},measure:async({messages})=>({input_tokens:tokenCount,wire_context_digest:hash(messages)})};
 const modelStatus={profiles:[{id:'qwen27-worker-64k',modelId:conf.provider.model,baseUrl:'http://127.0.0.1:9/v1'}],refresh:async()=>({stale:false,observed_at:Date.now(),profiles:[{profile_id:'qwen27-worker-64k',served_id:conf.provider.model,residency:loaded?'loaded':'not_loaded',context_limit:65536}]})};
 let game,roles,decision,app;
 function open(){
  rt=new Runtime(join(root,'state'));rt.j.put('mount',{id:'m',fixture:false,avatar_id:'red-reaper',namespace_id:'avatar:red-reaper',policy_revision:'p'});
  game=new GameParticipant(join(root,'game.json'),rt,{fetchImpl:async(url,options)=>{count++;const body=JSON.parse(options.body);assert(body.messages[0].content.includes('unrelated permitted shared history'));assert.deepEqual(body.chat_template_kwargs,{enable_thinking:false,preserve_thinking:false,reasoning_effort:'medium'});assert(!Object.hasOwn(body,'reasoning_effort'));const replaced=await intercept?.(options);return replaced instanceof Response?replaced:new Response(JSON.stringify({choices:[{finish_reason:'stop',message:{content:JSON.stringify(gameOutput('decision'))}}],usage:{prompt_tokens:tokenCount,completion_tokens:20}}));}});
  roles=new GameRole(rt,{reader,compiler,onChange:r=>decision?.changed(r)});decision=new RoleGameDecision({game,roles,compiler,modelStatus});
  app=new Application(rt,null,null,reader,compiler);app.game=game;app.gameRole=roles;app.roleDecision=decision;
 }
 open();t.after(()=>{rt.close();rmSync(root,{recursive:true,force:true});});
 const bind={request_id:'bind1',mount_id:'m',project_id:'fixture-game',match_id:'match-1',seat:'A',session_epoch:1,role:'coach',expected_generation:0};
 const role=await app.execute('game-role-bind',bind);
 return {get rt(){return rt;},get app(){return app;},get game(){return game;},get count(){return count;},role,bind,input:{...gameInput(),role_id:role.id,role_generation:role.generation},changeSource:()=>version++,overflow:()=>tokenCount=65536,unload:()=>loaded=false,intercept:fn=>intercept=fn,reopen:()=>{rt.close();open();}};
}
test('scoped decisions retain permitted history, exact token evidence, and recover without redispatch',async t=>{
 const f=await fixture(t),r=await f.app.execute('game-role-decision',f.input);assert.equal(r.receipt.outcome,'proposal');assert.equal(r.receipt.model_requests,1);assert.equal(f.count,1);assert(r.receipt.wire_digest);
 assert.throws(()=>f.game.result({kind:'decision',request_id:f.input.request.ref.request_id,request_digest:hash(f.input)}),{code:'game_role_result_requires_current_scope'});
 assert.deepEqual(r.receipt.context_selection,{context_budget:8192,context_tokens:1800,mandatory_count:1,selected_count:1,omitted_for_budget:2});
 assert.equal(r.receipt.api_reasoning_effort,null);assert.equal(r.receipt.response_shape.finish_reason,'stop');
 f.reopen();const saved=await f.app.execute('game-role-result',f.input);assert.deepEqual(saved.result,r);assert.equal(f.count,1);
 await assert.rejects(f.app.execute('game-role-decision',f.input),{code:'decision_duplicate'});
 f.changeSource();await assert.rejects(f.app.execute('game-role-result',f.input),{code:'game_role_sources_changed'});
 assert(!JSON.stringify(f.rt.j.events()).includes('unrelated permitted shared history'));
});
test('role switch during dispatch aborts and fences an uncooperative late response and its retrieval',async t=>{
 const f=await fixture(t);f.intercept(async({signal})=>{const next=await f.app.execute('game-role-bind',{...f.bind,request_id:'bind2',role:'opponent',expected_generation:1});assert.equal(next.generation,2);assert.equal(signal.aborted,true);});
 const r=await f.app.execute('game-role-decision',f.input);assert.equal(r.proposal,null);assert.equal(r.receipt.outcome,'role_changed');assert.equal(f.app.ownerBusy,false);
 await assert.rejects(f.app.execute('game-role-result',f.input),{code:'game_role_stale'});
 assert.equal(f.rt.j.reservations().bytes,0);
});
test('oversized context and unavailable loaded profile refuse before model dispatch',async t=>{
 const f=await fixture(t);f.overflow();const r=await f.app.execute('game-role-decision',f.input);assert.equal(r.receipt.model_requests,0);assert.equal(r.receipt.error,'game_role_context_window');assert.equal(f.count,0);
 const g=await fixture(t);g.unload();const unavailable=await g.app.execute('game-role-decision',g.input);assert.equal(unavailable.receipt.error,'game_role_model_not_ready');assert.equal(g.count,0);
});
test('source-policy changes during dispatch suppress the response before it is retained',async t=>{
 const f=await fixture(t);f.intercept(async()=>f.changeSource());
 const r=await f.app.execute('game-role-decision',f.input);assert.equal(r.proposal,null);assert.equal(r.receipt.error,'game_role_sources_changed');assert.equal(f.count,1);
});
test('interrupted admission remains held on scoped lookup and never replays',async t=>{
 const f=await fixture(t);f.game.requests.admit('decision',f.input,'red-reaper');f.reopen();
 const result=await f.app.execute('game-role-result',f.input);assert.equal(result.state,'outcome_unknown');assert.equal(result.result,null);assert.equal(result.replay_allowed,false);
 await assert.rejects(f.app.execute('game-role-decision',f.input),{code:'decision_duplicate'});assert.equal(f.count,0);
});
test('empty provider answer retains response shape without accepting or storing reasoning',async t=>{
 const f=await fixture(t);f.intercept(async()=>new Response(JSON.stringify({choices:[{finish_reason:'stop',message:{content:null,reasoning_content:'private synthetic reasoning'}}],usage:{completion_tokens:5}})));
 const r=await f.app.execute('game-role-decision',f.input);assert.equal(r.proposal,null);assert.equal(r.receipt.error,'game_role_invalid_output');assert.deepEqual(r.receipt.response_shape,{finish_reason:'stop',content_bytes:0,reasoning_bytes:27,tool_call_count:0});assert(!JSON.stringify(f.rt.j.events()).includes('private synthetic reasoning'));
});
