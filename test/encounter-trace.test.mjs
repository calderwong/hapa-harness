import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {runInNewContext} from 'node:vm';
import {promisify} from 'node:util';
import {execFile} from 'node:child_process';
import {createServer} from 'node:http';
import {startServer} from '../src/server.mjs';
import {Conversation} from '../src/conversation.mjs';
import {hash} from '../src/contract.mjs';
import {encounterTrace,encounterWindow} from '../src/encounter-trace.mjs';
import {Runtime} from '../src/runtime.mjs';

test('one isolated Pi reply is traceable through the served controls, CLI and API',{timeout:15000},async t=>{
 const root=mkdtempSync(join(tmpdir(),'hapa-trace-'));
 let app,conversation,calls=0;
 const mock=createServer(async(req,res)=>{
  for await(const chunk of req)void chunk;
  calls++;
  res.writeHead(200,{'Content-Type':'text/event-stream'});
  for(const [delta,finish_reason] of [[{role:'assistant',content:'DO_NOT_COPY_REPLY'},null],[{},'stop']])
   res.write('data: '+JSON.stringify({id:'synthetic',object:'chat.completion.chunk',model:'fixture',choices:[{index:0,delta,finish_reason}]})+'\n\n');
  res.end('data: [DONE]\n\n');
 });
 t.after(async()=>{
  await conversation?.close();mock.closeAllConnections();
  if(mock.listening)await new Promise(r=>mock.close(r));
  await app?.close();rmSync(root,{recursive:true,force:true});
 });
 await new Promise((ok,no)=>{mock.once('error',no);mock.listen(0,'127.0.0.1',ok);});
 const config=join(root,'synthetic.json'),id='raon-nano';
 writeFileSync(config,JSON.stringify({profiles:{[id]:{id,modelId:'KRAFTON/Raon-1-nano-mlx',
  baseUrl:'http://127.0.0.1:'+mock.address().port+'/v1',contextWindow:16384,maxTokens:128}}}),{mode:0o600});
 app=await startServer({root,interval:60000});
 const {rt}=app;
 const ownerData={access_policy:{digest:'v1'},source_watermark:{sequence:2,digest:'DO_NOT_COPY_SOURCE'}};
 const owner={config:{avatarId:'test',integration:'disposable-owner'},context:async()=>ownerData,page:async()=>ownerData};
 const messages=[{role:'system',content:'DO_NOT_COPY_CONTEXT'},{role:'user',content:'DO_NOT_COPY_INPUT'}];
 const compiler={compile:async()=>({messages,messages_digest:hash(messages),input_tokens:38,profile_id:id,
  profile_digest:'synthetic',policy_digest:'v1',source_watermark:ownerData.source_watermark,owner_revision:ownerData.source_watermark})};
 rt.j.put('mount',{id:'bound',avatar_id:'test',namespace_id:'avatar:test',actor_instance:'fixture',policy_revision:'v1',fixture:false});
 conversation=new Conversation(rt,owner,compiler,config);
 const {turn_id}=conversation.admit({request_id:'first',mount_id:'bound',text:messages[1].content,profile_id:id});
 const queued=encounterWindow(rt,{});
 assert.equal(queued.rows[0].state,'queued');
 await conversation.pump();
 const turn=conversation.inspect(turn_id);
 assert.equal(turn.state,'answered');assert.equal(turn.response,'DO_NOT_COPY_REPLY');assert.equal(calls,1);
 const get=(path,options)=>fetch(app.url+path,{...options,signal:AbortSignal.timeout(2000),redirect:'error'});
 const headers={Origin:app.url,'X-Hapa-Intent':'first-party','Sec-Fetch-Site':'same-origin'};
 const session=await get('/session',{method:'POST',headers});
 headers.Cookie=session.headers.get('set-cookie').split(';')[0];await session.arrayBuffer();
 const api=async(path,input)=>{
  const r=await get(path,{method:'POST',headers,body:JSON.stringify(input)});
  assert.equal(r.status,200);
  return r.json();
 };
 const trace=await api('/v1/harness/encounter-trace',{turn_id});
 assert.equal(trace.source,'fixture');assert.equal(trace.state,'answered');
 assert.equal(trace.model_id,'KRAFTON/Raon-1-nano-mlx');assert.equal(trace.context_digest,hash(messages));
 assert.equal(trace.input_tokens,38);assert.equal(trace.output_tokens,null);
 assert.equal(trace.model_requests,1);assert.equal(trace.spans[0].outcome,'pi_transport_complete');
 assert.equal(trace.audio.deadline_misses,null);
 assert.equal(trace.events[0].type,'conversation_admitted');
 assert.equal(trace.events.at(-1).type,'conversation_answered');
 assert.doesNotMatch(JSON.stringify(trace),/DO_NOT_COPY|127\.0\.0\.1|avatar:test/);
 assert.deepEqual(await api('/v1/harness/encounter-window',{through:queued.through}),queued);
 const snapshot=await api('/v1/harness/encounter-window',{});
 assert.equal(snapshot.rows[0].marked,false);
 assert.equal(snapshot.rows[0].cache_read_tokens,null);
 assert.equal(snapshot.rows[0].state,'answered');
 assert.match(snapshot.rows[0].avatar_ref,/^[0-9a-f]{64}$/);
 assert.match(snapshot.rows[0].host_ref,/^[0-9a-f]{64}$/);
 assert(!JSON.stringify(snapshot).includes(rt.executor));
 assert.doesNotMatch(JSON.stringify(snapshot),/DO_NOT_COPY|127\.0\.0\.1|avatar:test/);
 const html=await (await get('/')).text(),js=await (await get('/app.js')).text();
 const nodes=Object.fromEntries([...html.matchAll(/id="(encounter-[^"]+)"/g)].map(([,name])=>['#'+name,{replaceChildren(){}}]));
 const $=selector=>nodes[selector];
 const setTurns=runInNewContext(js.slice(js.indexOf('function bindEncounterTrace('),js.indexOf('const setEncounterTurns='))+'bindEncounterTrace()',
  {$,api,crypto:{randomUUID:()=>'single-click'},document:{createElement:()=>({})}},{timeout:250});
 const pending=rt.j.pending();setTurns([turn]);
 await $('#encounter-inspect').onclick();
 assert.match($('#encounter-status').textContent,/Fixture/);
 assert.match($('#encounter-events').textContent,/conversation answered/);
 await $('#encounter-mark').onclick();
 assert.match($('#encounter-events').textContent,/Human marker/);
 const repeated=await api('/v1/harness/encounter-mark',{turn_id,request_id:'single-click'});
 const {stdout}=await promisify(execFile)(process.execPath,[fileURLToPath(new URL('../src/cli.mjs',import.meta.url)),
  'encounter-trace',JSON.stringify({turn_id})],{env:{HAPA_HARNESS_STATE:root},timeout:3500,killSignal:'SIGKILL',maxBuffer:65536});
 assert.deepEqual(JSON.parse(stdout),repeated);
 assert.equal(repeated.events.filter(e=>e.type==='encounter_marker').length,1);
 assert.equal(repeated.elapsed_ms,trace.elapsed_ms);
 assert.equal(rt.j.pending(),pending);assert.equal(calls,1);
 const updated=await api('/v1/harness/encounter-window',{});
 assert.equal(updated.rows[0].marked,true);
 assert.deepEqual(await api('/v1/harness/encounter-window',{through:snapshot.through}),snapshot);
 const {stdout:replay}=await promisify(execFile)(process.execPath,[fileURLToPath(new URL('../src/cli.mjs',import.meta.url)),
  'encounter-window',JSON.stringify({through:updated.through})],{env:{HAPA_HARNESS_STATE:root},timeout:3500,killSignal:'SIGKILL',maxBuffer:65536});
 assert.deepEqual(JSON.parse(replay),updated);
 const element=()=>({value:'',setAttribute(){},replaceChildren(){},append(){},click(){}});
 for(const [,name] of html.matchAll(/id="(window-[^"]+)"/g))nodes['#'+name]=element();
 let exported;
 runInNewContext(js.slice(js.indexOf('function bindEncounterWindow('),js.indexOf('const encounterWindow='))+'bindEncounterWindow()',
  {$,api,Blob,document:{createElement:element},URL:{createObjectURL(blob){exported=blob;return 'blob:mock';},revokeObjectURL(){}}},{timeout:250});
 $('#window-panel').open=true;await $('#window-latest').onclick();
 assert.match($('#window-status').textContent,/1 of 1/);
 $('#window-pause').onclick();
 await api('/v1/harness/encounter-mark',{turn_id,request_id:'later'});
 $('#window-export').onclick();
 assert.deepEqual(JSON.parse(await exported.text()),updated);
 await $('#window-latest').onclick();$('#window-export').onclick();
 assert.deepEqual(JSON.parse(await exported.text()),await api('/v1/harness/encounter-window',{}));
 assert.equal(rt.j.pending(),pending);assert.equal(calls,1);
});

test('limits and scope hold without raw data, guessed time or control capacity',t=>{
 const root=mkdtempSync(join(tmpdir(),'hapa-mark-')),rt=new Runtime(root);
 t.after(()=>{rt.close();rmSync(root,{recursive:true,force:true});});
 const mount=rt.dispatch('mount',{avatar_id:'fixture-avatar-red'});
 const turn={id:'turn-a',run_id:'run-a',mount_id:mount.id,input:'PRIVATE',profile_id:'PRIVATE',state:'PRIVATE'};
 const input={turn_id:turn.id};
 rt.j.put('chat-turn',turn);
 rt.event('conversation_admitted',{}, {turn,mount});
 rt.event('PRIVATE',{text:'PRIVATE'},{turn,mount});
 rt.event('conversation_answered',{}, {turn:{...turn,run_id:'other'},mount});
 const read=encounterTrace(rt,input);
 assert.equal(read.events.length,1);assert.equal(read.elapsed_ms,null);
 assert.equal(read.source,null);assert.doesNotMatch(JSON.stringify(read),/PRIVATE/);
 assert.throws(()=>encounterTrace(rt,{...input,text:'comment'}),{code:'invalid_fields'});
 const mark=request_id=>encounterTrace(rt,{...input,request_id},true);
 rt.recoveryOnly=true;
 assert.throws(()=>mark('first'),{code:'recovery_mutation_fenced'});rt.recoveryOnly=false;
 const max=rt.j.maxBytes;rt.j.maxBytes=rt.j.bytes();
 assert.throws(()=>mark('first'),{code:'spool_full'});rt.j.maxBytes=max;
 for(let i=0;i<8;i++)mark('m'+i);
 assert.throws(()=>mark('m8'),{code:'encounter_marker_limit'});
 assert.equal(mark('m7').events.length,9);
 rt.j.put('chat-turn',{...turn,id:'second'});
 assert.throws(()=>encounterTrace(rt,{turn_id:'second',request_id:'m0'},true),{code:'request_conflict'});
 rt.j.db.prepare("INSERT INTO events(seq,id,body) VALUES(?,?,?)").run(999,'gap','{}');
 const old=encounterTrace(rt,input);
 assert.equal(old.truncated,true);assert.equal(old.admitted_at,null);assert.equal(old.model_requests,null);
 assert.throws(()=>encounterWindow(rt,{through:1000}),{code:'invalid_cursor'});
 assert.throws(()=>encounterWindow(rt,{through:-1}),{code:'invalid_cursor'});
 assert.equal(encounterWindow(rt,{}).partial,true);
});
