import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdirSync,mkdtempSync,readFileSync,writeFileSync,readdirSync,statSync,existsSync,rmSync,realpathSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {runInNewContext} from 'node:vm';
import {Application} from '../src/application.mjs';
import {hash} from '../src/contract.mjs';
import {writeNativeResult} from '../src/native-effects.mjs';
import {body,fixture} from './helpers/native-receipt-child.mjs';

function panel(turn,execute){
 const js=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
 assert.ok(js.indexOf('const nativeReview=bindNativeReview()')<js.indexOf('await poll()'));
 const inspect={after:b=>assert.equal(b,repair)},repair={},view={setAttribute(){}},calls=[];
 const binding=runInNewContext(js.slice(js.indexOf('function bindNativeReview('),js.indexOf('\n}',js.indexOf('function bindNativeReview('))+2)
  +'\nbindNativeReview()',{
   document:{createElement:()=>repair},workerTurn:turn,crypto:{randomUUID:()=>'ui-'+calls.length},
   $:s=>s==='#worker-reconcile'?inspect:view,api:(path,input)=>{
    assert.equal(path,'/v1/harness/native-reconcile');calls.push(structuredClone(input));return execute(input);
   }
  });
 binding.update();
 return {inspect,repair,view,calls};
}

// One explicit file-based child, depth one, no retries, 5 s kill deadline
// plus 5 s for recovery and cleanup. No network. One temporary journal and
// WAL/SHM, a 32 MiB logical worker reservation and <2 MiB fixture files.
test('recover a published native file once after process death, without replay or false completion',{timeout:10000},async t=>{
 assert.equal(process.env.HAPA_NATIVE_RECEIPT_CHILD,undefined);
 const root=realpathSync(mkdtempSync(join(tmpdir(),'hapa-receipt-')));
 let f;
 t.after(async()=>{try{await f?.close();}finally{
  rmSync(root,{recursive:true,force:true});assert.equal(existsSync(root),false);
 }});
 const child=fileURLToPath(new URL('helpers/native-receipt-child.mjs',import.meta.url));
 const exit=spawnSync(process.execPath,[child,root],{shell:false,env:{HAPA_NATIVE_RECEIPT_CHILD:'1',TMPDIR:tmpdir()},
  timeout:5000,killSignal:'SIGKILL',maxBuffer:8192,encoding:'utf8'});
 assert.ifError(exit.error);
 assert.equal(exit.signal,'SIGKILL',exit.stderr);
 assert.throws(()=>process.kill(exit.pid,0),{code:'ESRCH'});
 f=fixture(root);
 const [turn]=f.rt.j.all('chat-turn'),turn_id=turn.id;
 assert.equal(turn.state,'outcome-unknown');
 const dir=join(root,'native',turn.run_id),artifact=join(dir,'result.txt');
 const fingerprint=path=>{
  const {ino,dev,mtimeNs}=statSync(path,{bigint:true});
  return {ino,dev,mtimeNs,body:readFileSync(path,'utf8')};
 };
 const original=fingerprint(artifact);
 assert.equal(original.body,body);
 let app;
 const connect=()=>{app=new Application(f.rt);app.conversation=f.controller;};
 connect();
 const request=input=>app.execute('native-reconcile',input);
 const ui=panel(turn,request);
 assert.equal(ui.calls.length,0);assert.ok(ui.repair.hidden);
 await ui.inspect.onclick();
 assert.match(ui.view.textContent,/published_receipt_missing/);
 assert.equal(ui.repair.hidden,false);
 const [effect]=f.controller.inspect(turn_id).effect_reconciliation.effects;
 const receipt=join(dir,effect.operation_id+'.json');
 assert.equal(existsSync(receipt),false);
 const repair={turn_id,request_id:'ui-1',recover_operation_id:effect.operation_id,expected_intent_digest:effect.intent_digest};
 const denied={code:'artifact_authority_changed'};
 const page=f.owner.page,sharedPage=f.owner.sharedPage;
 f.owner.page=async()=>({access_policy:{digest:'withdrawn'},source_watermark:{sequence:3}});
 await assert.rejects(request(repair),denied);
 f.owner.page=page;
 f.owner.sharedPage=async()=>({access_policy:{digest:'shared-policy'},source_watermark:{sequence:9}});
 await assert.rejects(request(repair),denied);
 f.owner.sharedPage=sharedPage;
 f.owner.config.principalId='other';
 await assert.rejects(request(repair),denied);
 f.owner.config.principalId='fixture-operator';
 await assert.rejects(request({...repair,expected_intent_digest:hash('changed')}),{code:'native_recovery_mismatch'});
 await assert.rejects(request({...repair,request_id:ui.calls[0].request_id}),{code:'request_conflict'});
 assert.equal(existsSync(receipt),false);
 await ui.repair.onclick();
 assert.deepEqual(ui.calls[1],repair);
 assert.ok(ui.repair.hidden);assert.match(ui.view.textContent,/File receipt recovered/);
 assert.match(ui.view.textContent,/Backend shutdown remains unverified/);
 const pinned=fingerprint(receipt);
 assert.deepEqual(JSON.parse(pinned.body),{operation_id:effect.operation_id,artifact:'result.txt',
  content_digest:hash(body),bytes:Buffer.byteLength(body)});
 assert.equal(f.dispatches(),0);
 await f.close();f=null;
 f=fixture(root);connect();
 await f.controller.pump();
 const replay=await request(repair);
 assert.deepEqual(await request({...repair,request_id:'verify-again'}),replay);
 assert.equal(replay.effects[0].state,'committed');assert.equal(replay.effects[0].body,body);
 assert.equal(replay.state,'outcome-unknown');assert.equal(replay.backend_quiescence,'unverified');
 assert.equal(replay.resume_allowed,false);assert.equal(replay.semantic_acceptance,'not_evaluated');
 assert.equal(f.controller.inspect(turn_id).state,'outcome-unknown');assert.equal(f.dispatches(),0);
 assert.deepEqual(fingerprint(artifact),original);assert.deepEqual(fingerprint(receipt),pinned);
 assert.deepEqual(readdirSync(dir).filter(n=>n.endsWith('.pending')),[]);
 const events=f.rt.j.events(),count=type=>events.filter(e=>e.type===type).length;
 for(const type of ['conversation_dispatch_intent','pi_tool_intent','pi_tool_effect_published','native_effect_receipt_recovered'])
  assert.equal(count(type),1,type);
 assert.equal(count('pi_tool_receipt'),0);
 assert.equal(JSON.stringify(events).includes(body.trim()),false);
 assert.ok(f.rt.j.bytes()<2*1024*1024);
 t.diagnostic(JSON.stringify({dispatches:1,redispatches:f.dispatches(),published:1,recovered:1,scratch_bytes:f.rt.j.bytes()}));
 f.owner.config.principalId='other';
 await assert.rejects(request(repair),denied);
 f.owner.config.principalId='fixture-operator';
 writeFileSync(artifact,'X'+body.slice(1));
 await assert.rejects(request(repair),{code:'native_effect_conflict'});
 // Changing both the file and its on-disk sidecars still conflicts with
 // the immutable intent captured before publishing those bytes.
 const intentPath=join(dir,effect.operation_id+'.effect.json');
 for(const path of [intentPath,receipt]){
  const record=JSON.parse(readFileSync(path));
  writeFileSync(path,JSON.stringify({...record,content_digest:hash('X'+body.slice(1))}));
 }
 await assert.rejects(request({request_id:'inspect-change',turn_id}),{code:'native_effect_intent_unverified'});
});

test('a second interruption between receipt link and journal commit reuses the exact receipt',async t=>{
 const root=realpathSync(mkdtempSync(join(tmpdir(),'hapa-receipt-')));
 let f=fixture(root);
 t.after(async()=>{try{await f?.close();}finally{rmSync(root,{recursive:true,force:true});}});
 const {controller}=f;
 controller.worker.run=({runId})=>{
  const dir=join(controller.worker.root,runId);
  mkdirSync(dir,{mode:0o700});
  writeNativeResult(dir,dir,{runId,callId:'paper',text:body},(type,payload)=>{
   controller.capture(runId,type,payload);
   if(type==='tool_effect_published')throw Error('fixture interruption');
  });
 };
 const {turn_id}=controller.admit({mount_id:'guide',request_id:'start',text:'Make a bridge.'},'worker');
 await controller.pump();
 const turn=controller.inspect(turn_id);
 const [effect]=controller.worker.inspectEffects(turn.run_id);
 const input={turn_id,request_id:'repair',recover_operation_id:effect.operation_id,expected_intent_digest:effect.intent_digest};
 f.rt.j.put('chat-turn',{...turn,file_grant_digest:undefined});
 await assert.rejects(controller.reconcileEffects(input),{code:'artifact_authority_changed'});
 f.rt.j.put('chat-turn',turn);
 const append=f.rt.j.append.bind(f.rt.j);
 f.rt.j.append=(event,options)=>{
  if(event.type==='native_effect_receipt_recovered')throw Error('fixture journal interruption');
  return append(event,options);
 };
 await assert.rejects(controller.reconcileEffects(input),/fixture journal interruption/);
 const path=join(controller.worker.root,turn.run_id,effect.operation_id+'.json');
 const inode=statSync(path).ino;
 assert.equal(controller.inspect(turn_id).receipt_recovery,undefined);
 await f.close();f=null;
 f=fixture(root);
 const readback=await f.controller.reconcileEffects({turn_id,request_id:'inspect'});
 assert.equal(readback.recoverable_operation_id,input.recover_operation_id);
 const result=await f.controller.reconcileEffects(input);
 assert.equal(result.effects[0].state,'committed');
 assert.equal(statSync(path).ino,inode);
 assert.equal(f.rt.j.events().filter(e=>e.type==='native_effect_receipt_recovered').length,1);
 assert.equal(f.dispatches(),0);
});
