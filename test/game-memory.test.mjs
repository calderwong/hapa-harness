import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtempSync,writeFileSync,readFileSync,rmSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {Runtime} from '../src/runtime.mjs';
import {Application} from '../src/application.mjs';
import {AvatarOwner} from '../src/avatar-owner.mjs';
import {CaptureOwner} from '../src/capture-owner.mjs';
import {CaptureSync} from '../src/capture-sync.mjs';
import {GameParticipant} from '../src/game-participant.mjs';
import {GameMemory,GameMemoryOwner} from '../src/game-memory.mjs';
import {hash} from '../src/contract.mjs';
import {config,gameInput,gameOutput} from './helpers/game-recovery-fixture.mjs';
const ownerRoot='/Users/calderwong/Documents/Codex/2026-05-25/can-you-grab-my-1-amazon/hapa_second_brain';

// One setup Python child, depth1, explicit role and isolated interpreter, no
// shell/GUI/network/retries. All owner calls below reuse the existing bounded
// OwnerCommandTransport (one child,15s +750ms cleanup). Whole fixture<32MiB.
async function setup(t){
 const root=mkdtempSync(join(tmpdir(),'hapa-game-memory-'));t.after(()=>rmSync(root,{recursive:true,force:true}));
 const child=spawn('/usr/bin/python3',['-E','-s','-B',fileURLToPath(new URL('./helpers/game-memory-owner-fixture.py',import.meta.url)),root,ownerRoot],{shell:false,env:{PATH:'/usr/bin:/bin',HAPA_GAME_MEMORY_TEST_ROLE:'setup'},stdio:['ignore','pipe','pipe']});
 let diagnostic='',timedOut=false;for(const s of [child.stdout,child.stderr])s.on('data',b=>{diagnostic+=b;if(diagnostic.length>65536)child.kill('SIGKILL');});
 const timer=setTimeout(()=>{timedOut=true;child.kill('SIGKILL');},10000);
 try{const code=await new Promise((resolve,reject)=>{child.on('error',reject);child.on('close',resolve);});assert.equal(timedOut,false);assert.equal(code,0,diagnostic);assert.throws(()=>process.kill(child.pid,0),e=>e.code==='ESRCH');}finally{clearTimeout(timer);}
 writeFileSync(join(root,'game.json'),JSON.stringify(config),{mode:0o600});
 return root;
}
function open(root){
 const rt=new Runtime(join(root,'state')),reader=new AvatarOwner(join(root,'reader.json')),writer=new GameMemoryOwner(join(root,'writer.json')),captureOwner=new CaptureOwner(join(root,'capture.json'));
 const capture=new CaptureSync(rt.j,captureOwner),game=new GameParticipant(join(root,'game.json'),rt,{fetchImpl:async()=>new Response(JSON.stringify({choices:[{message:{content:JSON.stringify(gameOutput('review'))}}]}))});
 const memory=new GameMemory(rt,{reader,writer,capture,game}),app=new Application(rt,null,capture,reader);app.gameMemory=memory;app.game=game;
 return {rt,reader,writer,captureOwner,game,memory,app,close:async()=>{await reader.close();await writer.close();await captureOwner.close();rt.close();}};
}
async function mount(f){const p=await f.reader.page(0,1);f.rt.j.put('mount',{id:'real-owner-fixture',avatar_id:'red-reaper',namespace_id:'avatar:red-reaper',fixture:false,policy_revision:p.access_policy.digest});return 'real-owner-fixture';}

test('real owner: review source commits before memory, lost append acknowledgment recovers exactly across restart',{skip:!existsSync(join(ownerRoot,'avatar_memory.py'))},async t=>{
 const root=await setup(t);let f=open(root);t.after(async()=>{if(f)await f.close();});
 const input=gameInput('review');await f.game.review(input);const mountId=await mount(f);
 const request={request_id:'remember-review',mount_id:mountId,review_id:input.request.ref.review_id,request_digest:hash(input)};
 const job=await f.app.execute('game-memory',request);assert.equal(job.state,'pending_source');assert.equal((await f.reader.page()).records.length,0);
 assert.equal((await f.app.execute('game-memory',request)).id,job.id);
 // Game request and review events are local-only (no outbox row), so the
 // memory source is the only queued event: one explicit step syncs it.
 assert.equal(f.rt.j.pending(),1);
 {const r=await f.app.execute('game-memory-step',{job_id:job.id});assert.equal(r.source_sync?.status,'committed',JSON.stringify(r));assert.equal(r.source_sync.event_id,job.source_event_id);}
 const call=f.writer.call.bind(f.writer);let appends=0;
 f.writer.call=async(command,r)=>{const result=await call(command,r);if(command==='append'){appends++;throw Object.assign(Error('lost ack'),{code:'lost_ack'});}return result;};
 const ambiguous=await f.memory.step({job_id:job.id});assert.equal(ambiguous.state,'outcome_unknown');assert.equal(appends,1);
 await f.close();f=open(root);
 const recovered=await f.memory.step({job_id:job.id});assert.equal(recovered.state,'committed');assert.equal(f.rt.j.reservations().bytes,0);
 assert.deepEqual(await f.memory.step({job_id:job.id}),recovered);
 const page=await f.reader.page(),record=page.records[0];assert.equal(page.records.length,1);assert.equal(record.classification,'generated_proposal');
 assert.equal(record.content.match_id,'match-1');assert.deepEqual(record.visibility.allowed_roles,['post-match']);
 const source=await f.captureOwner.call('read',{operation_id:job.source_event_id});
 assert.equal(record.sources[0].digest,source.receipt.digest);assert.deepEqual(JSON.parse(source.event_json).payload.review,gameOutput('review'));
 assert.equal(JSON.parse(source.event_json).provenance.worker,'participant-game:http/v1');
 // The reader can retrieve the linked review in author conversation context.
 const context=await f.reader.context(record.record_id);assert.ok(context.records.some(r=>r.record_id===record.record_id));
 // The same record is unavailable to a competitive opponent in that match.
 const access=join(root,'avatar-access.json'),binding=JSON.parse(readFileSync(access));binding.view={mode:'participant',project_id:'hapa-versus',match_id:'match-1',role:'opponent'};writeFileSync(access,JSON.stringify(binding));
 assert.equal((await f.reader.context(record.record_id)).records.length,0);
 await assert.rejects(f.memory.step({job_id:job.id}),e=>e.code==='policy_changed');
});

test('unconfigured memory and a foreign participant cannot acquire Red memory authority',async t=>{
 const root=mkdtempSync(join(tmpdir(),'hapa-game-memory-'));t.after(()=>rmSync(root,{recursive:true,force:true}));const rt=new Runtime(root);t.after(()=>rt.close());
 const m=new GameMemory(rt,{});assert.equal(m.status().configured,false);
 await assert.rejects(m.admit({request_id:'r',mount_id:'m',review_id:'v',request_digest:'a'.repeat(64)}),e=>e.code==='game_memory_unconfigured');
 const reader={config:{avatarId:'red-reaper',namespaceId:'avatar:red-reaper'},page:async()=>({access_policy:{digest:'p'}})},writer={config:{avatarId:'red-reaper',namespaceId:'avatar:red-reaper'}},capture={owner:{config:{namespaceId:'avatar:red-reaper'}}};
 rt.j.put('mount',{id:'m',avatar_id:'red-reaper',namespace_id:'avatar:red-reaper',fixture:false,policy_revision:'p'});
 const foreign=new GameMemory(rt,{reader,writer,capture,game:{result:()=>({state:'completed',result:{receipt:{outcome:'review',participant_id:'another-avatar'}}})}});
 await assert.rejects(foreign.admit({request_id:'r',mount_id:'m',review_id:'v',request_digest:'a'.repeat(64)}),e=>e.code==='game_memory_participant_mismatch');assert.equal(rt.j.all('game-memory').length,0);
});
