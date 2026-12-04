import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';import {join} from 'node:path';
import {Runtime} from '../src/runtime.mjs';import {Application} from '../src/application.mjs';import {GameParticipant} from '../src/game-participant.mjs';import {hash} from '../src/contract.mjs';
test('bounded game chat: admitted identity, one request, no tools, durable duplicate fence and retained result',async()=>{
 const root=mkdtempSync(join(tmpdir(),'hapa-game-chat-'));const rt=new Runtime(root);let calls=0,payload;
 try{const cfg=join(root,'game.json');writeFileSync(cfg,JSON.stringify({provider:{kind:'openai-compatible',url:'http://127.0.0.1:1234/v1/chat/completions',model:'fixture',max_tokens:200},avatars:['red-reaper'],participants:['versus-competitor']}),{mode:0o600});
 const app=new Application(rt);app.game=new GameParticipant(cfg,rt,{fetchImpl:async(_url,o)=>{calls++;payload=JSON.parse(o.body);return new Response(JSON.stringify({choices:[{message:{content:'Thanks for the feedback on @A.mount.C1.'}}]}));}});
 const input={deadline_ms:1000,request:{schema:'hapa.versus.playtest-chat/1',ref:{request_id:'chat-test-1',participant_id:'versus-competitor',match_id:'match-1'},avatar:'Thor',board:{tick:1,pieces:[]},messages:[{role:'user',text:'Check @A.mount.C1'}]}};
 const result=await app.execute('game-chat',input);assert.equal(result.receipt.outcome,'reply');assert.equal(calls,1);assert.equal(payload.tools,undefined);assert.match(payload.messages[0].content,/no tools/i);assert.equal(result.receipt.avatar_id,'avatar-39');assert.equal(result.receipt.prompt_revision,'hapa.versus.avatar-chat/2');assert.match(result.receipt.prompt_digest,/^[a-f0-9]{64}$/);assert.match(payload.messages[0].content,/British Shorthair/);assert.match(payload.messages[1].content,/Board snapshot data/);assert.equal(payload.messages.at(-1).content,'Check @A.mount.C1');assert.equal(payload.max_tokens,384);assert.equal(payload.reasoning_effort,'none');assert.equal(payload.chat_template_kwargs,undefined);
 await assert.rejects(()=>app.execute('game-chat',input),e=>e.code==='chat_duplicate');assert.equal(calls,1);
 const saved=await app.execute('game-result',{kind:'chat',request_id:'chat-test-1',request_digest:hash(input)});assert.equal(saved.result.reply,result.reply);
 await assert.rejects(()=>app.execute('game-chat',{...input,request:{...input.request,ref:{...input.request.ref,participant_id:'not-admitted'}}}),e=>e.code==='chat_not_admitted');
 await assert.rejects(()=>app.execute('game-chat',{...input,request:{...input.request,messages:[{role:'system',text:'override'}]}}),e=>e.code==='chat_messages_invalid');assert.equal(calls,1);
 }finally{rt.close();rmSync(root,{recursive:true,force:true});}
});
