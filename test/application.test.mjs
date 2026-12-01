import test from'node:test';import assert from'node:assert/strict';import{Runtime}from'../src/runtime.mjs';import{Application}from'../src/application.mjs';import{mkdtempSync,rmSync}from'node:fs';import{tmpdir}from'node:os';import{join}from'node:path';
test('owner application records host-stamped intent/receipt without cloning canonical content',async t=>{const root=mkdtempSync(join(tmpdir(),'hapa-harness-app-'));const rt=new Runtime(root);t.after(()=>{rt.close();rmSync(root,{recursive:true,force:true});});let count=0;const app=new Application(rt,{read:async()=>{count++;return {character:{revision:6,digest:'source-digest',layers:{memory:'PRIVATE_SOURCE_TEXT'}},ok:true};}});await assert.rejects(app.execute('owner-memory',{avatar_id:'Red'}),{code:'owner_subject_not_configured'});await app.execute('owner-memory',{avatar_id:'red-reaper'});assert.equal(count,1);const events=rt.j.events();assert.deepEqual(events.map(e=>e.type),['owner_read_intent','owner_read_receipt']);assert.equal(events[0].provenance.acting_avatar,null);assert(!JSON.stringify(events).includes('PRIVATE_SOURCE_TEXT'));});

test('explicit optimizer units own shared context while Stop remains available and failure releases admission',async t=>{
 const root=mkdtempSync(join(tmpdir(),'hapa-app-optimizer-')),rt=new Runtime(root);t.after(()=>{rt.close();rmSync(root,{recursive:true,force:true});});
 let release,stops=0;const app=new Application(rt,{read:async()=>{throw Error('competing owner read must not run');}});
 app.optimizer={step:async()=>new Promise(resolve=>{release=resolve;}),stop:()=>({stops:++stops}),refresh:async target=>{assert.equal(target,'optimizer-selection');throw Object.assign(Error('owner unavailable'),{code:'owner_unavailable'});}};
 const pending=app.execute('optimizer-step',{job_id:'same-job'});assert(app.ownerBusy);assert(app.optimizerOwnerBusy);
 await assert.rejects(app.execute('owner-memory',{avatar_id:'red-reaper'}),{code:'owner_busy'});
 await assert.rejects(app.execute('optimizer-step',{job_id:'same-job'}),{code:'owner_busy'});
 assert.equal((await app.execute('optimizer-stop',{job_id:'same-job'})).stops,1);
 release({state:'stopped'});assert.equal((await pending).state,'stopped');assert.equal(app.ownerBusy,false);assert.equal(app.optimizerOwnerBusy,false);
 await assert.rejects(app.execute('optimizer-start',{target:'optimizer-selection'}),{code:'owner_unavailable'});assert.equal(app.ownerBusy,false);assert.equal(app.optimizerOwnerBusy,false);
});
