import test from 'node:test';
import assert from 'node:assert/strict';
import {npcSupervisor} from './npc-supervisor-fixture.mjs';

const script=process.env.HAPA_AVATAR_MEMORY_SCRIPT;
test('operator, API and CLI see the same private revisions, then lose withdrawn evidence and dialogue metrics',{
  skip:!script&&'Explicit fixture owner module required',timeout:85000
},async t=>{
  const f=await npcSupervisor(t,script,{relationships:true,dialogue:true,respond:()=>({text:'Greetings',citations:[]})});
  const post=(op,input,expected)=>f.api('/v1/harness/npc-'+op,input,expected);
  const {proposal_id,preview_digest}=await post('proposal-preview',{request_id:'new',record_id:'sun-note-1',
    kind:'interpretation',text:'A fictional private event.'});
  const approval=await post('proposal-decide',{request_id:'approved',proposal_id,preview_digest,action:'approve'});
  async function change(kind,trust){
    const {version_digest}=await post('relationship-inspect',{proposal_id});
    const draft=await post('relationship-preview',{request_id:'preview-'+kind,proposal_id,
      version_digest,change:kind,metrics:{trust,tension:0,loyalty:4}});
    const result=await post('relationship-decide',{request_id:'decision-'+kind,review_id:draft.review_id,
      preview_digest:draft.preview_digest,action:'approve'});
    assert.equal(result.state,'committed');
    const {record_id,sequence,digest}=result.receipt;
    Object.assign(f.host.grants[0].perspective.relationship,{record_id,sequence,digest});
    f.save('audience.json',f.host);
    return result;
  }
  const first=await change('apply',8);
  const latest=await change('correct',5);
  const request={grant_ids:['grant-0','grant-1'],session_epoch:4};
  const api=await post('history',request);
  const [owner,other]=api.directions;
  assert.equal(owner.current.revision,latest.receipt.sequence);
  assert.deepEqual(owner.history.map(r=>r.revision),[latest.receipt.sequence,first.receipt.sequence]);
  assert.equal(owner.history[0].evidence.proposal_revision,approval.receipt.sequence);
  assert.equal(owner.current.metrics.trust,5);
  assert.equal(other.current.metrics.trust,-2);
  assert.equal(other.history,null);
  assert.doesNotMatch(JSON.stringify(api),/PRIVATE_|fictional|sun|rain|grant-|player-1|relation:|npc:|avatar:|\.db/);
  assert.deepEqual(await f.cli('npc-history',request),api);
  const render=async()=>{
    const ui=await f.panel('History','history');
    ui('epoch').value='4';ui('grants').value=request.grant_ids.join(', ');
    ui('grants').oninput();await ui('read').onclick();
    return ui;
  };
  const ui=await render();
  assert.deepEqual(f.responses.at(-1),api);
  assert(ui('a').textContent.includes('revision #'+latest.receipt.sequence));
  assert.match(ui('a').textContent,/correct[\s\S]+trust 8[\s\S]+trust 5/);
  assert.match(ui('b').textContent,/trust -2/);
  const talk=async request_id=>{
    const r=await post('dialogue',{request_id,session_epoch:4,grant_ids:['grant-0'],deadline_ms:10000});
    assert.equal(r.outcome,'completed');
    return f.packets.at(-1).packet.relationship;
  };
  assert.equal((await talk('before')).trust,5);
  assert.equal((await post('proposal-decide',{request_id:'withdraw',proposal_id,preview_digest,action:'revoke'})).state,'revoked');
  await f.restart();
  const after=await render();
  const withdrawn=f.responses.at(-1);
  assert.equal(withdrawn.directions[0].current.status,'withheld');
  assert.deepEqual(withdrawn.directions[0].history,[]);
  assert.doesNotMatch(after('a').textContent,/trust|correct|revision #/);
  assert.match(after('a').textContent,/Scores withheld/);
  assert.match(after('b').textContent,/trust -2/);
  assert.deepEqual(await talk('after'),{status:'withheld'});
  await post('relationship-status',{review_id:latest.review_id},403);
  assert.equal(f.journal().pending(),0);
});
