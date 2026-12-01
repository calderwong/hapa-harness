import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Vision,profile} from '../src/vision.mjs';
const p={id:'fixture',model:'local-vision',base_url:'http://127.0.0.1:1234/v1',adapter:'openai-chat',vision:true,local:true};
const input={source_revision:'a'.repeat(64),image:'data:image/jpeg;base64,YQ=='};
test('vision rejects cloud/credentials/redirect-like profile configuration',()=>{
 for(const base_url of ['https://api.openai.com/v1','http://example.com/v1','http://user:secret@127.0.0.1/v1'])assert.throws(()=>profile({...p,base_url}));
});
test('one bounded tool-free local request; replay uses saved output',async t=>{
 const root=mkdtempSync(join(tmpdir(),'hapa-vision-test-'));t.after(()=>rmSync(root,{recursive:true,force:true}));mkdirSync(join(root,'private'));
 writeFileSync(join(root,'private/vision.json'),JSON.stringify({selected:'fixture',profiles:[p]}));let calls=0;
 const v=new Vision(root,{fetchImpl:async(url,req)=>{calls++;assert.equal(url,p.base_url+'/chat/completions');const b=JSON.parse(req.body);assert.equal(b.max_tokens,512);assert.equal(b.tools,undefined);assert.equal(req.redirect,'error');return new Response(JSON.stringify({model:p.model,choices:[{message:{content:JSON.stringify({description:'A dog on grass.',tags:['dog','grass','outdoors'],visible_text:'',uncertainty:'Location unknown.'})}}]}));}});
 const a=await v.analyze(input),b=await v.analyze(input);assert.equal(calls,1);assert.equal(a.id,b.id);assert.equal(a.paid_api_calls,0);assert.equal(b.reused,true);assert.equal(a.structure_ok,true);
});
