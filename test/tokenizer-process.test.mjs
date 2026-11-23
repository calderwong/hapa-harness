import test from 'node:test';import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,readFileSync,existsSync,rmSync,statSync,utimesSync,mkdirSync} from 'node:fs';import {tmpdir} from 'node:os';import {join} from 'node:path';
import {ModelContext} from '../src/model-context.mjs';import {hash} from '../src/contract.mjs';
const config=process.env.HAPA_CONTEXT_TEST_CONFIG??new URL('../.runtime/private/context-service.json',import.meta.url),available=existsSync(config);
function fixture(t){const root=mkdtempSync(join(tmpdir(),'hapa-tokenizer-process-'));const compiler=new ModelContext(config);t.after(async()=>{await compiler.close();rmSync(root,{recursive:true,force:true});});
 const make=(name,suffix='')=>{const path=join(root,name);mkdirSync(path);const bodies={'tokenizer.json':JSON.stringify({version:'1.0',truncation:null,padding:null,added_tokens:[{id:0,content:'[UNK]',single_word:false,lstrip:false,rstrip:false,normalized:false,special:true}],normalizer:null,pre_tokenizer:{type:'Whitespace'},post_processor:null,decoder:null,model:{type:'WordLevel',vocab:{'[UNK]':0,hello:1,system:2,user:3,assistant:4},unk_token:'[UNK]'}}),'tokenizer_config.json':JSON.stringify({unk_token:'[UNK]'}),'chat_template.jinja':"{% for message in messages %}{{ message['role'] }} {{ message['content'] }} {% endfor %}{% if add_generation_prompt %} assistant {% endif %}"+suffix};
  for(const [name,body]of Object.entries(bodies))writeFileSync(join(path,name),body,{mode:0o600});
  const base=JSON.parse(readFileSync(new URL('../profiles/local.json',import.meta.url))).profiles[0];
  const profile={...base,id:'fixture-'+name,artifacts:Object.entries(bodies).map(([file,body])=>({file,bytes:Buffer.byteLength(body),sha256:hash(body)}))};
  const request={operation:'measure-wire',profile,artifact_directory:path,messages:[{role:'system',content:'hello'},{role:'user',content:'hello'}],tools:[],max_tokens:128};
  return {path,bodies,request,invoke:()=>compiler.invoke(JSON.stringify(request))};};return {compiler,make};}
test('one resident tokenizer is reused, switching evicts it, and every cache hit rehashes source bytes',{skip:!available},async t=>{
 const {compiler,make}=fixture(t),a=make('a'),b=make('b',' assistant assistant');
 const first=await a.invoke(),pid=first.tokenizer_process.pid,warm=await a.invoke();assert.equal(first.tokenizer_process.cache_hit,false);assert.equal(warm.tokenizer_process.cache_hit,true);assert.equal(warm.tokenizer_process.pid,pid);assert.equal(warm.input_tokens,first.input_tokens);
 const other=await b.invoke();assert.equal(other.tokenizer_process.pid,pid);assert.equal(other.tokenizer_process.cache_hit,false);assert.equal(other.input_tokens,first.input_tokens+2);
 const restored=await a.invoke();assert.equal(restored.tokenizer_process.cache_hit,false);assert.equal(restored.input_tokens,first.input_tokens);assert.equal(restored.tokenizer_process.cache_slots,1);
 const path=join(a.path,'chat_template.jinja'),prior=statSync(path);writeFileSync(path,a.bodies['chat_template.jinja'].replace('assistant','assistanX'));utimesSync(path,prior.atime,prior.mtime);assert.equal(statSync(path).size,prior.size);
 await assert.rejects(a.invoke(),{code:'tokenizer_artifact_changed'});await compiler.workerExit;assert.equal(compiler.child,null);await assert.rejects(b.invoke(),{code:'tokenizer_artifact_changed'});assert.throws(()=>process.kill(pid,0),{code:'ESRCH'});
});
test('an exited worker latches without replacement, and close owns a pending compiler process',{skip:!available},async t=>{
 const first=fixture(t),a=first.make('a'),result=await a.invoke(),pid=result.tokenizer_process.pid;process.kill(pid,'SIGKILL');await first.compiler.workerExit;
 const calls=first.compiler.counter;await assert.rejects(a.invoke(),{code:'context_worker_exited'});assert.equal(first.compiler.counter,calls);assert.equal(first.compiler.child,null);assert.equal(first.compiler.status().state,'held');assert.equal(first.compiler.status().automatic_retry,false);
 const second=fixture(t),b=second.make('b');const pending=b.invoke(),child=second.compiler.child;assert(child?.pid);const refusal=assert.rejects(pending,{code:'context_closed'});await second.compiler.close();await refusal;assert.equal(second.compiler.child,null);assert.throws(()=>process.kill(child.pid,0),{code:'ESRCH'});
});
