import test from 'node:test';import assert from 'node:assert/strict';import {mkdtempSync,rmSync,readFileSync,readdirSync} from 'node:fs';import {join} from 'node:path';import {tmpdir} from 'node:os';
import {secretKinds,assertSecretFree} from '../src/secret-boundary.mjs';import {Runtime} from '../src/runtime.mjs';
const canary='sk-proj-'+'CANARYSECRET'.repeat(4);
test('credential canaries are excluded before fixture admission and never enter durable journal',t=>{
 const root=mkdtempSync(join(tmpdir(),'hapa-secret-boundary-')),rt=new Runtime(root);t.after(()=>{rt.close();rmSync(root,{recursive:true,force:true});});const mount=rt.dispatch('mount',{avatar_id:'fixture-avatar-red'});
 const before=rt.j.events().length;assert.throws(()=>rt.dispatch('turn',{request_id:'secret-turn',mount_id:mount.id,text:'Use '+canary}),{code:'credential_content_excluded'});assert.equal(rt.j.events().length,before);assert.equal(rt.j.all('task').length,0);
 const inspect=p=>{for(const entry of readdirSync(p,{withFileTypes:true})){const f=join(p,entry.name);if(entry.isDirectory())inspect(f);else assert(!readFileSync(f).includes(Buffer.from(canary)));}};inspect(root);
 assert.throws(()=>assertSecretFree('apiKey=local-no-secret password=SecondRealCanaryCredential123'),{code:'credential_content_excluded'});assert.deepEqual(secretKinds({api_key:canary}),['labelled-credential','provider-key']);assert.throws(()=>assertSecretFree('-----BEGIN PRIVATE KEY-----'),{code:'credential_content_excluded'});assert.doesNotThrow(()=>assertSecretFree({apiKey:'local-no-secret',ordinary:'A private fictional promise is source data, not a credential.'}));
});

import {guardedNativeResponse} from '../src/secret-boundary.mjs';
const responseStream=(result,events=[])=>({async *[Symbol.asyncIterator](){yield* events;},result:async()=>result});
test('excluded provider metadata never survives sanitized messages; genuine numeric usage survives without invented zero cost',async()=>{
 const result={role:'assistant',api:canary,provider:canary,model:canary,content:[{type:'text',text:'safe body'}],stopReason:'stop',usage:{input:123,output:5,cacheRead:0,cacheWrite:0,totalTokens:128,cost:{input:0.4,output:0.1,total:0.5},raw:canary}};
 const notices=[],guard=await guardedNativeResponse(responseStream(result),r=>notices.push(r));const message=await guard.result();const events=[];for await(const e of guard)events.push(e);
 assert(!JSON.stringify({message,events,notices}).includes(canary));assert.equal(message.stopReason,'error');assert.equal(message.errorMessage,'credential_output_excluded');assert.equal(message.provider,'capture-excluded');assert.equal(message.usage.input,123);assert.equal(message.usage.cost.total,0.5);assert.equal(notices.length,1);assert.equal(notices[0].content_retained,false);
 const unknown=await guardedNativeResponse(responseStream({...result,usage:{input:-1,output:Infinity}}),()=>{});assert.deepEqual((await unknown.result()).usage,{});
});
test('final response bound applies even without growing stream events; secret fragments never forward',async()=>{
 const huge={role:'assistant',api:'openai-completions',provider:'fixture',model:'fixture',content:[{type:'text',text:'x'.repeat(65537)}],stopReason:'stop',usage:{}};
 const notices=[],a=await guardedNativeResponse(responseStream(huge),r=>notices.push(r));assert.equal((await a.result()).errorMessage,'native_response_bound');assert.equal(notices[0].reason,'native_response_bound');assert(JSON.stringify(await a.result()).length<1000);
 let cancelled=0;const b=await guardedNativeResponse(responseStream({...huge,content:[{type:'text',text:canary}]},[{type:'text_delta',delta:canary.slice(0,12)},{type:'text_delta',delta:canary.slice(12)}]),()=>{},()=>cancelled++);const emitted=[];for await(const e of b)emitted.push(e);assert.equal(emitted.length,1);assert(!JSON.stringify(emitted).includes(canary));assert.equal((await b.result()).errorMessage,'credential_output_excluded');assert(cancelled<=1);
});
