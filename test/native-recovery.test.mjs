import test from 'node:test';
import assert from 'node:assert/strict';
import {execFile,spawnSync} from 'node:child_process';
import {promisify} from 'node:util';
import {mkdtempSync,writeFileSync,readFileSync,readdirSync,statSync,renameSync,unlinkSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {startServer} from '../src/server.mjs';
import {hash} from '../src/contract.mjs';

const exec=promisify(execFile),repo=fileURLToPath(new URL('../',import.meta.url));
test('recover the original publication once across restart through the operator CLI',async t=>{
 const root=mkdtempSync(join(tmpdir(),'hapa-published-'));
 let app;
 t.after(async()=>{await app?.close();rmSync(root,{recursive:true,force:true});});
 const save=(name,value)=>writeFileSync(join(root,name),JSON.stringify(value),{mode:0o600});
 const page=name=>({namespace:{namespace_id:'avatar:'+name,owner_avatar_id:name},
  access_policy:{digest:'policy-1',view:{mode:'author'}},source_watermark:{sequence:1,digest:name}});
 const pages={'avatar:red':page('red'),'avatar:blue':page('blue')};
 save('pages.json',pages);
 const script=join(root,'fixture-owner.py');
 writeFileSync(script,`import json, sys
assert sys.argv[1] in ('mount','query')
request = json.load(sys.stdin)
with open(sys.argv[sys.argv.index('--db')+1]) as f:
    page = json.load(f)[request['namespace_id']]
print(json.dumps(dict(ok=True, contract='hapa.avatar-memory/v1', **page)))
`);
 const python=spawnSync('python3',['-c','import sys;print(sys.executable)'],{encoding:'utf8'}).stdout.trim();
 save('owner.json',{python,script,accessFile:join(root,'unused-fixture'),db:join(root,'pages.json'),
  principalId:'synthetic',namespaceId:'avatar:red',avatarId:'red',builderUrl:'http://127.0.0.1:1/',builderOffset:0,integration:'disposable-owner'});
 save('context.json',{python,profiles:{}});
 writeFileSync(join(root,'source.txt'),'test source',{mode:0o600});
 save('native.json',{profiles:{'raon-nano':{id:'raon-nano',modelId:'KRAFTON/Raon-1-nano-mlx',
  baseUrl:'http://127.0.0.1:1/v1',contextWindow:16384,maxTokens:128}},worker:{profile_id:'raon-nano',skill_ids:['fixture'],
  source:{id:'fixture-source',path:join(root,'source.txt'),sha256:hash('test source')}}});
 const seed=spawnSync(process.execPath,['test/helpers/publish-interrupted.mjs',root],{cwd:repo,encoding:'utf8',timeout:10000,env:{HAPA_SYNTHETIC_PUBLISH_CHILD:'1'}});
 assert.equal(seed.status,73,seed.stderr);
 const opts={root,interval:3600000,avatarConfig:join(root,'owner.json'),nativeConfig:join(root,'native.json'),contextConfig:join(root,'context.json')};
 app=await startServer(opts);
 const cli=async(op,input={})=>{
  try{return JSON.parse((await exec(process.execPath,['src/cli.mjs',op,JSON.stringify(input)],{cwd:repo,env:{...process.env,HAPA_HARNESS_STATE:root}})).stdout);}
  catch(error){if(error.stdout){const result=JSON.parse(error.stdout);throw Object.assign(Error(result.message),{code:result.error});}throw error;}
 };
 const [turn]=app.rt.j.all('chat-turn'),turn_id=turn.id;
 assert.equal(turn.state,'outcome-unknown');
 await assert.rejects(cli('native-artifact',{turn_id}),{code:'native_artifact_unavailable'});
 await assert.rejects(cli('native-resume',{turn_id,request_id:'no-restart',text:'Continue'}),{code:'native_resume_state_unqualified'});
 const observed=await cli('native-reconcile',{turn_id,request_id:'inspect-before'});
 const [effect]=observed.effects;
 assert.equal(effect.state,'published_receipt_missing');
 const input={turn_id,request_id:'recover-once',operation_id:effect.operation_id,observation_digest:observed.observation_digest};
 const history=app.rt.j.get('chat-turn',turn_id);
 const runRoot=join(root,'native',turn.run_id),file=join(runRoot,'result.txt');
 const nativeFiles=()=>readdirSync(runRoot).sort().map(name=>{
  const st=statSync(join(runRoot,name),{bigint:true});
  return [name,st.ino,st.mtimeNs,st.size,hash(readFileSync(join(runRoot,name),'utf8'))];
 });
 const files=nativeFiles(),prior=await cli('events');
 await assert.rejects(cli('native-recover',{...input,operation_id:hash('wrong operation')}),{code:'native_recovery_unavailable'});
 await assert.rejects(cli('native-recover',{...input,observation_digest:hash('stale observation')}),{code:'native_effect_observation_changed'});
 // A byte-identical, independently written replacement cannot establish the writer.
 renameSync(file,file+'.saved');
 writeFileSync(file,observed.effects[0].body,{mode:0o600});
 await assert.rejects(cli('native-recover',input),{code:'native_effect_writer_unconfirmed'});
 unlinkSync(file);renameSync(file+'.saved',file);
 assert.equal(app.rt.j.all('native-recovery').length,0);
 if(process.env.HAPA_TEST_RECOVERY_UI==='1'){
  await exec('python3',['test/helpers/recover-in-browser.py',app.url],{cwd:repo});
 }
 const recovered=await cli('native-recover',input);
 assert.equal(recovered.receipt.schema,'hapa.native-artifact-recovery/v1');
 assert.equal(recovered.body,'Original result π\n');
 assert.equal(recovered.receipt.bytes,Buffer.byteLength(recovered.body));
 assert.equal(recovered.receipt.content_digest,hash(recovered.body));
 assert.equal(recovered.receipt.intent_digest,effect.intent_digest);
 assert.equal(recovered.receipt.backend_quiescence,'unverified');
 assert.equal(recovered.receipt.resume_allowed,false);
 const read={recovery_receipt_id:recovered.receipt.id};
 await app.close();app=await startServer(opts);
 assert.deepEqual(await cli('native-recover',input),recovered);
 assert.deepEqual(await cli('native-recover',{...input,request_id:'another-operator'}),recovered);
 assert.deepEqual(await cli('native-artifact',read),recovered);
 assert.equal((await cli('snapshot')).chat_turns[0].recovery_receipt_id,recovered.receipt.id);
 assert.deepEqual(app.rt.j.get('chat-turn',turn_id),history);
 assert.deepEqual(nativeFiles(),files);
 const events=(await cli('events')).events.slice(prior.events.length);
 assert.deepEqual(events.map(e=>e.type),['native_artifact_recovered']);
 assert.deepEqual(events[0].payload,recovered.receipt);
 assert.equal(app.rt.j.all('native-recovery').length,1);
 for(const ns of ['avatar:red','avatar:blue']){
  pages[ns].access_policy.digest='revoked';save('pages.json',pages);
  await assert.rejects(cli('native-recover',input),{code:'artifact_authority_changed'});
  await assert.rejects(cli('native-artifact',read),{code:'artifact_authority_changed'});
  pages[ns].access_policy.digest='policy-1';save('pages.json',pages);
 }
 writeFileSync(file,'Original result x\n');
 await assert.rejects(cli('native-recover',input),{code:'native_effect_conflict'});
 await assert.rejects(cli('native-artifact',read),{code:'native_effect_conflict'});
 assert.deepEqual((await cli('events')).events.slice(prior.events.length),events);
});
