import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdtempSync,writeFileSync,rmSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {randomUUID} from 'node:crypto';
import {Runtime} from '../src/runtime.mjs';
import {Application} from '../src/application.mjs';
import {GameParticipant,PARTICIPANT_VIEW,decisionSchema} from '../src/game-participant.mjs';
import {hash} from '../src/contract.mjs';

// A loopback stand-in for the configured local model (fixture proof only; no model is called).
async function provider(handler){
 const seen=[];
 const server=createServer(async(req,res)=>{if(req.method==='GET'){res.writeHead(200,{'Content-Type':'application/json'});res.end('{"data":[]}');return;}let b='';for await(const c of req)b+=c;const body=JSON.parse(b);seen.push(body);await handler(body,res);});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 return {url:`http://127.0.0.1:${server.address().port}/v1/chat/completions`,seen,close:()=>new Promise(r=>{server.closeAllConnections();server.close(r);})};
}
const reply=(res,content)=>{res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({choices:[{message:{content}}],usage:{prompt_tokens:10,completion_tokens:5}}));};

function packet(over={}){
 const view={seat:'B',tick:3,parties:[{id:'p1',piece:'Knight',at:'R9C5'}]};
 const decisions=[{id:'d1',subject:'Knight at R9C5',options:[{key:'hold',text:'keep its route'},{key:'o1',text:'move to R7C4'},{key:'o2',text:'move to R7C6'}]}];
 const v=over.view??view,d=over.decisions??decisions;
 return {schema:'hapa.versus.decision-request/v1',view:v,decisions:d,ref:{match_id:'local-m1',session_epoch:1,seat:'B',controller_binding_revision:'model-assisted.0.1.0',avatar_id:'red-reaper',avatar_identity_revision:'red-v1.0',tick:3,phase_id:'plan',kind:'plan',
  request_id:over.request_id??randomUUID(),choice_id:null,decision_state_hash:'abcdef0123456789',input_hash:hash({view:v,decisions:d}),...over.ref}};
}

async function setup(t,handler){
 const root=mkdtempSync(join(tmpdir(),'hapa-harness-game-'));const rt=new Runtime(root);
 const p=await provider(handler);
 const cfg=join(root,'game.json');writeFileSync(cfg,JSON.stringify({provider:{kind:'openai-compatible',url:p.url,model:'local-test-model',reasoning_effort:'none',max_tokens:200},avatars:['red-reaper']}),{mode:0o600});
 const app=new Application(rt);app.game=new GameParticipant(cfg,rt);
 t.after(async()=>{await p.close();rt.close();rmSync(root,{recursive:true,force:true});});
 return {app,rt,p};
}

test('participant-game view: one request, strict option schema, journaled receipt, no memory',async t=>{
 const {app,rt,p}=await setup(t,(b,res)=>reply(res,JSON.stringify({choices:[{decision:'d1',option:'o1'}],remark:'press the left flank'})));
 const req=packet();
 const out=await app.execute('game-decision',{request:req,deadline_ms:2000});
 assert.deepEqual(out.proposal.choices,[{decision:'d1',option:'o1'}]);
 assert.equal(out.receipt.outcome,'proposal');assert.equal(out.receipt.model_requests,1);assert.equal(out.receipt.repair_attempts,0);
 assert.equal(out.receipt.view_digest,hash(PARTICIPANT_VIEW));
 assert.equal(p.seen.length,1);
 const sent=p.seen[0];
 assert.equal(sent.response_format.json_schema.strict,true);
 assert.deepEqual(sent.response_format.json_schema.schema,decisionSchema(req));
 assert.doesNotMatch(JSON.stringify(sent.messages),/mandatory_records|owner_revision|conversation_history|source_watermark|namespace_id/,'no owner memory reaches the model');
 const ev=rt.j.all('event')?.filter?.(e=>e.type==='game_decision')??[];
 const caps=await app.execute('capabilities');
 assert.ok(caps.operations.includes('game-decision'));assert.equal(caps.game_participant.view.memory,'none');
 if(ev.length)assert.equal(ev[0].payload.request_id,req.ref.request_id);
});

test('a request ID is consumed once; duplicates are refused before any model call',async t=>{
 const {app,p}=await setup(t,(b,res)=>reply(res,JSON.stringify({choices:[],remark:''})));
 const req=packet();
 await app.execute('game-decision',{request:req,deadline_ms:2000});
 await assert.rejects(()=>app.execute('game-decision',{request:req,deadline_ms:2000}),e=>e.code==='decision_duplicate');
 assert.equal(p.seen.length,1);
});

test('deadline aborts the one request; invalid output is reported, never repaired',async t=>{
 const slow=await setup(t,async(b,res)=>{await new Promise(r=>setTimeout(r,600));reply(res,'{}');});
 const late=await slow.app.execute('game-decision',{request:packet(),deadline_ms:150});
 assert.equal(late.receipt.outcome,'deadline');assert.equal(late.proposal,null);
 const bad=await setup(t,(b,res)=>reply(res,'Sure! I will move the knight.'));
 const inv=await bad.app.execute('game-decision',{request:packet(),deadline_ms:2000});
 assert.equal(inv.receipt.outcome,'invalid_output');assert.equal(inv.proposal,null);assert.equal(bad.p.seen.length,1);
});

test('the participant view refuses memory, foreign Avatars and tampered packets',async t=>{
 const {app,p}=await setup(t,(b,res)=>reply(res,'{}'));
 const withMemory=packet({view:{seat:'B',memory:['x']}});
 await assert.rejects(()=>app.execute('game-decision',{request:withMemory,deadline_ms:2000}),e=>e.code==='participant_view_exceeded');
 await assert.rejects(()=>app.execute('game-decision',{request:packet({ref:{avatar_id:'blue-someone'}}),deadline_ms:2000}),e=>e.code==='participant_avatar_not_admitted');
 const tampered=packet();tampered.decisions[0].options.push({key:'o9',text:'teleport'});
 await assert.rejects(()=>app.execute('game-decision',{request:tampered,deadline_ms:2000}),e=>e.code==='decision_input_hash_mismatch');
 assert.equal(p.seen.length,0);
});

test('an unavailable provider is a receipt, not a crash; cancel aborts an active request',async t=>{
 const root=mkdtempSync(join(tmpdir(),'hapa-harness-game-'));const rt=new Runtime(root);t.after(()=>{rt.close();rmSync(root,{recursive:true,force:true});});
 const cfg=join(root,'game.json');writeFileSync(cfg,JSON.stringify({provider:{kind:'openai-compatible',url:'http://127.0.0.1:9/v1/chat/completions',model:'m',reasoning_effort:'none',max_tokens:100},avatars:['red-reaper']}),{mode:0o600});
 const g=new GameParticipant(cfg,rt);
 const out=await g.decide({request:packet(),deadline_ms:1000});
 assert.equal(out.receipt.outcome,'provider_unavailable');
 const hang=await setup(t,()=>{});
 const req=packet();
 const pending=hang.app.execute('game-decision',{request:req,deadline_ms:5000});
 await new Promise(r=>setTimeout(r,50));
 assert.equal((await hang.app.execute('game-decision-cancel',{request_id:req.ref.request_id})).cancelled,true);
 assert.equal((await pending).receipt.outcome,'cancelled');
});

test('a non-loopback or world-readable provider binding is refused',async t=>{
 const root=mkdtempSync(join(tmpdir(),'hapa-harness-game-'));t.after(()=>rmSync(root,{recursive:true,force:true}));
 const remote=join(root,'remote.json');writeFileSync(remote,JSON.stringify({provider:{kind:'openai-compatible',url:'http://example.com/v1',model:'m',reasoning_effort:'none',max_tokens:100},avatars:['red-reaper']}),{mode:0o600});
 assert.throws(()=>new GameParticipant(remote,null),e=>e.code==='game_provider_invalid');
 const open=join(root,'open.json');writeFileSync(open,readFileSync(remote),{mode:0o644});
 assert.throws(()=>new GameParticipant(open,null),e=>e.code==='private_game_config_required');
});

test('local-only game decisions and reviews refuse redirects before exporting either payload',async t=>{
 let escaped=0;const destination=await provider((_body,res)=>{escaped++;reply(res,'{}');});t.after(()=>destination.close());
 const {app,p}=await setup(t,(_body,res)=>{res.writeHead(307,{Location:destination.url});res.end();});
 const decision=await app.execute('game-decision',{request:packet(),deadline_ms:2000});
 assert.equal(decision.receipt.outcome,'provider_unavailable');assert.equal(escaped,0);
 const evidence={summary:'Synthetic private completed-game evidence'},review={schema:'hapa.versus.game-review-request/v1',ref:{run_id:'redirect-proof',match_id:'local-m1',seat:'B',participant_id:'red-reaper',participant_revision:'v1',agent_instance_id:'test-agent',agent_config_hash:'a'.repeat(64),review_id:'redirect-review',evidence_hash:hash(evidence),verified_final_fingerprint:'b'.repeat(64),verified_result:'B won'},evidence,citations:['event:1']};
 const result=await app.execute('game-review',{request:review,deadline_ms:2000});
 assert.equal(result.receipt.outcome,'provider_unavailable');assert.equal(escaped,0);assert.equal(p.seen.length,2);
});
