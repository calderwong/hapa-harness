import test from 'node:test';
import assert from 'node:assert/strict';
import {npcSupervisor} from './npc-supervisor-fixture.mjs';

const script=process.env.HAPA_AVATAR_MEMORY_SCRIPT;
test('reviewed relationship reaches Builder via the served operator controls and survives a new supervisor',{
  skip:!script&&'Explicit fixture owner module required',timeout:60000
},async t=>{
  const f=await npcSupervisor(t,script,{relationships:true});
  const {api,cli,responses,host,save}=f;
  const post=(op,input,code)=>api('/v1/harness/npc-'+op,input,code);
  assert.equal(JSON.parse(await f.get('/capabilities')).npc_dialogue.configured,false);
  await post('dialogue',{},503);
  const proposal=await post('proposal-preview',{kind:'interpretation',request_id:'draft',
    record_id:'sun-note-1',text:'Private fictional observation'});
  const {proposal_id,preview_digest}=proposal;
  await post('relationship-inspect',{proposal_id},403);
  const approval=await post('proposal-decide',{request_id:'approve',action:'approve',proposal_id,preview_digest});
  assert.equal(approval.state,'committed');
  const field=await f.panel('Relationships','relationship');
  field('proposal').value=proposal_id;
  field('proposal').oninput();
  await field('inspect').onclick();
  assert.match(field('details').textContent,/sun → rain/);
  assert.equal(field('trust').value,'6');
  field('trust').value='8';
  field('trust').oninput();
  assert.equal(field('approve').disabled,true);
  await field('preview').onclick();
  assert.match(field('details').textContent,/Trust 6[\s\S]+Trust 8/);
  assert.equal(field('approve').disabled,false);
  await field('approve').onclick();
  const committed=responses.at(-1);
  assert.equal(committed.state,'committed');
  assert.equal(committed.after.trust,8);
  assert.equal(committed.receipt.sequence,approval.receipt.sequence+1);
  const {review_id,receipt}=committed;
  assert.equal(field('review').value,review_id);
  await f.restart();
  assert.deepEqual(await cli('npc-relationship-status',{review_id}),committed);
  const current=await post('relationship-inspect',{proposal_id});
  assert.equal(current.current.trust,8);
  assert.deepEqual(current.revision,receipt.owner_revision);
  const check=()=>post('perspective-check',{grant_id:'grant-0',session_epoch:4});
  assert.equal((await check()).relationship,'withheld');
  const {record_id,digest,sequence}=receipt;
  Object.assign(host.grants[0].perspective.relationship,{record_id,digest,sequence});
  save('audience.json',host);
  assert.equal((await check()).relationship,'perspective');
  assert.equal(f.journal().pending(),0);
  assert.doesNotMatch(JSON.stringify([f.journal().events(),committed,current]),/Private fictional observation|PRIVATE_NAME|player-1/);
});
