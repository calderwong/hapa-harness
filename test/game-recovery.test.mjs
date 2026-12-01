import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawn} from 'node:child_process';
import {Runtime} from '../src/runtime.mjs';
import {Application} from '../src/application.mjs';
import {GameParticipant} from '../src/game-participant.mjs';
import {hash} from '../src/contract.mjs';
import {gameInput,gameOutput,config} from './helpers/game-recovery-fixture.mjs';
import {startServer} from '../src/server.mjs';

function fixture(t){
 const root=mkdtempSync(join(tmpdir(),'hapa-game-recovery-')),cfg=join(root,'game.json');
 writeFileSync(cfg,JSON.stringify(config),{mode:0o600});t.after(()=>rmSync(root,{recursive:true,force:true}));
 return {root,cfg};
}
const lookup=(kind,input)=>({kind,request_id:input.request.ref[kind==='decision'?'request_id':'review_id'],request_digest:hash(input)});
const response=kind=>new Response(JSON.stringify({choices:[{message:{content:JSON.stringify(gameOutput(kind))}}],usage:{prompt_tokens:5,completion_tokens:6}}));

test('decision and review results survive two restarts with exact receipts and zero redispatch',async t=>{
 const {root,cfg}=fixture(t);let calls=0;
 const results={};
 for(let pass=0;pass<3;pass++){
  const rt=new Runtime(root);try{
   const g=new GameParticipant(cfg,rt,{fetchImpl:async()=>{calls++;return response(calls===1?'decision':'review');}}),app=new Application(rt);app.game=g;
   for(const kind of ['decision','review']){
    const input=gameInput(kind),operation=kind==='decision'?'decide':'review';
    if(!pass)results[kind]=await g[operation](input);
    await assert.rejects(g[operation](input),e=>e.code===`${kind}_duplicate`);
    await assert.rejects(g[operation]({...input,deadline_ms:1100}),e=>e.code==='request_conflict');
    const saved=await app.execute('game-result',lookup(kind,input));
    assert.equal(saved.state,'completed');assert.deepEqual(saved.result,results[kind]);assert.equal(saved.replay_allowed,false);
    assert.equal(saved.result.receipt.request_digest,hash(input));
   }
   assert.equal(rt.j.reservations().bytes,0);assert.equal(calls,2);
   for(const event of rt.j.events().filter(e=>['game_decision','game_review'].includes(e.type))){assert.equal(event.provenance.worker,'participant-game:http/v1');assert.match(event.provenance.authored_by,/^model:participant-game:/);}
  }finally{rt.close();}
 }
});

// One exact Node child per unit, depth 1, no inherited flags/options or shell,
// 5s watchdog + SIGKILL, wait for exit before next unit. No provider/network call.
async function killedUnit(root,kind){
 if(process.env.HAPA_GAME_KILL_ROLE)throw Error('parent role required');
 const child=spawn(process.execPath,[fileURLToPath(new URL('./helpers/game-kill-child.mjs',import.meta.url)),root,kind],{shell:false,env:{PATH:process.env.PATH,HAPA_GAME_KILL_ROLE:'worker'},stdio:['ignore','pipe','pipe']});
 let out='',err='';child.stdout.on('data',b=>out+=b);child.stderr.on('data',b=>err+=b);
 let timedOut=false;const timer=setTimeout(()=>{timedOut=true;child.kill('SIGKILL');},5000);
 try{const end=await new Promise((resolve,reject)=>{child.on('error',reject);child.on('exit',(code,signal)=>resolve({code,signal}));});
  assert.throws(()=>process.kill(child.pid,0),e=>e.code==='ESRCH');assert.equal(timedOut,false,'watchdog is not an intentional interruption');return {...end,out,err};
 }finally{clearTimeout(timer);if(child.exitCode===null&&child.signalCode===null)child.kill('SIGKILL');}
}
test('two real admission-boundary SIGKILLs retain unknown holds; repeated restarted requests never dispatch',async t=>{
 const {root,cfg}=fixture(t);
 for(const kind of ['decision','review']){
  const killed=await killedUnit(root,kind);assert.equal(killed.signal,'SIGKILL',killed.err);assert.match(killed.out,/durable-admission-kill/);
  for(let resume=0;resume<2;resume++){const duplicate=await killedUnit(root,kind);assert.equal(duplicate.code,0,duplicate.err);assert.match(duplicate.out,/durable-duplicate/);}
  const rt=new Runtime(root);try{
   const g=new GameParticipant(cfg,rt),saved=g.result(lookup(kind,gameInput(kind)));
   assert.equal(saved.state,'outcome_unknown');assert.equal(saved.result,null);assert.equal(saved.replay_allowed,false);
   assert.ok(rt.j.reservations().bytes>0);
  }finally{rt.close();}
 }
});

test('admission quota and result commit failures never permit a duplicate model call',async t=>{
 const {root,cfg}=fixture(t);let calls=0;const rt=new Runtime(root,{maxBytes:500000});
 try{
  const g=new GameParticipant(cfg,rt,{fetchImpl:async()=>{calls++;return response('decision');}}),input=gameInput();
  await assert.rejects(g.decide(input),e=>e.code==='spool_full');assert.equal(calls,0);assert.equal(rt.j.get('game-request','decision:recovery-test'),null);
  rt.j.maxBytes=256*1048576;const event=rt.event.bind(rt);rt.event=(type,...args)=>{if(type==='game_decision')throw Error('commit failure');return event(type,...args);};
  await assert.rejects(g.decide(input),/commit failure/);assert.equal(calls,1);
  assert.equal(g.result(lookup('decision',input)).state,'outcome_unknown');assert.ok(rt.j.reservations().bytes>0);
  await assert.rejects(g.decide(input),e=>e.code==='decision_duplicate');assert.equal(calls,1);
 }finally{rt.close();}
});

test('legacy receipts fence replay, current identity policy protects retained results, oversized output is bounded',async t=>{
 const {root,cfg}=fixture(t);const rt=new Runtime(root);let calls=0;
 try{
  const input=gameInput(),g=new GameParticipant(cfg,rt,{fetchImpl:async()=>{calls++;return new Response('x'.repeat(65537));}});
  const out=await g.decide(input);assert.equal(out.receipt.error,'game_provider_response_limit');assert.equal(out.proposal,null);
  g.config.avatars=[];assert.throws(()=>g.result(lookup('decision',input)),e=>e.code==='participant_avatar_not_admitted');
  g.config.avatars=['red-reaper'];assert.throws(()=>g.result({...lookup('decision',input),request_digest:'0'.repeat(64)}),e=>e.code==='request_conflict');
  rt.j.transaction(()=>rt.event('game_decision',{request_id:'legacy'}));
  await assert.rejects(g.decide(gameInput('decision','legacy')),e=>e.code==='decision_duplicate');
  assert.equal(g.result(lookup('decision',gameInput('decision','legacy'))).state,'legacy_receipt_only');assert.equal(calls,1);
 }finally{rt.close();}
});

test('authenticated HTTP recovery uses retained results and serves the human lookup control',async t=>{
 const {root,cfg}=fixture(t);const rt=new Runtime(root),input=gameInput();let original;
 try{original=await new GameParticipant(cfg,rt,{fetchImpl:async()=>response('decision')}).decide(input);}finally{rt.close();}
 const server=await startServer({root,gameConfig:cfg,interval:10000});
 try{
  const url=server.url+'/v1/harness/game-result',body=JSON.stringify(lookup('decision',input));
  assert.equal((await fetch(url,{method:'POST',body})).status,401);
  const res=await fetch(url,{method:'POST',body,headers:{Authorization:`Bearer ${readFileSync(join(root,'operator.token'),'utf8')}`,'Content-Type':'application/json'}});
  assert.equal(res.status,200);assert.deepEqual((await res.json()).result,original);
  assert.match(await (await fetch(server.url)).text(),/id="game-result-form"/);
 }finally{await server.close();}
});
