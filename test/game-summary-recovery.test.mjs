import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Runtime} from '../src/runtime.mjs';
import {GameSummaries,GAME_SUMMARY_SCHEMA} from '../src/game-summary.mjs';

const input={
 schema:GAME_SUMMARY_SCHEMA,game:{name:'hapa-versus',revision:'fixture-1'},run_id:'run-fixture',match_id:'match-fixture',
 scenario:{seed:37,profile:'fixture',tick_limit:80},
 seats:{A:{participant_id:'fixture-a',label:'First'},B:{participant_id:null,label:'Second'}},
 result:{outcome:'unfinished',reason:null,tick:1},
 replay:{verified:false,final_fingerprint:null,replay_hash:'b'.repeat(64)},
};
const open=(rt,namespaceId)=>new GameSummaries(rt,{capture:{owner:{config:{namespaceId}}},admitted:id=>id==='fixture-a'});

test('partial match retry after reopen does not enqueue again or reuse a receipt in another namespace',()=>{
 const dir=mkdtempSync(join(tmpdir(),'hapa-match-recovery-'));
 let rt;
 try{
  rt=new Runtime(dir);
  const first=open(rt,'fixture-game-one').record(input);
  assert.equal(first.state,'recorded');
  assert.equal(rt.j.pending(),1);
  rt.close();rt=null;
  rt=new Runtime(dir);
  const count=()=>rt.j.db.prepare("SELECT count(*) n FROM events WHERE json_extract(body,'$.type')='game_summary'").get().n;
  const same=open(rt,'fixture-game-one').record(input);
  assert.equal(same.state,'already_recorded');
  assert.equal(same.event_id,first.event_id);
  assert.throws(()=>open(rt,'fixture-game-two').record(input),{code:'capture_binding_changed',status:409});
  assert.throws(()=>open(rt,'fixture-game-one').record({...input,result:{...input.result,tick:2}}),{code:'request_conflict'});
  assert.throws(()=>open(rt,'fixture-game-one').record({...input,match_id:'typed',replay:{...input.replay,replay_hash:['b'.repeat(64)]}}),{code:'game_summary_replay'});
  assert.equal(count(),1);
  assert.equal(rt.j.pending(),1);
 }finally{rt?.close();rmSync(dir,{recursive:true,force:true});}
});
