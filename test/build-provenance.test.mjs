import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {sourceManifest,SOURCE_BUILD,BUILD_REFERENCE} from '../src/build-provenance.mjs';
import {hash} from '../src/contract.mjs';
import {Runtime} from '../src/runtime.mjs';

test('source manifests freeze exact bytes and isolate later source edits',t=>{
 const root=mkdtempSync(join(tmpdir(),'hapa-build-'));t.after(()=>rmSync(root,{recursive:true,force:true}));
 writeFileSync(join(root,'source.mjs'),'export const value=1;');
 const a=sourceManifest(root,['source.mjs']);assert.equal(a.files[0].sha256,hash('export const value=1;'));
 writeFileSync(join(root,'source.mjs'),'export const value=2;');
 const b=sourceManifest(root,['source.mjs']);assert.notEqual(a.digest,b.digest);assert.equal(a.files[0].sha256,hash('export const value=1;'));
 assert.throws(()=>{a.files[0].sha256='changed';},TypeError);
 assert.throws(()=>sourceManifest(root,['../elsewhere']),{code:'build_path_invalid'});
 assert.throws(()=>sourceManifest(root,Array(129).fill('source.mjs')),{code:'build_inventory_bound'});
});

test('each namespace gets one durable build declaration; restart keeps original event links',t=>{
 const root=mkdtempSync(join(tmpdir(),'hapa-build-events-'));t.after(()=>rmSync(root,{recursive:true,force:true}));let rt=new Runtime(root);
 const red={avatar_id:'red',namespace_id:'red-ns'},blue={avatar_id:'blue',namespace_id:'blue-ns'};
 rt.j.transaction(()=>{rt.event('first',{}, {mount:red});rt.event('second',{}, {mount:red});rt.event('shared',{}, {mount:blue});});
 const before=rt.j.events();assert.equal(before[0].provenance.harness_source_manifest.digest,SOURCE_BUILD.digest);
 assert.equal(before[1].provenance.harness_source_manifest,undefined);
 assert.equal(before[1].provenance.harness_build.declaration_event_id,before[0].id);
 assert.equal(before[2].provenance.harness_source_manifest.digest,SOURCE_BUILD.digest);
 assert.equal(before[2].provenance.harness_build.declaration_event_id,before[2].id);rt.close();
 rt=new Runtime(root);try{
  rt.j.transaction(()=>rt.event('after restart',{}, {mount:red}));const after=rt.j.events();
  assert.deepEqual(after.slice(0,3),before);assert.equal(after[3].provenance.harness_build.declaration_event_id,before[0].id);
  assert.equal(rt.dispatch('capabilities').source_build.digest,BUILD_REFERENCE.digest);
 }finally{rt.close();}
});
