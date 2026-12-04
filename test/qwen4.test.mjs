import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {Conversation} from '../src/conversation.mjs';
import {routeTurn} from '../src/routing.mjs';
const id='qwen4-35b-a3b-4bit';
const profiles={[id]:{id,modelId:id,baseUrl:'http://127.0.0.1:18044/v1',contextWindow:12288,maxTokens:512}};
test('Qwen4 is selectable manually and refuses absent, automatic and file worker routes',t=>{
 const root=mkdtempSync(join(tmpdir(),'qwen4-test-')),path=join(root,'config.json');
 t.after(()=>rmSync(root,{recursive:true,force:true}));
 assert.equal(routeTurn({input:{profile_id:id},config:{profiles}}).profile_id,id);
 assert.throws(()=>routeTurn({input:{profile_id:id},config:{profiles:{}}}),{code:'route_profile_unavailable'});
 for(const opt of [{routing:{default_profile:id}},{worker:{profile_id:id}}]){
  writeFileSync(path,JSON.stringify({profiles,...opt}),{mode:0o600});
  assert.throws(()=>new Conversation(null,null,null,path),{code:'manual_conversation_only'});
 }
});
