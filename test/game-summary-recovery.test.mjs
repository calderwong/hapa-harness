import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Runtime} from '../src/runtime.mjs';
import {CaptureSync} from '../src/capture-sync.mjs';
import {hash} from '../src/contract.mjs';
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

test('lost acknowledgement for a partial match reconciles by exact lookup after reopening',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'hapa-match-capture-'));
 const ns='fixture-game-one';
 let rt,stored=null,appends=0;
 const owner={
  config:{namespaceId:ns,principalId:'fixture-principal',integration:'test'},
  async call(operation,args){
   if(operation==='lookup')return stored&&stored.operation_id===args.operation_id?{status:'committed',receipt:stored}:{status:'not_found'};
   if(operation==='head')return {namespace_id:ns,head:{sequence:0,digest:null}};
   assert.equal(operation,'append');
   assert.equal(++appends,1);
   assert.equal(hash(args.event_json),args.event_sha256);
   assert.equal(JSON.parse(args.event_json).payload.result.outcome,'unfinished');
   stored={contract:'hapa.harness-capture/v1',source_commitment:'committed',namespace_id:ns,recorded_by:'fixture-principal',
    operation_id:args.operation_id,event_sha256:args.event_sha256,sequence:1,digest:'c'.repeat(64)};
   return {receipt:stored};
  }
 };
 try{
  rt=new Runtime(dir);
  const rec=open(rt,ns).record(input);
  const interrupted=await new CaptureSync(rt.j,owner,{fault:stage=>{if(stage==='after_owner_commit')throw new Error('synthetic lost acknowledgement');}}).step();
  assert.equal(interrupted.status,'pending_reconciliation');
  assert.equal(rt.j.pending(),1);
  rt.close();rt=null;
  rt=new Runtime(dir);
  assert.equal(open(rt,ns).record(input).event_id,rec.event_id);
  const sync=new CaptureSync(rt.j,owner);
  const recovered=await sync.step();
  assert.equal(recovered.status,'committed');
  assert.equal(recovered.event_id,rec.event_id);
  assert.deepEqual(recovered.receipt,stored);
  assert.equal(rt.j.pending(),0);
  assert.equal((await sync.step()).status,'caught_up');
  assert.equal(appends,1);
 }finally{rt?.close();rmSync(dir,{recursive:true,force:true});}
});
