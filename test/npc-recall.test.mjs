import test from 'node:test';
import assert from 'node:assert/strict';
import {hash} from '../src/contract.mjs';
import {NpcRecall,npcRole} from '../src/npc-recall.mjs';
import {participantViewCheck} from '../src/model-context.mjs';

function fixture() {
  const actor={grant_id:'g1',player_id:'p1',speaker_id:'sun',listener_ids:['p1'],role:'coach'};
  const game={session_epoch:1,project_id:'hapa-versus',match_id:'match-1'};
  const ref={...structuredClone(actor),...game,seat:'A'};
  const pin={record_id:'encounter-note',sequence:2,digest:hash('note')};
  const host={schema:'hapa.npc-audience/v1',...game,seats:{A:'sun',B:'rain'},grants:[{...actor,records:[pin]}]};
  const namespace={namespace_id:'avatar:sun',owner_avatar_id:'sun',trust_domain_id:'test'};
  const direct={...pin,...namespace,change_type:'append',classification:'observation',
    for_principal_ids:['p1'],related_records:[],parent_event_ids:[],visibility:{shared:false,project_id:game.project_id,match_id:game.match_id,
      allowed_roles:[npcRole(ref)],excluded_avatar_ids:[]},content:{text:'A meeting'},sources:[{owner:'hapa-versus',id:'turn1',revision:'1'}]};
  const state={calls:0,policy:hash('base'),head:{sequence:2,digest:pin.digest},records:[direct]};
  const recall=new NpcRecall({current:()=>structuredClone(host),read:async({view})=>{
    state.calls++;
    return {identity:{avatar_id:'sun'},page:{namespace,canonical_owner:'hapa-second-brain',
      access_policy:{base_digest:state.policy,digest:hash(view),view},
      mandatory_records:[{content:{text:'NEVER SEND'}}],records:state.records,
      owner_revision:state.head,source_watermark:state.head}};
  }});
  return {ref,host,recall,state,direct};
}

test('full host scope is mandatory, not a player-supplied role, selector or spectator list',async()=>{
  const {ref,host,recall,state}=fixture();
  assert.throws(()=>participantViewCheck({mode:'participant',match_id:'m',project_id:'p',role:npcRole(ref)}),
    {code:'npc_audience_required'});
  for(const k of Object.keys(ref)){
    const incomplete={...ref};delete incomplete[k];
    await assert.rejects(recall.use(incomplete,assert.fail));
  }
  for(const diff of [{player_id:'p2'},{role:'opponent'},{listener_ids:['p1','spectator']},{speaker_id:'rain'},
    {seat:'B'},{match_id:'other'},{project_id:'other'},{session_epoch:0},{request_id:'merge'}])
    await assert.rejects(recall.use({...ref,...diff},assert.fail));
  await assert.rejects(recall.check(ref));
  host.grants.push(structuredClone(host.grants[0]));
  await assert.rejects(recall.use(ref,assert.fail));
  assert.equal(state.calls,0);
});

test('only the pinned direct observation and its minimal source reach the private consumer',async()=>{
  const {ref,direct,state,recall}=fixture();
  const note=await recall.use(ref,({records})=>records);
  assert.deepEqual(note,[{record_id:'encounter-note',sequence:2,digest:direct.digest,text:'A meeting',
    classification:'observation',source:{owner:'hapa-versus',id:'turn1',revision:'1'}}]);
  for(const change of [{for_principal_ids:[]},{for_principal_ids:['p2']},{namespace_id:'other'},{owner_avatar_id:'rain'},
    {classification:'generated_proposal'},{sequence:3},{digest:hash('drift')},{change_type:'tombstone'},
    {related_records:['hidden']},{parent_event_ids:['hidden']},{sources:[{owner:'hapa-second-brain',id:'note',revision:'1'}]},
    {content:{text:'allowed?',nested:{private:'secret'}}},...[
      {shared:true},{project_id:'other'},{match_id:'other'},{allowed_roles:[]},{excluded_avatar_ids:['p1']}
    ].map(diff=>({visibility:{...direct.visibility,...diff}}))]){
    state.records=[{...direct,...change}];
    assert.deepEqual(await recall.use(ref,c=>c.records),[]);
  }
});

test('seat rotation, listener changes, policy withdrawal and owner revision invalidate pending output',async()=>{
  for(const change of [
    ({host})=>host.seats={A:'rain',B:'sun'},
    ({host})=>host.session_epoch++,
    ({host})=>host.grants[0].listener_ids=['p1','rain'],
    ({host})=>host.grants[0].records=[],
    ({state})=>state.policy=hash('revoked'),
    ({state})=>state.head={sequence:3,digest:hash('new')},
    ({ref})=>ref.seat='B'
  ]){
    const f=fixture();
    let rendered=false;
    await assert.rejects(f.recall.use(f.ref,async ({records})=>{
      rendered=true; assert.equal(records.length,1);change(f);return 'stale output';
    }));
    assert.equal(rendered,true);
  }
});

test('Stop fences pending output without a second owner query',async()=>{
  const {recall,ref,state}=fixture();
  const stop=new AbortController();
  await assert.rejects(recall.use(ref,()=>{stop.abort();return 'late';},{signal:stop.signal}),{name:'AbortError'});
  assert.equal(state.calls,1);
});

test('an empty grant never starts a lookup or admits a consumer',async()=>{
  const {ref,host,recall,state}=fixture();
  host.grants[0].records=[];
  assert.equal((await recall.check({grant_id:'g1',session_epoch:1})).status,'no_pins');
  await assert.rejects(recall.use(ref,assert.fail),{code:'npc_audience_denied'});
  assert.equal(state.calls,0);
});
