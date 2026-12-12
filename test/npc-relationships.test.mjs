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
import {setupNpcRelationshipFixture} from './npc-relationship-fixture.mjs';

const script=process.env.HAPA_AVATAR_MEMORY_SCRIPT;
test('relationships require a configured accepted-proposal authority',()=>{
  assert.throws(()=>loadNpcRelationships(null,null,null,null),{code:'npc_relationship_denied'});
});
test('one directed Builder review, stale save, no echo, correction, dispute and exact owner restart',{
  timeout:90000,skip:!script&&'Set HAPA_AVATAR_MEMORY_SCRIPT to a reviewed avatar_memory.py'
},async t=>{
  const root=mkdtempSync(join(tmpdir(),'hapa-harness-npc-'));
  let rt,app,proposals,sun,rain;
  async function close() {
    await app?.close();app=null;
    await proposals?.close();proposals=null;
    rt?.close();rt=null;
  }
  t.after(async()=>{
    try {
      await close();
      await sun?.close();await rain?.close();
      if(sun&&rain) {assert.equal(sun.active,null);assert.equal(rain.active,null);}
    } finally {rmSync(root,{recursive:true,force:true});}
  });
  const {npcProposalConfig,npcRelationshipConfig,host,read,save}=setupNpcRelationshipFixture(root,script,'http://127.0.0.1:1/');
  sun=new AvatarOwner(join(root,'sun.json'));
  rain=new AvatarOwner(join(root,'rain.json'));
  const recall=new NpcRecall({current:()=>host,read:async({view})=>({
    identity:{avatar_id:'sun',identity_revision:'r1'},
    page:await sun.call('query',{namespace_id:'avatar:sun',after_sequence:0,limit:12,participant_view:view})
  })});
  async function restart(fault) {
    await close();
    rt=new Runtime(join(root,'state'),{maxBytes:8*1024**2,fault});
    proposals=loadNpcProposals(npcProposalConfig,rt,recall);
    app=loadNpcRelationships(npcRelationshipConfig,rt,proposals,npcProposalConfig);
  }
  const verify=(job,action,request_id=action)=>({request_id,action,preview_digest:job.preview_digest,review_id:job.review_id});
  async function accept(request_id,kind) {
    const pending=await proposals.preview({request_id,record_id:'sun-note-1',kind,text:'PRIVATE_PLAYER_CANARY'});
    return proposals.decide({action:'approve',request_id:request_id+'-approve',
      proposal_id:pending.proposal_id,preview_digest:pending.preview_digest});
  }
  await restart();
  const bind=read('relationship.json');
  const self=save('self.json',{...bind,target_avatar_id:'sun'});
  assert.throws(()=>loadNpcRelationships(self,rt,proposals,npcProposalConfig),{code:'npc_relationship_denied'});
  assert.throws(()=>loadNpcRelationships(npcRelationshipConfig,rt,proposals,join(root,'other.json')));
  const initial=await sun.page(),inverse=await rain.page();
  const original=initial.records.find(row=>row.content.legacy_pointer==='/mind/relationships/0');
  assert.equal(original.content.legacy_value.trust,6);
  assert.equal(inverse.records.find(row=>row.content.legacy_pointer==='/mind/relationships/0').content.legacy_value.trust,-2);
  const accepted=await accept('meeting','interpretation');
  const {proposal_id}=accepted;
  const inspect=()=>app.inspect({proposal_id});
  const scores={trust:7,tension:0,loyalty:5};
  const first=await inspect();
  assert.deepEqual(first.current,{trust:6,tension:1,loyalty:4,classification:'perspective'});
  assert.equal(first.speaker_id,'sun');
  assert.equal(first.target_avatar_id,'rain');
  const input={request_id:'draft',proposal_id,version_digest:first.version_digest,change:'apply',metrics:scores};
  await assert.rejects(app.preview({...input,metrics:{...scores,classification:'fictional_lore'}}));
  await assert.rejects(app.preview({...input,metrics:{...scores,trust:11}}));
  await assert.rejects(app.preview({...input,mind:{}}));
  await assert.rejects(app.preview({...input,target_avatar_id:'sun'}));
  const rejected=await app.preview({...input,request_id:'wrong',metrics:{...scores,trust:9}});
  assert.equal((await app.decide(verify(rejected,'reject'))).state,'rejected');
  await assert.rejects(app.decide(verify(rejected,'approve','late')));
  assert.deepEqual((await sun.page()).owner_revision,first.revision);
  const old=await app.preview(input);
  const duplicate=await accept('other','preference');
  await assert.rejects(app.decide(verify(old,'approve','stale')),{code:'npc_relationship_stale'});
  const before=await inspect();
  const draft=await app.preview({...input,request_id:'fresh',version_digest:before.version_digest});
  const approve=verify(draft,'approve');
  await restart(name=>{if(name==='npc_relationship_after_replace')throw Error('lost reply');});
  assert.equal((await app.decide(approve)).state,'outcome_unknown');
  await restart();
  await assert.rejects(app.preview({...input,request_id:'overlap',proposal_id:duplicate.proposal_id}),
    {code:'npc_relationship_reconciliation_required'});
  const applied=await app.decide(verify(draft,'reconcile'));
  assert.equal(applied.state,'committed');
  assert.deepEqual(await app.decide(approve),applied);
  assert.equal(applied.receipt.sequence,before.revision.sequence+1);
  assert.deepEqual(applied.after,{...scores,classification:'perspective'});
  assert.doesNotMatch(JSON.stringify([before,draft,applied]),/PRIVATE_|player-1/);
  const current=await inspect();
  assert.equal(current.applied,true);
  assert.deepEqual(current.revision,applied.receipt.owner_revision);
  assert.deepEqual(current.current,applied.after);
  const echo=await app.inspect({proposal_id:duplicate.proposal_id});
  await assert.rejects(app.preview({...input,request_id:'echo',proposal_id:duplicate.proposal_id,
    version_digest:echo.version_digest,metrics:{...scores,trust:9}}),{code:'npc_relationship_denied'});
  await assert.rejects(app.preview({...input,request_id:'inverse',version_digest:current.version_digest,
    metrics:{...scores,trust:9}}),{code:'npc_relationship_denied'});
  const correction=await app.preview({...input,request_id:'correct',change:'correct',version_digest:current.version_digest,
    metrics:{...scores,trust:4}});
  const corrected=await app.decide(verify(correction,'approve','accept-correction'));
  assert.equal(corrected.state,'committed');
  const after=await inspect();
  assert.equal(after.current.trust,4);
  const dispute=await app.preview({request_id:'dispute',change:'dispute',proposal_id,version_digest:after.version_digest});
  const disputed=await app.decide(verify(dispute,'approve','accept-dispute'));
  assert.equal(disputed.state,'committed');
  await restart();
  assert.deepEqual(await app.status({review_id:disputed.review_id}),disputed);
  const final=await inspect();
  const page=await sun.page();
  assert.equal(final.current.classification,'disputed');
  assert.deepEqual(final.revision,disputed.receipt.owner_revision);
  assert.deepEqual(page.owner_revision,final.revision);
  assert.equal(final.revision.sequence,before.revision.sequence+3);
  const edge=page.records.find(r=>r.record_id===original.record_id);
  assert.equal(edge.classification,'dispute');
  assert.deepEqual(edge.content.legacy_value,{...original.content.legacy_value,...final.current});
  assert.doesNotMatch(JSON.stringify(edge),/PRIVATE_PLAYER_CANARY|player-1|sun-note-1/);
  for(const row of initial.records.filter(r=>r.record_id!==original.record_id))
    assert.deepEqual(page.records.find(r=>r.record_id===row.record_id),row);
  assert.deepEqual(await rain.page(),inverse);
  const proof=rt.j.get('npc-relationship',disputed.review_id);
  assert.equal(proof.source.event.id,'event-sun-note-1');
  assert.equal(proof.prior_review,corrected.review_id);
  assert.equal(proof.author.recorded_by,'fixture-host-sun');
  assert.equal(rt.j.pending(),0);
  assert.doesNotMatch(JSON.stringify(rt.j.events(0,50)),/PRIVATE_|player-1/);
  await proposals.decide({action:'revoke',request_id:'withdraw',proposal_id,preview_digest:accepted.preview_digest});
  await assert.rejects(inspect());
  save('builder-access.json',{...read('builder-access.json'),write_avatar_ids:[]});
  await assert.rejects(app.status({review_id:applied.review_id}));
});
