import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {spawn} from 'node:child_process';
import {mkdtempSync,writeFileSync,rmSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {randomUUID} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {Runtime} from '../src/runtime.mjs';
import {Application} from '../src/application.mjs';
import {GameParticipant} from '../src/game-participant.mjs';
import {CaptureOwner} from '../src/capture-owner.mjs';
import {CaptureSync} from '../src/capture-sync.mjs';
import {GAME_SUMMARY_SCHEMA} from '../src/game-summary.mjs';
import {hash} from '../src/contract.mjs';

const ownerScript=process.env.HAPA_CAPTURE_OWNER_SCRIPT??'/Users/calderwong/Documents/Codex/2026-05-25/can-you-grab-my-1-amazon/hapa_second_brain/harness_capture.py';
const here=fileURLToPath(new URL('.',import.meta.url));

async function provider(){
 const server=createServer(async(req,res)=>{res.writeHead(200,{'Content-Type':'application/json'});if(req.method==='GET'){res.end('{"data":[]}');return;}for await(const _ of req);
  res.end(JSON.stringify({choices:[{message:{content:JSON.stringify({choices:[{decision:'d1',option:'o1'}],remark:'press left'})}}],usage:{prompt_tokens:10,completion_tokens:5}}));});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 return {url:`http://127.0.0.1:${server.address().port}/v1/chat/completions`,close:()=>new Promise(r=>{server.closeAllConnections();server.close(r);})};
}
function packet(matchId){
 const view={seat:'B',tick:3,parties:[{id:'p1',piece:'Knight',at:'R9C5'}]};
 const decisions=[{id:'d1',subject:'Knight at R9C5',options:[{key:'hold',text:'keep its route'},{key:'o1',text:'move to R7C4'}]}];
 return {schema:'hapa.versus.decision-request/v1',view,decisions,ref:{match_id:matchId,session_epoch:1,seat:'B',controller_binding_revision:'model-assisted.0.1.0',avatar_id:'red-reaper',avatar_identity_revision:'red-v1.0',tick:3,phase_id:'plan',kind:'plan',
  request_id:randomUUID(),choice_id:null,decision_state_hash:'abcdef0123456789',input_hash:hash({view,decisions})}};
}
function summary(matchId,over={}){
 return {schema:GAME_SUMMARY_SCHEMA,game:{name:'hapa-versus',revision:'test-rev'},run_id:'run-test',match_id:matchId,scenario:{seed:37,profile:'versus-default',tick_limit:80},
  seats:{A:{participant_id:'red-reaper',label:'Red'},B:{participant_id:null,label:'stock bot'}},result:{outcome:'A',reason:'capital captured',tick:31},
  replay:{verified:true,final_fingerprint:'a'.repeat(64),replay_hash:'b'.repeat(64)},...over};
}
async function child(args){
 return await new Promise((resolve,reject)=>{const p=spawn('/usr/bin/python3',args,{env:{PATH:'/usr/bin:/bin',HAPA_CAPTURE_TEST_CHILD:'1'},stdio:['ignore','pipe','pipe']});let out='';p.stdout.on('data',b=>out+=b);p.stderr.on('data',b=>out+=b);p.on('error',reject);p.on('close',code=>resolve({code,out}));});
}
async function setup(t,{capture=true}={}){
 const dir=mkdtempSync(join(tmpdir(),'hapa-harness-capture-'));const p=await provider();
 let owner=null;
 if(capture){const r=await child(['-E','-s','-B',join(here,'capture-owner-fixture.py'),dir,ownerScript]);assert.equal(r.code,0,r.out);owner=new CaptureOwner(join(dir,'service.json'));}
 const rt=new Runtime(join(dir,'state'));
 const cfg=join(dir,'game.json');writeFileSync(cfg,JSON.stringify({provider:{kind:'openai-compatible',url:p.url,model:'local-test-model',reasoning_effort:'none',max_tokens:200},avatars:['red-reaper']}),{mode:0o600});
 const app=new Application(rt,null,owner?new CaptureSync(rt.j,owner):null);app.game=new GameParticipant(cfg,rt);
 t.after(async()=>{await owner?.close();await p.close();rt.close();rmSync(dir,{recursive:true,force:true});});
 return {app,rt};
}

test('game decision events stay in the local journal and never enter the Second Brain outbox',{skip:!existsSync(ownerScript)},async t=>{
 const {app,rt}=await setup(t);
 const before=rt.j.pending();
 const r=await app.execute('game-decision',{request:packet('m-local'),deadline_ms:5000});assert.equal(r.receipt.outcome,'proposal');
 const types=rt.j.db.prepare("SELECT json_extract(body,'$.type') t FROM events").all().map(x=>x.t);
 assert.ok(types.includes('game_request_admitted')&&types.includes('game_decision'),'still journaled locally');
 assert.equal(rt.j.pending(),before,'no outbox row for game request or decision events');
});

test('one game summary per match: observed counts, namespace, idempotent, delivered by one explicit sync',{skip:!existsSync(ownerScript)},async t=>{
 const {app,rt}=await setup(t);
 for(let i=0;i<2;i++)await app.execute('game-decision',{request:packet('m-1'),deadline_ms:5000});
 await app.execute('game-decision',{request:packet('m-other'),deadline_ms:5000});
 const rec=await app.execute('game-summary',summary('m-1'));
 assert.equal(rec.state,'recorded');assert.equal(rec.namespace_id,'fixture-namespace-red');
 assert.equal(rt.j.pending(),1,'exactly the summary is queued');
 const event=JSON.parse(rt.j.db.prepare('SELECT body FROM events WHERE id=?').get(rec.event_id).body);
 assert.equal(event.type,'game_summary');assert.equal(event.provenance.owner_namespace,'fixture-namespace-red');assert.equal(event.provenance.acting_avatar,null);
 assert.equal(event.payload.harness_observed['red-reaper'].decisions.total,2,'only this match');
 assert.deepEqual(event.payload.harness_observed['red-reaper'].decisions.models,['local-test-model']);
 assert.equal(event.payload.harness_observed['red-reaper'].decisions.prompt_tokens,20);
 assert.match(event.payload.result_authority,/host-supplied/);
 // the same summary again is the same record; a different one for the same match is refused
 const again=await app.execute('game-summary',summary('m-1'));assert.equal(again.state,'already_recorded');assert.equal(again.event_id,rec.event_id);
 await assert.rejects(app.execute('game-summary',summary('m-1',{result:{outcome:'B',reason:null,tick:31}})),e=>e.code==='request_conflict');
 assert.equal(rt.j.pending(),1);
 const sent=await app.execute('sync',{});assert.equal(sent.status,'committed');assert.equal(sent.event_id,rec.event_id);
 assert.equal(rt.j.pending(),0);
 assert.equal((await app.execute('sync',{})).status,'caught_up');
});

test('game summary refusals: no capture binding, no Harness seat, unadmitted participant, bad fields',{skip:!existsSync(ownerScript)},async t=>{
 const none=await setup(t,{capture:false});
 await assert.rejects(none.app.execute('game-summary',summary('m-2')),e=>e.code==='capture_owner_unavailable');
 const {app,rt}=await setup(t);
 await assert.rejects(app.execute('game-summary',summary('m-3',{seats:{A:{participant_id:null,label:'bot'},B:{participant_id:null,label:'bot'}}})),e=>e.code==='game_summary_no_participant');
 await assert.rejects(app.execute('game-summary',summary('m-4',{seats:{A:{participant_id:'someone-else',label:'x'},B:{participant_id:null,label:'bot'}}})),e=>e.code==='participant_avatar_not_admitted');
 await assert.rejects(app.execute('game-summary',summary('m-5',{result:{outcome:'won',reason:null,tick:3}})),e=>e.code==='game_summary_outcome');
 await assert.rejects(app.execute('game-summary',{...summary('m-6'),extra:1}),e=>e.code==='invalid_fields');
 assert.equal(rt.j.pending(),0);
});
