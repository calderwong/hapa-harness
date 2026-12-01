import test from 'node:test';import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';import {tmpdir} from 'node:os';import {join} from 'node:path';
import {Runtime} from '../src/runtime.mjs';import {GameRole} from '../src/game-role.mjs';import {GameRoleSession} from '../src/game-role-session.mjs';import {RoleGameDecision} from '../src/game-role-decision.mjs';import {Application} from '../src/application.mjs';
function fixture(t){
 const root=mkdtempSync(join(tmpdir(),'hapa-role-session-'));let rt=new Runtime(root),reads=0,gate=null,roles,sessions,app;const changes=[];
 const reader={config:{avatarId:'red-reaper',namespaceId:'avatar:red-reaper',integration:'disposable-owner'},mount:async()=>{reads++;await gate?.();return {identity:{avatar_id:'red-reaper',revision:'fixture1'},memory:{namespace:{namespace_id:'avatar:red-reaper',owner_avatar_id:'red-reaper'},access_policy:{digest:'p',view:{mode:'author'}},owner_revision:1,source_watermark:1,records:[{record_id:'secret',sequence:1,digest:'d',content:'AUTHOR MEMORY MUST NOT ENTER GAME PAGE'}]}};}};
 const game={admitted:x=>x==='red-reaper',check:()=>{}};
 function setup(){roles=new GameRole(rt,{reader,compiler:null,onChange:r=>changes.push(r.generation)});sessions=new GameRoleSession(rt,{reader,game,roles});app=new Application(rt);app.gameSession=sessions;app.roleDecision={configured:()=>true};}
 setup();t.after(()=>{rt.close();rmSync(root,{recursive:true,force:true});});
 return {get rt(){return rt;},get app(){return app;},get roles(){return roles;},get sessions(){return sessions;},get reads(){return reads;},game,changes,gate:f=>gate=f,reopen:()=>{rt.close();rt=new Runtime(root);setup();},input:{request_id:'session1',avatar_id:'red-reaper',match_id:'match1',seat:'B',session_epoch:1}};
}
test('narrow session opens once, returns only metadata and closes durably without source replay',async t=>{
 const f=fixture(t),s=await f.app.execute('game-role-open',f.input);assert.equal(s.role.view.role,'opponent');assert.equal(s.role.view.project_id,'hapa-versus');assert.equal(s.identity_revision,'fixture1');assert(!JSON.stringify(s).includes('AUTHOR MEMORY'));
 assert(!JSON.stringify(f.rt.j.events()).includes('AUTHOR MEMORY'));assert.deepEqual(await f.app.execute('game-role-open',f.input),s);assert.equal(f.reads,1);
 await assert.rejects(f.app.execute('game-role-open',{...f.input,match_id:'different'}),{code:'request_conflict'});
 f.reopen();assert.deepEqual(await f.app.execute('game-role-open',f.input),s);assert.equal(f.reads,1);
 f.app.ownerBusy=true;const close={request_id:'close1',session_id:s.id},closed=await f.app.execute('game-role-close',close);assert.equal(closed.role.view.role,'closed');assert.equal(closed.role.generation,2);assert.equal(f.reads,1);
 const decision=Object.create(RoleGameDecision.prototype);Object.assign(decision,{configured:()=>true,game:f.game,roles:f.roles});
 assert.throws(()=>decision.check({request:{schema:'hapa.versus.decision-request/v1',ref:{avatar_id:'red-reaper',match_id:'match1',seat:'B',session_epoch:1}},deadline_ms:1000,role_id:s.role.id,role_generation:2}),{code:'game_role_session_closed'});
 f.reopen();assert.deepEqual(await f.app.execute('game-role-close',close),closed);await assert.rejects(f.app.execute('game-role-open',f.input),{code:'game_role_session_closed'});assert.equal(f.reads,1);
});
test('leaving during an owner read or before dispatch fences late setup without an orphan role',async t=>{
 const f=fixture(t);let release,entered;const started=new Promise(r=>entered=r);f.gate(()=>new Promise(r=>{release=r;entered();}));
 const opening=f.app.execute('game-role-open',f.input);await started;
 const closed=await f.app.execute('game-role-close',{request_id:'close-pending',session_id:f.input.request_id});assert.equal(closed.state,'closed');assert.equal(closed.role,null);
 release();await assert.rejects(opening,{code:'game_role_session_closed'});assert.equal(f.rt.j.all('game-role').length,0);assert.equal(f.rt.j.all('mount').length,0);
 f.reopen();await assert.rejects(f.app.execute('game-role-open',f.input),{code:'game_role_session_closed'});
});
test('session grant refuses arbitrary context and close cannot replace a newer author role',async t=>{
 const f=fixture(t);await assert.rejects(f.app.execute('game-role-open',{...f.input,role:'author'}));await assert.rejects(f.app.execute('game-role-open',{...f.input,avatar_id:'blue'}),{code:'game_role_session_unavailable'});assert.equal(f.reads,0);
 const s=await f.app.execute('game-role-open',f.input);const newer={...s.role,generation:2,view:{...s.role.view,role:'coach'}};f.rt.j.put('game-role',newer);
 await f.app.execute('game-role-close',{request_id:'close-old',session_id:s.id});assert.deepEqual(f.rt.j.get('game-role',s.role.id),newer);
});


test('coach must close before another seat becomes opponent; reopen advances the durable fence',async t=>{
 const f=fixture(t),coach=await f.sessions.open({...f.input,seat:'A',role:'coach'});assert.equal(coach.role.view.role,'coach');
 await assert.rejects(f.sessions.open({...f.input,request_id:'opponent',seat:'B'}),{code:'game_role_other_seat_active'});
 await f.sessions.close({request_id:'close-coach',session_id:coach.id});
 assert.throws(()=>f.roles.current(coach.role.id,coach.role.generation),{code:'game_role_stale'});
 const opponent=await f.sessions.open({...f.input,request_id:'opponent',seat:'B'});assert.equal(opponent.role.view.role,'opponent');assert.notEqual(opponent.role.mount_id,coach.role.mount_id);
 await f.sessions.close({request_id:'close-opponent',session_id:opponent.id});f.reopen();
 const next=await f.sessions.open({...f.input,request_id:'coach-again',seat:'A',role:'coach'});assert.equal(next.role.generation,3);
 assert.throws(()=>f.roles.current(coach.role.id,coach.role.generation),{code:'game_role_stale'});
});
