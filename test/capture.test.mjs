import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtempSync,rmSync,existsSync,readFileSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {Journal} from '../src/journal.mjs';
import {CaptureOwner} from '../src/capture-owner.mjs';
import {CaptureSync} from '../src/capture-sync.mjs';
import {Application} from '../src/application.mjs';
import {Runtime} from '../src/runtime.mjs';
import {captureInput,restoreInput} from '../src/input-capture.mjs';
const ownerScript=process.env.HAPA_CAPTURE_OWNER_SCRIPT??'/Users/calderwong/Documents/Codex/2026-05-25/can-you-grab-my-1-amazon/hapa_second_brain/harness_capture.py';
const here=fileURLToPath(new URL('.',import.meta.url));
async function child(executable,args){
 let proc,timer,killTimer;const output=[];let bytes=0;
 try{return await new Promise((resolve,reject)=>{
  proc=spawn(executable,args,{execArgv:[],shell:false,detached:false,env:{PATH:'/usr/bin:/bin',LANG:'en_US.UTF-8',HAPA_CAPTURE_TEST_CHILD:'1'},stdio:['ignore','pipe','pipe']});
  const stop=()=>{proc.kill('SIGTERM');killTimer=setTimeout(()=>proc.kill('SIGKILL'),750);};
  timer=setTimeout(stop,20000);
  for(const stream of [proc.stdout,proc.stderr])stream.on('data',b=>{bytes+=b.length;if(bytes>65536)stop();else output.push(b);});
  proc.on('error',reject);proc.on('close',(code,signal)=>resolve({code,signal,output:Buffer.concat(output).toString()}));
 });}finally{clearTimeout(timer);clearTimeout(killTimer);}
}
async function setup(t){
 const root=mkdtempSync(join(tmpdir(),'hapa-harness-capture-'));
 const cleanup=[];t.after(async()=>{try{for(const close of cleanup.toReversed())await close();}finally{rmSync(root,{recursive:true,force:true});}});
 const setup=await child('/usr/bin/python3',['-E','-s','-B',join(here,'capture-owner-fixture.py'),root,ownerScript]);assert.equal(setup.code,0,setup.output);
 return {root,config:join(root,'service.json'),state:join(root,'state'),cleanup};
}
function add(j,id){j.transaction(()=>j.append({id,type:'admitted',payload:{text:'Exact source'},provenance:{owner_namespace:'fixture-namespace-red',acting_avatar:'fixture-avatar-red',task_id:'task-test',producer_model:{value:null,reason:'fixture'}}}));}

test('real owner CLI: two SIGKILL acknowledgment losses reconcile without duplicate source events',{skip:!existsSync(ownerScript)},async t=>{
 const f=await setup(t);let j=new Journal(f.state);add(j,'capture-1');add(j,'capture-2');j.close();
 for(let i=1;i<=2;i++){
  const killed=await child(process.execPath,[join(here,'capture-crash-child.mjs'),f.state,f.config]);assert.equal(killed.signal,'SIGKILL',killed.output);
  j=new Journal(f.state);const owner=new CaptureOwner(f.config);const sync=new CaptureSync(j,owner);
  try{const result=await sync.step();assert.equal(result.status,'committed');assert.equal(result.receipt.sequence,i);assert.equal(result.subscriber_acknowledgment,'not_dispatched');assert.equal(j.db.prepare('SELECT attempts FROM outbox WHERE event_id=?').get(`capture-${i}`).attempts,1);}finally{await owner.close();j.close();}
 }
 j=new Journal(f.state);const owner=new CaptureOwner(f.config);
 try{assert.equal(j.syncStatus('task-test').status,'committed');assert.equal((await owner.call('head',{})).head.sequence,2);assert.equal((await new CaptureSync(j,owner).step()).status,'caught_up');}finally{await owner.close();j.close();}
});

test('real owner CLI: outage retains source; revoked grant refuses then original operation resumes',{skip:!existsSync(ownerScript)},async t=>{
 const f=await setup(t),j=new Journal(f.state),owner=new CaptureOwner(f.config);f.cleanup.push(async()=>{await owner.close();j.close();});add(j,'capture-outage');
 const sync=new CaptureSync(j,owner);const access=join(f.root,'access.json'),original=readFileSync(access,'utf8'),binding=JSON.parse(original);binding.permissions.append=false;writeFileSync(access,JSON.stringify(binding));
 assert.equal((await sync.step()).status,'pending_reconciliation');assert.equal(j.pending(),1);assert.equal((await owner.call('head',{})).head.sequence,0);
 writeFileSync(access,original);assert.equal((await sync.step()).status,'committed');assert.equal(j.pending(),0);
 const read=await owner.call('read',{operation_id:'capture-outage'});assert.equal(read.receipt.recorded_by,'fixture-host');assert.equal(JSON.parse(read.event_json).id,'capture-outage');
});

test('real owner CLI: conflicting owner head holds exact prepared intent; no blind rebase',{skip:!existsSync(ownerScript)},async t=>{
 const f=await setup(t),j=new Journal(f.state),owner=new CaptureOwner(f.config);f.cleanup.push(async()=>{await owner.close();j.close();});add(j,'capture-held');
 const sync=new CaptureSync(j,owner,{fault:point=>{if(point==='before_owner_append')throw Error('simulated interruption');}});await sync.step();
 const prepared=j.get('capture-request','capture-held');const foreign=JSON.parse(j.db.prepare('SELECT body FROM events WHERE id=?').get('capture-held').body);foreign.id='other';
 const raw=JSON.stringify(foreign);const {hash}=await import('../src/contract.mjs');await owner.call('append',{...prepared.request,operation_id:'other',event_json:raw,event_sha256:hash(raw)});
 const resumed=new CaptureSync(j,owner);assert.equal((await resumed.step()).status,'held');assert.equal((await resumed.step()).reason,'revision_conflict');assert.equal((await owner.call('head',{})).head.sequence,1);
});

test('capture intent references one immutable source body and supports legacy prepared bodies without migration',{skip:!existsSync(ownerScript)},async t=>{
 const f=await setup(t),j=new Journal(f.state),owner=new CaptureOwner(f.config);f.cleanup.push(async()=>{await owner.close();j.close();});
 j.transaction(()=>j.append({id:'capture-large-ref',type:'admitted',payload:{text:'source-data '.repeat(5000)},provenance:{owner_namespace:'fixture-namespace-red',acting_avatar:'fixture-avatar-red'}}));
 const body=j.db.prepare('SELECT body FROM events WHERE id=?').get('capture-large-ref').body;
 const interrupted=new CaptureSync(j,owner,{fault:point=>{if(point==='before_owner_append')throw Error('interrupted');}});await interrupted.step();const prepared=j.get('capture-request','capture-large-ref');
 assert.equal(prepared.source.kind,'immutable-operational-event');assert.equal(prepared.request.event_json,undefined);assert(Buffer.byteLength(JSON.stringify(prepared))<1024);
 assert.equal((await new CaptureSync(j,owner).step()).status,'committed');assert.equal((await owner.call('read',{operation_id:'capture-large-ref'})).event_json,body);
 add(j,'capture-legacy-body');await interrupted.step();const legacy=j.get('capture-request','capture-legacy-body');delete legacy.source;legacy.request.event_json=j.db.prepare('SELECT body FROM events WHERE id=?').get(legacy.id).body;j.transaction(()=>j.put('capture-request',legacy));
 assert.equal((await new CaptureSync(j,owner).step()).status,'committed');assert.deepEqual(j.get('capture-request',legacy.id),legacy);
});

test('real owner preserves compressed input bytes through compact intents and canonical readback',{skip:!existsSync(ownerScript)},async t=>{
 const f=await setup(t),j=new Journal(f.state),owner=new CaptureOwner(f.config);f.cleanup.push(async()=>{await owner.close();j.close();});
 const value={messages:[{role:'user',content:'Exact required source 🐉 '.repeat(4000)}]},emitted=[];
 j.transaction(()=>captureInput((type,payload)=>{const event={id:'compressed-'+emitted.length,type,payload,provenance:{owner_namespace:'fixture-namespace-red',acting_avatar:'fixture-avatar-red'}};j.append(event);emitted.push(event);},'context',value));
 const sync=new CaptureSync(j,owner),read=[];for(const event of emitted){assert.equal((await sync.step()).status,'committed');const source=await owner.call('read',{operation_id:event.id});read.push(JSON.parse(source.event_json));assert.equal(j.get('capture-request',event.id).request.event_json,undefined);}
 const manifest=read.find(e=>e.type==='context').payload;assert.equal(manifest.compression,'gzip');assert.deepEqual(restoreInput(manifest,read.filter(e=>e.type==='context_chunk').map(e=>e.payload)),value);assert.equal((await sync.step()).status,'caught_up');
});

test('a corrupted capture source reference holds before append and never silently rewrites its intent',{skip:!existsSync(ownerScript)},async t=>{
 const f=await setup(t),j=new Journal(f.state),owner=new CaptureOwner(f.config);f.cleanup.push(async()=>{await owner.close();j.close();});add(j,'capture-corrupt-ref');
 await new CaptureSync(j,owner,{fault:point=>{if(point==='before_owner_append')throw Error('interrupted');}}).step();const intent=j.get('capture-request','capture-corrupt-ref');intent.source.id='another-source';j.transaction(()=>j.put('capture-request',intent));
 const sync=new CaptureSync(j,owner),held=await sync.step();assert.equal(held.status,'held');assert.equal(held.error,'capture_source_reference_mismatch');assert.equal((await owner.call('head',{})).head.sequence,0);assert.equal((await sync.step()).reason,'capture_source_reference_mismatch');assert.deepEqual(j.get('capture-request',intent.id),intent);
});

test('application exposes pending/committed source state without recursively capturing sync receipts',{skip:!existsSync(ownerScript)},async t=>{
 const f=await setup(t),rt=new Runtime(f.state),owner=new CaptureOwner(f.config);f.cleanup.push(async()=>{await owner.close();rt.close();});const sync=new CaptureSync(rt.j,owner),app=new Application(rt,null,sync);
 rt.event('fixture-proof',{});assert.equal((await app.execute('sync-status')).pending_events,1);assert.equal((await app.execute('sync')).status,'committed');assert.equal((await app.execute('sync-status')).status,'committed');assert.equal(rt.j.events().length,1);
 assert.equal((await app.execute('capabilities')).capture_owner.integration,'disposable-owner');
});

test('namespace binding skips unrelated pending events without acknowledging them',{skip:!existsSync(ownerScript)},async t=>{
 const f=await setup(t),j=new Journal(f.state),owner=new CaptureOwner(f.config);f.cleanup.push(async()=>{await owner.close();j.close();});
 j.transaction(()=>j.append({id:'other-avatar',type:'admitted',payload:{},provenance:{owner_namespace:'other-namespace'}}));
 add(j,'bound-avatar');const sync=new CaptureSync(j,owner);
 const result=await sync.step();assert.equal(result.event_id,'bound-avatar');assert.equal(result.status,'committed');
 assert.equal((await sync.step()).status,'binding_caught_up');assert.equal(j.pending(),1);
 assert.equal(j.db.prepare('SELECT state FROM outbox WHERE event_id=?').get('other-avatar').state,'pending');
 assert.equal((await owner.call('head',{})).head.sequence,1);
});


test('live capture binding leaves unassigned legacy events pending instead of claiming an Avatar',{skip:!existsSync(ownerScript)},async t=>{
 const f=await setup(t),j=new Journal(f.state),owner=new CaptureOwner(f.config);f.cleanup.push(async()=>{await owner.close();j.close();});
 owner.config.integration='live-owner';j.transaction(()=>j.append({id:'legacy-unassigned',type:'mounted',payload:{fixture:true},provenance:{owner_namespace:null}}));
 const result=await new CaptureSync(j,owner).step();assert.equal(result.status,'binding_caught_up');assert.equal(j.pending(),1);assert.equal((await owner.call('head',{})).head.sequence,0);
});

// Ingestion credentials identify the current sender. They must not rewrite the
// source event's frozen production build when an older outbox is drained.
test('real owner retains event build across delayed capture under a newer binding',{skip:!existsSync(ownerScript)},async t=>{
 const f=await setup(t),rt=new Runtime(f.state),owner=new CaptureOwner(f.config);f.cleanup.push(async()=>{await owner.close();rt.close();});
 rt.j.transaction(()=>rt.event('before-upgrade',{},{mount:{avatar_id:'fixture-avatar-red',namespace_id:'fixture-namespace-red'}}));
 const original=rt.j.events()[0];const access=join(f.root,'access.json'),binding=JSON.parse(readFileSync(access,'utf8'));
 binding.harness_revision='newer-ingestion-build';binding.epoch='test-upgraded';writeFileSync(access,JSON.stringify(binding));
 assert.equal((await new CaptureSync(rt.j,owner).step()).status,'committed');
 const stored=await owner.call('read',{operation_id:original.id});const event=JSON.parse(stored.event_json);
 assert.equal(event.provenance.harness_build.digest,original.provenance.harness_build.digest);
 assert.deepEqual(event.provenance.harness_source_manifest,original.provenance.harness_source_manifest);
 assert.equal(stored.receipt.authenticated_origin.harness_revision,'newer-ingestion-build');
});


test('legacy credential-bearing outbox holds before any owner transport',{skip:!existsSync(ownerScript)},async t=>{
 const f=await setup(t),j=new Journal(f.state),owner=new CaptureOwner(f.config);f.cleanup.push(async()=>{await owner.close();j.close();});
 const secret='ghp_'+'CAPTURECANARY'.repeat(4);j.transaction(()=>j.append({id:'legacy-credential',type:'legacy',payload:{text:secret},provenance:{owner_namespace:'fixture-namespace-red'}}));
 const original=owner.call.bind(owner);let calls=0;owner.call=async(...args)=>{calls++;return original(...args);};
 const result=await new CaptureSync(j,owner).step();assert.equal(result.status,'held');assert.equal(result.error,'credential_content_excluded');assert.equal(calls,0);assert(!JSON.stringify(result).includes(secret));
 assert.equal((await original('head',{})).head.sequence,0);assert.equal(j.pending(),1);assert.equal(j.events()[0].payload.text,secret);
});
