import test from 'node:test';import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';import {tmpdir} from 'node:os';import {join} from 'node:path';
import {Runtime} from '../src/runtime.mjs';import {GameRoleReview} from '../src/game-role-review.mjs';import {Application} from '../src/application.mjs';import {hash} from '../src/contract.mjs';
function fixture(t){
 const root=mkdtempSync(join(tmpdir(),'role-review-'));let rt=new Runtime(root),service,app;const calls=[],role={id:'role1',mount_id:'mount1',avatar_id:'red-reaper',namespace_id:'avatar:red-reaper',generation:2,seat:'B',view:{role:'closed',project_id:'hapa-versus',match_id:'match1'}};
 const game={admitted:id=>id==='red-reaper',checkReview:()=>{},review:async input=>{calls.push(['review',input]);return {review:{summary:'fixture'},receipt:{outcome:'review'}};},result:input=>{calls.push(['result',input]);return {state:'completed',result:{review:{summary:'fixture'}},replay_allowed:false};},cancel:input=>{calls.push(['cancel',input]);return {cancelled:true};}};
 const memory={public:job=>job,admit:async input=>{calls.push(['retain',input]);const job={id:'game-memory:'+hash({namespace:role.namespace_id,review:input.review_id}),mount_id:input.mount_id,review_id:input.review_id};rt.j.put('game-memory',job);return job;},step:async input=>{calls.push(['step',input]);return {state:'committed'};}};
 function setup(){service=new GameRoleReview(rt,{game,memory});app=new Application(rt);app.gameRoleReview=service;}
 rt.j.put('game-role',role);rt.j.put('game-role-session',{id:'s1',state:'closed',role,identity_revision:'fixture1'});setup();
 t.after(()=>{rt.close();rmSync(root,{recursive:true,force:true});});
 const input={session_id:'s1',deadline_ms:120000,request:{ref:{review_id:'r1',match_id:'match1',seat:'B',participant_id:'red-reaper',participant_revision:'fixture1'}}};
 return {get rt(){return rt;},get service(){return service;},get app(){return app;},calls,role,input,game,reopen(){rt.close();rt=new Runtime(root);setup();}};
}
test('closed-session review is once-only across restart and result recovery never re-infers',async t=>{
 const f=fixture(t);await f.app.execute('game-role-review',f.input);f.reopen();
 await assert.rejects(f.app.execute('game-role-review',f.input),{code:'review_duplicate'});
 const result=await f.app.execute('game-role-review-result',{session_id:'s1',review_id:'r1'});assert.equal(result.state,'completed');assert.equal(f.calls.filter(c=>c[0]==='review').length,1);
 f.game.result=()=>{throw Object.assign(Error(),{code:'game_request_missing'});};assert.equal(f.service.result({session_id:'s1',review_id:'r1'}).state,'outcome_unknown');assert.equal(f.calls.filter(c=>c[0]==='review').length,1);
});
test('review refuses open sessions, changed match/seat/identity, extra text and later role generations',async t=>{
 const f=fixture(t);for(const patch of [{match_id:'foreign'},{seat:'A'},{participant_id:'blue'},{participant_revision:'changed'}])await assert.rejects(f.service.review({...f.input,request:{ref:{...f.input.request.ref,...patch}}}),{code:'game_review_session_mismatch'});
 await assert.rejects(f.service.review({...f.input,mount_id:'author'}));assert.equal(f.calls.length,0);
 f.rt.j.put('game-role-session',{id:'s1',state:'open',role:f.role});await assert.rejects(f.service.review(f.input),{code:'game_review_requires_closed_session'});
 f.rt.j.put('game-role-session',{id:'s1',state:'closed',role:f.role,identity_revision:'fixture1'});f.rt.j.put('game-role',{...f.role,generation:3});await assert.rejects(f.service.review(f.input),{code:'game_role_stale'});
});
test('explicit retention and sync resolve only the same session review and never take arbitrary mounts/jobs',async t=>{
 const f=fixture(t);await f.service.review(f.input);const ref={session_id:'s1',review_id:'r1'};
 await assert.rejects(f.service.step(ref),{code:'game_review_memory_not_admitted'});
 assert.equal(f.service.result({...ref,review_id:'foreign'}).state,'not_admitted');
 await assert.rejects(f.service.retain({...ref,mount_id:'foreign'}));await f.service.retain(ref);assert.equal(f.calls.at(-1)[1].mount_id,'mount1');assert.equal(f.calls.at(-1)[1].request_digest,hash({request:f.input.request,deadline_ms:f.input.deadline_ms}));
 assert.equal(f.service.result(ref).memory.review_id,'r1');assert.equal((await f.service.step(ref)).state,'committed');assert.equal(f.calls.at(-1)[1].mount_id,'mount1');
 f.rt.j.put('game-role-session',{id:'other',state:'closed',role:f.role,identity_revision:'fixture1'});await assert.rejects(f.service.retain({session_id:'other',review_id:'r1'}),{code:'game_review_session_mismatch'});assert.throws(()=>f.service.result({session_id:'other',review_id:'r1'}),{code:'game_review_session_mismatch'});
});
test('cancellation and saved-result inspection remain available while review owns the application boundary',async t=>{
 const f=fixture(t);let release;f.game.review=()=>new Promise(r=>release=r);const running=f.app.execute('game-role-review',f.input);assert.equal(f.app.ownerBusy,true);
 const ref={session_id:'s1',review_id:'r1'};assert.equal((await f.app.execute('game-role-review-cancel',ref)).cancelled,true);assert.equal((await f.app.execute('game-role-review-result',ref)).state,'completed');
 await assert.rejects(f.app.execute('game-role-memory',ref),{code:'owner_busy'});release({});await running;assert.equal(f.app.ownerBusy,false);
});

test('scoped review wire follows non-thinking profile; unavailable model retains a zero-call refusal',async t=>{
 const {GameParticipant}=await import('../src/game-participant.mjs'),{config,gameInput,gameOutput}=await import('./helpers/game-recovery-fixture.mjs'),{writeFileSync}=await import('node:fs');
 const root=mkdtempSync(join(tmpdir(),'role-review-wire-')),rt=new Runtime(join(root,'state'));t.after(()=>{rt.close();rmSync(root,{recursive:true,force:true});});writeFileSync(join(root,'game.json'),JSON.stringify(config),{mode:0o600});let sent=null;
 const game=new GameParticipant(join(root,'game.json'),rt,{fetchImpl:async(_url,o)=>{sent=JSON.parse(o.body);return new Response(JSON.stringify({choices:[{message:{content:JSON.stringify(gameOutput('review'))}}]}));}});
 const input=gameInput('review','review-wire');const result=await game.review(input,{templateVariables:{enable_thinking:false,reasoning_effort:'medium'},ready:async()=>({context_limit:65536})});assert.equal(result.receipt.outcome,'review');assert(!('reasoning_effort' in sent));assert.equal(sent.chat_template_kwargs.enable_thinking,false);assert.equal(result.receipt.sampling.reasoning_effort,null);assert.equal(result.receipt.model_requests,1);
 sent=null;const held=await game.review(gameInput('review','review-unloaded'),{templateVariables:{enable_thinking:false},ready:async()=>{throw Object.assign(Error('unloaded'),{code:'game_role_model_not_ready'});}});assert.equal(sent,null);assert.equal(held.receipt.model_requests,0);assert.equal(held.receipt.error,'game_role_model_not_ready');assert.equal(game.result({kind:'review',request_id:'review-unloaded',request_digest:held.receipt.request_digest}).state,'completed');
});


test('compact scoped review bounds generation and rejects oversized or truncated proposals',async t=>{
 const {GameParticipant}=await import('../src/game-participant.mjs'),{config,gameInput,gameOutput}=await import('./helpers/game-recovery-fixture.mjs'),{writeFileSync}=await import('node:fs');
 const root=mkdtempSync(join(tmpdir(),'role-review-compact-')),rt=new Runtime(join(root,'state'));t.after(()=>{rt.close();rmSync(root,{recursive:true,force:true});});writeFileSync(join(root,'game.json'),JSON.stringify({...config,provider:{...config.provider,review_max_tokens:4000}}),{mode:0o600});let sent,output=gameOutput('review'),finish='stop';
 const game=new GameParticipant(join(root,'game.json'),rt,{fetchImpl:async(_url,o)=>{sent=JSON.parse(o.body);return new Response(JSON.stringify({choices:[{finish_reason:finish,message:{content:JSON.stringify(output)}}]}));}});
 const good=await game.review(gameInput('review','compact-good'),{compact:true});assert.equal(good.receipt.outcome,'review');assert.equal(sent.max_tokens,768);assert.equal(good.receipt.review_format,'compact-v1');assert.equal(sent.response_format.json_schema.schema.properties.changes.maxItems,1);assert.equal(sent.response_format.json_schema.schema.properties.uncertainties.maxItems,2);assert(good.receipt.response_shape.content_bytes>0);
 output.strategy='x'.repeat(121);assert.equal((await game.review(gameInput('review','compact-large'),{compact:true})).receipt.outcome,'invalid_output');
 output=gameOutput('review');output.worked=[{claim:'first',refs:['E-1']},{claim:'second',refs:['E-1']}];assert.equal((await game.review(gameInput('review','compact-many'),{compact:true})).receipt.outcome,'invalid_output');
 output=gameOutput('review');finish='length';const truncated=await game.review(gameInput('review','compact-cut'),{compact:true});assert.equal(truncated.receipt.outcome,'invalid_output');assert.equal(truncated.review,null);
 finish='stop';const full=await game.review(gameInput('review','full-unchanged'));assert.equal(full.receipt.review_format,'full');assert.equal(sent.max_tokens,4000);assert.equal(sent.response_format.json_schema.schema.properties.changes.maxItems,5);
});
test('role wrapper always selects compact review without exposing a caller override',async t=>{
 const f=fixture(t);let options;f.game.review=async(_input,o)=>{options=o;return {};};await f.service.review(f.input);assert.equal(options.compact,true);
 await assert.rejects(f.service.review({...f.input,compact:false}));
});
