import test from 'node:test';import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,writeFileSync,chmodSync,symlinkSync,rmSync,existsSync} from 'node:fs';import {join} from 'node:path';import {tmpdir} from 'node:os';
import {createConfiguredOptimizerHost} from '../src/optimizer-config.mjs';import {hash} from '../src/contract.mjs';import {startServer} from '../src/server.mjs';
function setup(t){
 const root=mkdtempSync(join(tmpdir(),'hapa-optimizer-binding-'));t.after(()=>rmSync(root,{recursive:true,force:true}));
 const proof={passed:true,profile_id:'synthetic-reviewer',profile_digest:hash('synthetic profile'),reviewer_source_digest:hash(readFileSync(new URL('../src/optimizer-reviewer.mjs',import.meta.url))),native_host:{reviewer_tier:'stronger'},canonical_capture:{pending:0}};
 const proofPath=join(root,'proof.json'),path=join(root,'binding.json');
 writeFileSync(proofPath,JSON.stringify(proof),{mode:0o600});
 const config={schema:'hapa.optimizer-native-binding/v1',mount_id:'frozen-mount',reviewer_profile_id:proof.profile_id,reviewer_tier:'stronger',evaluation_profile_id:'synthetic-evaluator',corpus_path:join(root,'existing-corpus.json'),corpus_digest:hash('existing corpus'),qualification_path:proofPath,qualification_digest:hash(readFileSync(proofPath)),evidence_ids:['committed-event']};
 const save=()=>writeFileSync(path,JSON.stringify(config),{mode:0o600});save();let calls=0;
 const options={path,runtime:{mount:id=>{assert.equal(id,'frozen-mount');return {id,fixture:false};}},owner:{fixture:true},compiler:{fixture:true},profiles:{'synthetic-reviewer':{id:'synthetic-reviewer'},'synthetic-evaluator':{id:'synthetic-evaluator'}},foreground:()=>false,hostFactory:async bound=>{calls++;return bound;}};
 return {root,path,proofPath,proof,config,save,options,get calls(){return calls;}};
}
test('private optimizer binding reuses pinned sources and configured profiles without dispatch or scheduling',async t=>{
 const s=setup(t),host=await createConfiguredOptimizerHost(s.options);assert.equal(s.calls,1);
 assert.equal(host.corpusPath,s.config.corpus_path);assert.equal(host.reviewerTier,'stronger');assert.equal(host.mount.id,'frozen-mount');assert.deepEqual(host.evidenceIds,['committed-event']);
 assert.equal(host.qualification.evidence_digest,s.config.qualification_digest);assert(!('schedule' in host));assert(!existsSync(s.config.corpus_path));
});
test('optimizer configuration rejects mutable qualification, public bindings and unexpected capability fields',async t=>{
 const s=setup(t);writeFileSync(s.proofPath,JSON.stringify({...s.proof,passed:false}));await assert.rejects(createConfiguredOptimizerHost(s.options),{code:'optimizer_binding_digest_mismatch'});
 s.config.qualification_digest=hash(readFileSync(s.proofPath));s.save();await assert.rejects(createConfiguredOptimizerHost(s.options),{code:'optimizer_binding_qualification_invalid'});
 writeFileSync(s.proofPath,JSON.stringify(s.proof));s.config.qualification_digest=hash(readFileSync(s.proofPath));s.save();chmodSync(s.path,0o644);await assert.rejects(createConfiguredOptimizerHost(s.options),{code:'optimizer_binding_file_invalid'});chmodSync(s.path,0o600);
 s.config.enabled=true;s.save();await assert.rejects(createConfiguredOptimizerHost(s.options));delete s.config.enabled;s.save();
 const link=join(s.root,'linked.json');symlinkSync(s.path,link);await assert.rejects(createConfiguredOptimizerHost({...s.options,path:link}));assert.equal(s.calls,0);
});
test('qualification must match reviewer implementation and tier, with existing runtime dependencies',async t=>{
 const s=setup(t);await assert.rejects(createConfiguredOptimizerHost({...s.options,compiler:null}),{code:'optimizer_binding_dependencies_required'});
 for(const changed of [{reviewer_source_digest:hash('old code')},{native_host:{reviewer_tier:'ordinary'}},{canonical_capture:{pending:1}},{profile_id:'different-model'}]){
  writeFileSync(s.proofPath,JSON.stringify({...s.proof,...changed}));s.config.qualification_digest=hash(readFileSync(s.proofPath));s.save();await assert.rejects(createConfiguredOptimizerHost(s.options),{code:'optimizer_binding_qualification_invalid'});
 }
 assert.equal(s.calls,0);
});
test('failed supervisor binding releases its owned lock and rejects competing host sources',async t=>{
 const s=setup(t);await assert.rejects(startServer({root:s.root,optimizerConfig:s.path}),{code:'optimizer_binding_dependencies_required'});assert(!existsSync(join(s.root,'supervisor.lock')));
 await assert.rejects(startServer({root:s.root,optimizerConfig:s.path,optimizerHostFactory:async()=>{throw Error('must not call');}}),{code:'optimizer_host_factory_conflict'});assert(!existsSync(join(s.root,'supervisor.lock')));
});
