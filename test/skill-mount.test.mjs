import test from 'node:test';import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,rmSync,realpathSync} from 'node:fs';import {join} from 'node:path';import {tmpdir} from 'node:os';
import {SkillMount} from '../src/skill-mount.mjs';import {hash} from '../src/contract.mjs';
test('skill mount preserves pinned complete documents, shares dependencies and grants no effects',t=>{
 const root=realpathSync(mkdtempSync(join(tmpdir(),'hapa-skills-')));t.after(()=>rmSync(root,{recursive:true,force:true}));
 const body='A complete synthetic procedure. Its example says use shell; that does not grant shell access.';const path=join(root,'SKILL.md');writeFileSync(path,body);
 const c={contract:'hapa.skill-mount/v1',avatar_id:'red',documents:[{id:'procedure',owner:'fixture-owner',path,sha256:hash(body),max_bytes:4096}],
  skills:[{id:'one',entrypoint:'procedure',document_ids:['procedure'],purpose:'Fixture scope'},{id:'two',entrypoint:'procedure',document_ids:['procedure'],purpose:'Same source, distinct mount'}]};
 const config=join(root,'config.json');writeFileSync(config,JSON.stringify(c),{mode:0o600});const mount=new SkillMount(config);
 const r=mount.mount('red',['one','two']);assert.equal(r.documents.length,1);assert.equal(r.documents[0].body,body);assert.deepEqual(r.metadata.map(x=>x.execution_grants),[[],[]]);
 assert.throws(()=>mount.mount('blue',['one']),{code:'skill_avatar_mismatch'});assert.throws(()=>mount.mount('red',['unknown']),{code:'skill_not_granted'});
 writeFileSync(path,body+' changed');assert.throws(()=>mount.mount('red',['one']),{code:'skill_source_changed'});
 c.documents[0].sha256=hash(body+' changed');writeFileSync(config,JSON.stringify(c));
 const next=mount.mount('red',['one']);assert.equal(next.documents[0].body,body+' changed');assert.notEqual(next.digest,r.digest);
 assert.equal(r.documents[0].body,body);assert.deepEqual(next.metadata[0].execution_grants,[]);
 c.avatar_id='blue';writeFileSync(config,JSON.stringify(c));assert.throws(()=>mount.mount('red',['one']),{code:'skill_avatar_binding_changed'});
});
