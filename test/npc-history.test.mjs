import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {Runtime} from '../src/runtime.mjs';
import {AvatarOwner} from '../src/avatar-owner.mjs';
import {NpcRecall} from '../src/npc-recall.mjs';
import {loadNpcProposals} from '../src/npc-proposals.mjs';
import {loadNpcRelationships} from '../src/npc-relationships.mjs';
import {NpcHistory} from '../src/npc-history.mjs';
import {setupNpcRelationshipFixture} from './npc-relationship-fixture.mjs';

const script=process.env.HAPA_AVATAR_MEMORY_SCRIPT;
test('history cannot start without the disposable owner and review bindings',()=>{
  assert.throws(()=>new NpcHistory({}),{code:'npc_history_denied'});
});

test('two independent views, revision-linked history, pending work and no withdrawn scores on remount',{
  timeout:90000,skip:!script&&'Set HAPA_AVATAR_MEMORY_SCRIPT to a reviewed avatar_memory.py'
},async t=>{
  const root=mkdtempSync(join(tmpdir(),'hapa-harness-npc-'));
  const readers=new Map();
  let runtime,relationships,proposals,history;
  async function close() {
    await relationships?.close();relationships=null;
    await proposals?.close();proposals=null;
    runtime?.close();runtime=null;
  }
  t.after(async()=>{
    try {
      await close();
      for(const reader of readers.values()) {await reader.close();assert.equal(reader.active,null);}
    } finally {rmSync(root,{recursive:true,force:true});}
  });
  const {host,avatars,npcProposalConfig,npcRelationshipConfig}=setupNpcRelationshipFixture(root,script,'http://127.0.0.1:1/');
  for(const actor of avatars) readers.set(actor,new AvatarOwner(join(root,actor+'.json')));
  const recall=new NpcRecall({current:()=>host,read:async({scope,view})=>({
    identity:{avatar_id:scope.speaker_id,identity_revision:'PRIVATE_IDENTITY'},
    page:await readers.get(scope.speaker_id).call('query',{namespace_id:'avatar:'+scope.speaker_id,
      after_sequence:0,limit:20,participant_view:view})
  })});
  async function remount() {
    await close();
    runtime=new Runtime(join(root,'state'),{maxBytes:8*1024**2});
    proposals=loadNpcProposals(npcProposalConfig,runtime,recall);
    relationships=loadNpcRelationships(npcRelationshipConfig,runtime,proposals,npcProposalConfig);
    history=new NpcHistory({recall,relationships,proposals,runtime});
  }
  await remount();
  const request={grant_ids:['grant-1','grant-0'],session_epoch:4};
  async function inspect() {
    const response=await history.inspect(request);
    assert.equal(response.schema,'hapa.npc-history/v1');
    assert.equal(response.limit,12);
    assert.doesNotMatch(JSON.stringify(response),/PRIVATE|grant-|sun|rain|player-|avatar:|fixture|npc:|relation:|[a-f0-9]{64}/);
    return response.directions;
  }
  await assert.rejects(history.inspect({...request,grant_ids:['grant-0','grant-0']}));
  await assert.rejects(history.inspect({...request,session_epoch:5}));
  const reverse=host.grants[1];
  reverse.listener_ids=['player-1','sun'];
  await assert.rejects(inspect(),{code:'npc_history_denied'});
  reverse.listener_ids=['sun'];
  const [initial,other]=await inspect();
  assert.deepEqual([initial.from,initial.to,initial.current.revision,initial.current.metrics.trust],['A','B',7,6]);
  assert.deepEqual([other.from,other.to,other.current.revision,other.current.metrics.trust],['B','A',2,-2]);
  assert.equal(other.history,null);
  assert.equal(other.outstanding,null);
  assert.equal(other.current.visibility,'granted-perspective');
  const pending=await proposals.preview({request_id:'meeting',kind:'interpretation',text:'PRIVATE_PLAYER_CANARY',
    record_id:'sun-note-1'});
  const {proposal_id,preview_digest}=pending;
  const [draft]=await inspect();
  assert.deepEqual(draft.outstanding,[{type:'memory',kind:'interpretation',state:'pending',source_revision:1,
    visibility:'owner-only'}]);
  await proposals.decide({proposal_id,preview_digest,request_id:'keep',action:'approve'});
  async function stage(change,trust) {
    const {version_digest}=await relationships.inspect({proposal_id});
    return relationships.preview({proposal_id,version_digest,change,request_id:'stage-'+change,
      metrics:{trust,tension:1,loyalty:4}});
  }
  const approve=job=>({request_id:'approve-'+job.change,review_id:job.review_id,
    action:'approve',preview_digest:job.preview_digest});
  const first=await stage('apply',8);
  const applied=await relationships.decide(approve(first));
  const correction=await stage('correct',5);
  const [prior]=await inspect();
  assert.equal(prior.current.revision,applied.receipt.sequence);
  assert.equal(prior.current.visibility,'owner-only');
  assert.deepEqual(prior.outstanding,[{type:'relationship',kind:'correct',state:'pending',
    source_revision:1,visibility:'owner-only'}]);
  const latest=await relationships.decide(approve(correction));
  await remount();
  const [updated,same]=await inspect();
  assert.deepEqual(same,other);
  assert.equal(updated.current.revision,latest.receipt.sequence);
  assert.equal(updated.current.metrics.trust,5);
  assert.deepEqual(updated.history.map(h=>[h.change,h.revision,h.before?.trust??null,h.after.trust]),
    [['correct',11,8,5],['apply',10,null,8]]);
  assert.deepEqual(updated.history[0].evidence,{source_revision:1,proposal_revision:9});
  assert.equal(updated.truncated,false);
  const {record_id,sequence,digest}=latest.receipt;
  Object.assign(host.grants[0].perspective.relationship,{record_id,sequence,digest});
  reverse.perspective.relationship.digest='0'.repeat(64);
  const [pinned,stale]=await inspect();
  assert.equal(pinned.current.visibility,'granted-perspective');
  assert.equal(stale.current.status,'withheld');
  assert.equal(stale.current.revision,null);
  const otherDraft=await proposals.preview({request_id:'second',kind:'preference',text:'PRIVATE_SECOND_CANARY',
    record_id:'sun-note-1'});
  const second=await proposals.decide({request_id:'keep-second',proposal_id:otherDraft.proposal_id,
    preview_digest:otherDraft.preview_digest,action:'approve'});
  assert.equal(second.state,'committed');
  await proposals.decide({proposal_id,preview_digest,request_id:'withdraw',action:'revoke'});
  await remount();
  delete reverse.perspective.relationship;
  const [hidden,unknown]=await inspect();
  assert.deepEqual(hidden.current,{status:'withheld',revision:null,metrics:null,visibility:'withheld'});
  assert.equal(unknown.current.status,'unknown');
  assert.deepEqual(hidden.history,[]);
  assert.deepEqual(hidden.outstanding,[]);
  await assert.rejects(relationships.status({review_id:latest.review_id}));
  await assert.rejects(relationships.decide(approve(correction)));
  await assert.rejects(relationships.inspect({proposal_id:second.proposal_id}),{code:'npc_proposal_denied'});
  // The bounded reader neither scans old objects nor presents a cutoff as
  // complete coverage. Reach the cutoff with unrelated tiny fixture IDs.
  runtime.j.transaction(()=>{
    for(let i=0;i<129;i++)runtime.j.put('fixture-unrelated',{id:'stub-'+i});
  });
  const [limited]=await inspect();
  assert.equal(limited.truncated,true);
  assert.equal(limited.current.metrics,null);
  assert.equal(runtime.j.pending(),0);
});
