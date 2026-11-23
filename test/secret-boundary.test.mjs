import test from 'node:test';import assert from 'node:assert/strict';import {mkdtempSync,rmSync,readFileSync,readdirSync} from 'node:fs';import {join} from 'node:path';import {tmpdir} from 'node:os';
import {secretKinds,assertSecretFree} from '../src/secret-boundary.mjs';import {Runtime} from '../src/runtime.mjs';
const canary='sk-proj-'+'CANARYSECRET'.repeat(4);
test('credential canaries are excluded before fixture admission and never enter durable journal',t=>{
 const root=mkdtempSync(join(tmpdir(),'hapa-secret-boundary-')),rt=new Runtime(root);t.after(()=>{rt.close();rmSync(root,{recursive:true,force:true});});const mount=rt.dispatch('mount',{avatar_id:'fixture-avatar-red'});
 const before=rt.j.events().length;assert.throws(()=>rt.dispatch('turn',{request_id:'secret-turn',mount_id:mount.id,text:'Use '+canary}),{code:'credential_content_excluded'});assert.equal(rt.j.events().length,before);assert.equal(rt.j.all('task').length,0);
 const inspect=p=>{for(const entry of readdirSync(p,{withFileTypes:true})){const f=join(p,entry.name);if(entry.isDirectory())inspect(f);else assert(!readFileSync(f).includes(Buffer.from(canary)));}};inspect(root);
 assert.throws(()=>assertSecretFree('apiKey=local-no-secret password=SecondRealCanaryCredential123'),{code:'credential_content_excluded'});assert.deepEqual(secretKinds({api_key:canary}),['labelled-credential','provider-key']);assert.throws(()=>assertSecretFree('-----BEGIN PRIVATE KEY-----'),{code:'credential_content_excluded'});assert.doesNotThrow(()=>assertSecretFree({apiKey:'local-no-secret',ordinary:'A private fictional promise is source data, not a credential.'}));
});
