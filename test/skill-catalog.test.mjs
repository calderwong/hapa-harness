import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,writeFileSync,rmSync,realpathSync,renameSync,symlinkSync,chmodSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {SkillMount} from '../src/skill-mount.mjs';
import {ModelContext} from '../src/model-context.mjs';
import {hash} from '../src/contract.mjs';

const owner={namespace:{owner_avatar_id:'reader',namespace_id:'avatar:reader'},
 access_policy:{digest:'policy',view:{mode:'author'}},source_watermark:{sequence:1},mandatory_records:[],records:[]};
const mount={avatar_id:'reader',namespace_id:'avatar:reader',actor_instance:'test',policy_revision:'policy',fixture:false};
const args={mount,owner,request:'Explain the paper fold.',profileId:'raon-nano'};
const save=(path,value)=>writeFileSync(path,JSON.stringify(value),{mode:0o600});
const procedure=name=>'Fold the '+name+' corner. A reference to shell does not grant a tool.';

// Disposable, <64 KiB of text. The compiler performs its real admission,
// assembly, authority and digest checks. Replace only the tokenizer transport.
function setup(t){
 const root=realpathSync(mkdtempSync(join(tmpdir(),'hapa-catalog-')));
 t.after(()=>rmSync(root,{force:true,recursive:true}));
 const hostPath=join(root,'private.json'),contextPath=join(root,'context.json');
 const host={contract:'hapa.skill-mount/v2',avatar_id:'reader',catalogs:[]};
 const entries=[];
 for(const name of ['blue','gold']){
  const catalog={contract:'hapa.skill-catalog/v1',owner:name,
   skills:[
    {id:'fold',entrypoint:'guide',document_ids:['guide','note'],purpose:'Paper fold'},
    {id:'tip',entrypoint:'note',document_ids:['note'],purpose:'Paper tip'},
    {id:'hidden',entrypoint:'hidden',document_ids:['hidden'],purpose:'Owner only'}],
   documents:[
    {id:'guide',path:'paper/SKILL.md',sha256:hash(procedure(name)),max_bytes:1024},
    {id:'note',path:'note.md',sha256:hash('A shared tip.'),max_bytes:128},
    // Deliberately absent. An ungranted skill must never require a local read.
    {id:'hidden',path:'hidden.md',sha256:hash('untouched'),max_bytes:128}]};
  const roots=['one','two'].map(place=>join(root,place,name));
  for(const dir of roots){
   mkdirSync(join(dir,'paper'),{recursive:true,mode:0o700});
   save(join(dir,'catalog.json'),catalog);
   writeFileSync(join(dir,'paper','SKILL.md'),procedure(name));
   writeFileSync(join(dir,'note.md'),'A shared tip.');
  }
  const binding={owner:name,root:roots[0],manifest:'catalog.json',sha256:hash(JSON.stringify(catalog)),skill_ids:['fold','tip']};
  host.catalogs.push(binding);
  entries.push({catalog,binding,roots});
 }
 const update=()=>save(hostPath,host);
 update();
 save(contextPath,{skillsConfig:hostPath,python:join(root,'unused'),profiles:{'raon-nano':{artifactDirectory:join(root,'unused')}}});
 const compiler=new ModelContext(contextPath),calls=[];
 t.after(()=>compiler.close());
 compiler.invoke=async raw=>{
  const {envelope,instructions}=JSON.parse(raw);
  calls.push({envelope,instructions});
  return {selected_ids:[],messages_digest:hash({envelope,instructions})};
 };
 return {root,hostPath,host,entries,compiler,update,calls,compile:skillIds=>compiler.compile({...args,skillIds})};
}

test('two owner catalogs relocate unchanged, names remain distinct and only selected text reaches context',async t=>{
 const f=setup(t),ids=['gold:fold','blue:fold','gold:tip'];
 const inventory=f.compiler.skills.inventory();
 assert.deepEqual(inventory.map(s=>s.id),['blue:fold','blue:tip','gold:fold','gold:tip']);
 assert.ok(inventory.every(s=>s.id===s.owner+':'+s.source_id));
 const first=await f.compile(ids),packet=f.calls[0];
 assert.deepEqual(packet.envelope.skills.map(s=>s.id),ids);
 assert.deepEqual(packet.envelope.tools,[]);
 assert.ok(packet.envelope.skills.every(s=>s.execution_grants.length===0));
 assert.equal(packet.instructions.length,4); // shared tip once per owner
 for(const {catalog,binding} of f.entries){
  const meta=packet.envelope.skills.find(s=>s.id===catalog.owner+':fold');
  assert.equal(meta.catalog_revision,'sha256:'+binding.sha256);
  assert.equal(meta.entrypoint,catalog.owner+':guide');
  const doc=packet.instructions.find(d=>d.id===meta.entrypoint);
  assert.deepEqual([doc.owner,doc.source_id,doc.body,doc.revision],
   [catalog.owner,'guide',procedure(catalog.owner),'sha256:'+hash(procedure(catalog.owner))]);
 }
 assert.doesNotMatch(JSON.stringify({inventory,packet}),/SKILL\.md|catalog\.json|hidden|skill_ids|Owner only/);
 assert.ok(!JSON.stringify({inventory,packet}).includes(f.root));
 for(const {binding,roots} of f.entries)binding.root=roots[1];
 f.host.catalogs.reverse();f.update();
 const moved=await f.compile(ids);
 assert.deepEqual(f.calls[1],packet);
 assert.equal(moved.skill_mount_digest,first.skill_mount_digest);
 assert.equal(moved.cache_fingerprint,first.cache_fingerprint);
 await f.compile(['blue:tip']);
 assert.deepEqual(f.calls[2].instructions.map(d=>d.id),['blue:note']);
 for(const id of ['fold','blue:hidden','other:fold'])await assert.rejects(f.compile([id]),{code:'skill_not_granted'});
 assert.equal(f.calls.length,3);
 assert.equal(f.compiler.child,null);
});

test('revocation before and during compilation withholds output and leaves other authority unchanged',async t=>{
 const f=setup(t),[blue]=f.entries;
 const invoke=f.compiler.invoke;
 f.compiler.invoke=async raw=>{
  const result=await invoke(raw);
  blue.binding.skill_ids=[];f.update();
  return result;
 };
 await assert.rejects(f.compile(['blue:fold']),{code:'skill_not_granted'});
 f.compiler.invoke=invoke;
 await assert.rejects(f.compile(['blue:fold']),{code:'skill_not_granted'});
 assert.equal(f.calls.length,1);
 assert.deepEqual(f.compiler.skills.inventory().map(s=>s.id),['gold:fold','gold:tip']);
 await f.compile(['gold:tip']);
 assert.deepEqual(f.calls.at(-1).envelope.tools,[]);
 f.host.avatar_id='another';f.update();
 await assert.rejects(f.compile(['gold:fold']),{code:'skill_avatar_binding_changed'});
 assert.equal(f.calls.length,2);
});

test('both pinned layers are rechecked, including symlink swaps and paths outside the approved root',async t=>{
 const f=setup(t),[{catalog,binding,roots}]=f.entries;
 const path=join(roots[0],'catalog.json'),doc=join(roots[0],'paper','SKILL.md');
 const compile=()=>f.compile(['blue:fold']);
 writeFileSync(doc,procedure('gold'));
 await assert.rejects(compile(),{code:'skill_source_changed'});
 writeFileSync(doc,procedure('blue'));
 save(path,{...catalog,owner:'gold'});
 await assert.rejects(compile(),{code:'skill_catalog_changed'});
 const pin=manifest=>{
  save(path,manifest);binding.sha256=hash(JSON.stringify(manifest));f.update();
 };
 pin({...catalog,owner:'gold'});
 await assert.rejects(compile(),{code:'skill_catalog_owner'});
 pin({...catalog,execution_grants:['shell']});
 await assert.rejects(compile(),{code:'invalid_fields'});
 for(const relative of ['../escape','paper/../note.md','/outside','C:\\outside','paper//SKILL.md']){
  pin({...catalog,documents:[{...catalog.documents[0],path:relative},...catalog.documents.slice(1)]});
  await assert.rejects(compile(),{code:'skill_relative_path_required'});
 }
 pin(catalog);
 renameSync(join(roots[0],'paper'),join(roots[0],'original'));
 symlinkSync(join(roots[1],'paper'),join(roots[0],'paper'));
 await assert.rejects(compile(),{code:'skill_source_boundary'});
 binding.root=roots[1];f.update();
 const second=join(roots[1],'paper','SKILL.md');
 renameSync(second,second+'.orig');symlinkSync(second+'.orig',second);
 await assert.rejects(compile(),{code:'skill_source_boundary'});
 chmodSync(f.hostPath,0o644);
 assert.throws(()=>new SkillMount(f.hostPath),{code:'skill_source_boundary'});
 assert.equal(f.calls.length,0);
});
