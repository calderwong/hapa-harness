import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,writeFileSync,readFileSync,rmSync,statSync} from 'node:fs';
import {join,isAbsolute,basename} from 'node:path';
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

const ownerScript=process.env.HAPA_CAPTURE_OWNER_SCRIPT;
const skip=!(ownerScript&&isAbsolute(ownerScript)&&basename(ownerScript)==='harness_capture.py'&&
 statSync(ownerScript,{throwIfNoEntry:false})?.isFile())&&'Set HAPA_CAPTURE_OWNER_SCRIPT to a reviewed harness_capture.py';
const here=fileURLToPath(new URL('.',import.meta.url));
const namespace='game:hapa-versus';

// One in-memory provider response per explicit game request. No socket,
// external runtime, model, polling, or automatic follow-up.
async function fixtureFetch(_,options){
 const request=JSON.parse(options.body);
 const content=request.response_format?JSON.stringify({choices:[{decision:'d1',option:'o1'}],
  remark:'PRIVATE_DECISION_CANARY'}):'PRIVATE_CHAT_REPLY_CANARY';
 return new Response(JSON.stringify({model:'PRIVATE_SERVED_MODEL_CANARY',choices:[{message:{content}}],
  usage:{prompt_tokens:10,completion_tokens:5,extra:'PRIVATE_USAGE_CANARY'}}));
}
function packet(matchId,tick=3){
 const view={seat:'B',tick,parties:[{id:'p1',piece:'Knight',at:'R9C5'}]};
 const decisions=[{id:'d1',subject:'Knight at R9C5',options:[{key:'hold',text:'keep its route'},{key:'o1',text:'move to R7C4'}]}];
 return {schema:'hapa.versus.decision-request/v1',view,decisions,ref:{match_id:matchId,session_epoch:1,seat:'B',controller_binding_revision:'model-assisted.0.1.0',avatar_id:'red-reaper',avatar_identity_revision:'red-v1.0',tick,phase_id:'plan',kind:'plan',
  request_id:randomUUID(),choice_id:null,decision_state_hash:'abcdef0123456789',input_hash:hash({view,decisions})}};
}
function summary(matchId,over={}){
 return {schema:GAME_SUMMARY_SCHEMA,game:{name:'hapa-versus',revision:'test-rev'},run_id:'run-test',match_id:matchId,scenario:{seed:37,profile:'versus-default',tick_limit:80},
  seats:{A:{participant_id:'red-reaper',label:'Red'},B:{participant_id:null,label:'stock bot'}},result:{outcome:'A',reason:'capital captured',tick:31},
  replay:{verified:true,final_fingerprint:'a'.repeat(64),replay_hash:'b'.repeat(64)},...over};
}
async function setup(t,{capture=true,maxPending=32}={}){
 const dir=mkdtempSync(join(tmpdir(),'hapa-harness-capture-'));
 const cfg=join(dir,'game.json'),state=join(dir,'state'),service=join(dir,'service.json'),access=join(dir,'access.json');
 const f={};
 async function close(){
  await f.owner?.close();
  if(f.owner)assert.equal(f.owner.active,null);
  f.rt?.close();f.rt=null;
 }
 t.after(async()=>{try{await close();}finally{rmSync(dir,{recursive:true,force:true});}});
 if(capture){
  execFileSync('/usr/bin/python3',['-E','-s','-B',join(here,'capture-owner-fixture.py'),dir,ownerScript],
   {env:{PATH:'/usr/bin:/bin',LANG:'en_US.UTF-8',HAPA_CAPTURE_TEST_CHILD:'1'},shell:false,windowsHide:true,
    timeout:15000,killSignal:'SIGKILL',maxBuffer:65536});
  const configure=(path,fields)=>writeFileSync(path,JSON.stringify({...JSON.parse(readFileSync(path,'utf8')),...fields}));
  configure(service,{namespaceId:namespace});
  configure(access,{namespace_id:namespace,owner_avatar_id:'hapa-versus'});
 }
 writeFileSync(cfg,JSON.stringify({provider:{kind:'openai-compatible',url:'http://127.0.0.1:1/',model:'local-test-model',
  reasoning_effort:'none',max_tokens:200},avatars:['red-reaper'],participants:['versus-competitor']}),{mode:0o600});
 f.restart=async fault=>{
  await close();
  f.owner=capture?new CaptureOwner(service):null;
  f.rt=new Runtime(state,{maxPending,maxBytes:16*1024**2});
  f.app=new Application(f.rt,null,capture?new CaptureSync(f.rt.j,f.owner,{fault}):null);
  f.app.game=new GameParticipant(cfg,f.rt,{fetchImpl:fixtureFetch});
 };
 await f.restart();
 return f;
}
test('game decision events stay in the local journal and never enter the Second Brain outbox',async t=>{
 const {app,rt}=await setup(t,{capture:false});
 const before=rt.j.pending();
 const r=await app.execute('game-decision',{request:packet('m-local'),deadline_ms:5000});assert.equal(r.receipt.outcome,'proposal');
 const types=rt.j.db.prepare("SELECT json_extract(body,'$.type') t FROM events").all().map(x=>x.t);
 assert.ok(types.includes('game_request_admitted')&&types.includes('game_decision'),'still journaled locally');
 assert.equal(rt.j.pending(),before,'no outbox row for game request or decision events');
 const status=await app.execute('game-summary-status');
 assert.equal(status.configured,false);
 assert.equal(status.summary,null);
 assert.equal(status.admission_available,false);
});

test('one game summary per match: observed counts, namespace, idempotent, delivered by one explicit sync',{skip},async t=>{
 const {app,rt}=await setup(t);
 for(let i=0;i<2;i++)await app.execute('game-decision',{request:packet('m-1'),deadline_ms:5000});
 await app.execute('game-decision',{request:packet('m-other'),deadline_ms:5000});
 const rec=await app.execute('game-summary',summary('m-1'));
 assert.equal(rec.state,'recorded');assert.equal(rec.namespace_id,namespace);
 assert.equal(rt.j.pending(),1,'exactly the summary is queued');
 const event=JSON.parse(rt.j.db.prepare('SELECT body FROM events WHERE id=?').get(rec.event_id).body);
 assert.equal(event.type,'game_summary');assert.equal(event.provenance.owner_namespace,namespace);assert.equal(event.provenance.acting_avatar,null);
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

test('game summary refusals: no capture binding, no Harness seat, unadmitted participant, bad fields',{skip},async t=>{
 const none=await setup(t,{capture:false});
 await assert.rejects(none.app.execute('game-summary',summary('m-2')),e=>e.code==='capture_owner_unavailable');
 const {app,rt}=await setup(t);
 await assert.rejects(app.execute('game-summary',summary('m-3',{seats:{A:{participant_id:null,label:'bot'},B:{participant_id:null,label:'bot'}}})),e=>e.code==='game_summary_no_participant');
 await assert.rejects(app.execute('game-summary',summary('m-4',{seats:{A:{participant_id:'someone-else',label:'x'},B:{participant_id:null,label:'bot'}}})),e=>e.code==='participant_avatar_not_admitted');
 await assert.rejects(app.execute('game-summary',summary('m-5',{result:{outcome:'won',reason:null,tick:3}})),e=>e.code==='game_summary_outcome');
 await assert.rejects(app.execute('game-summary',{...summary('m-6'),extra:1}),e=>e.code==='invalid_fields');
 assert.equal(rt.j.pending(),0);
});

test('one remaining slot, local play, outage, lost reply and restart produce one owner receipt per match',
 {skip,timeout:60000},async t=>{
 const f=await setup(t,{maxPending:4});
 const invoke=(operation,input={})=>f.app.execute(operation,input);
 const status=match_id=>invoke('game-summary-status',match_id?{match_id}:{});
 // Previously queued raw events stay immutable. A different binding has
 // a held item. None are authority to adopt, move or expose old evidence.
 f.rt.j.transaction(()=>{
  for(const [id,type,ns] of [['legacy','game_chat',null],['raw','game_decision',namespace],
    ['foreign','admitted','other-game']]){
   f.rt.j.append({id,type,payload:{text:'PRIVATE_LEGACY_CANARY'},provenance:{owner_namespace:ns}});
  }
  f.rt.j.db.prepare("UPDATE outbox SET state='held' WHERE event_id='foreign'").run();
 });
 const original=f.rt.j.events();
 const before=await status();
 assert.deepEqual([before.held_events,before.unassigned_events,before.other_namespace_events,before.local_only_events],[1,1,1,2]);
 assert.equal(before.capacity.remaining_events,1);
 assert.equal(before.admission_available,true);
 assert.equal(before.capacity.remaining_bytes,before.capacity.max_bytes-before.capacity.used_bytes);
 assert.equal((await invoke('sync')).status,'binding_caught_up');
 const match='long-game';
 const request=summary(match,{seats:{A:{participant_id:'red-reaper',label:'PRIVATE_NAME_CANARY'},
  B:{participant_id:null,label:'PRIVATE_CHAT_REPLY_CANARY'}},result:{outcome:'draw',reason:'PRIVATE_DECISION_CANARY',tick:80}});
 const play=async tick=>{
  const result=await invoke('game-decision',{request:packet(match,tick),deadline_ms:5000});
  assert.equal(result.proposal.remark,'PRIVATE_DECISION_CANARY');
 };
 // The whole bounded match uses the actual decision journal and an in-memory
 // provider. No real provider requests or recurring game host are involved.
 for(let tick=0;tick<80;tick++)await play(tick);
 const chat=await invoke('game-chat',{deadline_ms:2000,request:{schema:'hapa.versus.playtest-chat/1',
  ref:{request_id:'test-chat',participant_id:'red-reaper',match_id:match},avatar:'Red',
  board:{tick:80,pieces:[]},messages:[{role:'user',text:'PRIVATE_CHAT_INPUT_CANARY'}]}});
 assert.equal(chat.reply,'PRIVATE_CHAT_REPLY_CANARY');
 assert.equal(f.rt.j.pending(),3);
 // Reservation pressure blocks only capture admission, not local receipts.
 f.rt.j.transaction(()=>f.rt.j.reserve('other-job',{events:1,bytes:65536}));
 assert.equal((await status()).capacity.reserved_events,1);
 await play(80);
 await assert.rejects(invoke('game-summary',request),{code:'spool_full'});
 assert.equal((await status(match)).match.state,'not_recorded');
 f.rt.j.transaction(()=>f.rt.j.release('other-job'));
 // Neither the other run nor a participant omitted from these seats may
 // contribute a model label, outcome, or body to this game's projection.
 f.rt.j.transaction(()=>{
  for(const [run_id,participant_id] of [['wrong-run','red-reaper'],['run-test','versus-competitor']])
   f.rt.event('game_review',{run_id,match_id:match,participant_id,outcome:'PRIVATE_REVIEW_CANARY',
    provider:{model:'PRIVATE_MODEL_CANARY'}},{capture:false});
 });
 const recorded=await invoke('game-summary',request);
 assert.equal((await status(match)).match.state,'pending');
 assert.equal((await status()).capacity.remaining_events,0);
 await assert.rejects(invoke('game-summary',summary('next-game')),{code:'spool_full'});
 assert.equal((await invoke('game-summary',request)).event_id,recorded.event_id);
 const offline=Object.assign(new Error('fixture offline'),{code:'capture_owner_unavailable'});
 let attempts=0;
 f.owner.call=async command=>{attempts++;assert.equal(command,'lookup');throw offline;};
 assert.equal((await invoke('sync')).status,'pending_reconciliation');
 assert.equal(attempts,1);
 assert.equal((await status()).summary.pending,1);
 await f.restart(point=>{if(point==='after_owner_commit')throw Error('simulated lost reply');});
 assert.equal((await invoke('sync')).status,'pending_reconciliation');
 assert.equal((await status(match)).summary.uncertain,1);
 assert.equal((await f.owner.call('head',{})).head.sequence,1);
 await f.restart();
 const pending=await status(match);
 assert.equal(pending.match.state,'outcome-unknown');
 assert.equal(pending.match.receipt_sequence,null);
 assert.equal((await invoke('game-summary',request)).event_id,recorded.event_id);
 const confirmed=await invoke('sync');
 assert.equal(confirmed.status,'committed');
 assert.equal(confirmed.receipt.sequence,1);
 assert.equal((await status(match)).match.receipt_sequence,1);
 const stored=await f.owner.call('read',{operation_id:recorded.event_id});
 assert.deepEqual(stored.receipt,confirmed.receipt);
 assert.equal(stored.receipt.event_sha256,recorded.event_sha256);
 assert.doesNotMatch(stored.event_json,/PRIVATE_|R7C4|move to|stock bot|127\.0\.0\.1/);
 const event=JSON.parse(stored.event_json);
 assert.equal(event.payload.personal_memory,false);
 assert.equal(event.provenance.acting_avatar,null);
 assert.equal(event.payload.harness_observed['red-reaper'].decisions.total,81);
 assert.equal(event.payload.harness_observed['red-reaper'].reviews,undefined);
 assert.equal(event.payload.harness_observed['versus-competitor'],undefined);
 assert.deepEqual(event.payload.result,{outcome:'draw',tick:80});
 const next=await invoke('game-summary',summary('next-game'));
 assert.notEqual(next.event_id,recorded.event_id);
 assert.equal((await invoke('sync')).receipt.sequence,2);
 await f.restart();
 assert.equal((await invoke('sync')).status,'binding_caught_up');
 assert.equal((await f.owner.call('head',{})).head.sequence,2);
 assert.deepEqual((await status()).summary,{pending:0,uncertain:0,held:0,acknowledged:2});
 assert.deepEqual(f.rt.j.events(0,3),original);
 assert.equal((await status()).capacity.remaining_events,1);
 assert.equal(f.rt.j.db.prepare('SELECT attempts FROM outbox WHERE event_id=?').get(recorded.event_id).attempts,1);
});

test('bound game captures hold older free-text summaries and refuse namespace or shape changes',
 {skip,timeout:15000},async t=>{
 const {app,rt,owner}=await setup(t);
 await assert.rejects(app.execute('game-summary',summary('other',{game:{name:'wrong-game',revision:'1'}})),
  {code:'game_summary_namespace'});
 await assert.rejects(app.execute('game-summary',summary('coerced',{replay:{verified:false,
  final_fingerprint:['a'.repeat(64)],replay_hash:null}})),{code:'game_summary_replay'});
 await assert.rejects(app.execute('game-summary',summary('bad',{game:{name:'hapa-versus',revision:'not an id'}})),
  {code:'invalid_identifier'});
 const old={id:'old-summary',type:'game_summary',payload:{match_id:'old',result:{reason:'PRIVATE_OLD_CANARY'}},
  provenance:{owner_namespace:namespace}};
 rt.j.transaction(()=>rt.j.append(old));
 owner.call=assert.fail;
 const refused=await app.execute('sync');
 assert.equal(refused.status,'held');
 assert.equal(refused.error,'capture_summary_unverified');
 const status=await app.execute('game-summary-status');
 assert.equal(status.held_events,1);
 assert.equal(status.summary.held,1);
 assert.doesNotMatch(JSON.stringify(status),/PRIVATE_/);
 assert.equal(rt.j.events()[0].payload.result.reason,'PRIVATE_OLD_CANARY');
});

test('only the current portable provider pin is named, and missing token counts remain unknown',{skip},async t=>{
 const {app,rt,owner}=await setup(t);
 const match_id='bounded';
 rt.j.transaction(()=>{
  const pinned=app.game.providerFor('red-reaper');
  for(const provider of [{model:'PRIVATE_MODEL_CANARY',digest:pinned.digest},
     {model:pinned.p.model,digest:'f'.repeat(64)}]){
   rt.event('game_review',{participant_id:'red-reaper',run_id:'run-test',match_id,provider,
    outcome:'PRIVATE_REVIEW_CANARY',usage:{prompt_tokens:7,completion_tokens:'PRIVATE_MODEL_TEXT'}},{capture:false});
  }
 });
 const record=await app.execute('game-summary',summary(match_id));
 const body=rt.j.db.prepare('SELECT body FROM events WHERE id=?').get(record.event_id).body;
 assert.doesNotMatch(body,/PRIVATE_|local-test-model/);
 assert.deepEqual(JSON.parse(body).payload.harness_observed['red-reaper'].reviews,
  {models:[],outcomes:{unknown:2},total:2,prompt_tokens:14,completion_tokens:null});
 owner.config.namespaceId='avatar:unrelated';
 assert.equal((await app.execute('game-summary-status')).configured,false);
 await assert.rejects(app.execute('game-summary',summary(match_id)),{code:'game_summary_namespace'});
 owner.config.namespaceId='game:another-game';
 await assert.rejects(app.execute('game-summary-status',{match_id}),{code:'capture_binding_changed'});
 assert.equal(rt.j.get('game-summary',match_id).namespace_id,namespace);
});
