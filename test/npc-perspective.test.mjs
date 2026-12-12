import test from 'node:test';
import assert from 'node:assert/strict';
import {hash} from '../src/contract.mjs';
import {NpcRecall} from '../src/npc-recall.mjs';
import {NpcPerspective} from '../src/npc-perspective.mjs';

function fixture(){
  const records=['disputed','superseded','withheld','unresolved'].map((record_id,i)=>({
    record_id,sequence:i+1,digest:hash(record_id)
  }));
  const dispositions=records.slice(0,3).map(({record_id})=>({record_id,status:record_id,review_revision:'r1'}));
  const ref={grant_id:'g',player_id:'p',speaker_id:'sun',listener_ids:['rain'],role:'companion'};
  const session={session_epoch:1,project_id:'example',match_id:'encounter'};
  const grant={...ref,records,perspective:{state_revision:'game-rev1',facts:[],dispositions}};
  const host={schema:'hapa.npc-audience/v1',...session,seats:{A:'sun',B:'rain'},grants:[grant]};
  const queries=[];
  const recall=new NpcRecall({current:()=>structuredClone(host),read:async({view,pins})=>{
    queries.push(pins.map(p=>p.record_id));
    return {identity:{participant_id:'sun',avatar_id:'sun',identity_revision:'i1'},
      page:pins.length?{canonical_owner:'hapa-second-brain',access_policy:{base_digest:hash('base'),digest:hash(view),view},
        owner_revision:{sequence:4},source_watermark:{sequence:4},records:[]}:null};
  }});
  const provider={p:{model:'fictional'},digest:hash('one')};
  return {queries,grant,provider,ref:{...ref,...session,seat:'A'},pov:new NpcPerspective({recall,game:{providerFor:()=>provider}})};
}

test('review status is distinct from unknown and restricts the actual read before rendering',async()=>{
  const {queries,pov,ref}=fixture();
  const check=await pov.check({grant_id:'g',session_epoch:1});
  assert.deepEqual(check.dispositions,['disputed','superseded','withheld','unknown']);
  assert.deepEqual(queries,[['unresolved'],['unresolved']]);
  await assert.rejects(pov.speak(ref,{from:'rain',text:'Do we know?'},({messages})=>{
    const body=JSON.parse(messages[1].content);
    assert.deepEqual(body.memories,[]);
    assert.deepEqual(body.availability,check.dispositions);
    return {text:'I think so.',citations:['M1']};
  }),{code:'npc_citation_invalid'});
});

test('a new encounter may have a visible game view with no memory or relationship evidence',async()=>{
  const {queries,grant,pov,ref}=fixture();
  grant.records=[];grant.perspective.dispositions=[];
  const result=await pov.speak(ref,{from:'rain',text:'Have we met?'},({messages})=>{
    const body=JSON.parse(messages[1].content);
    assert.deepEqual(body.availability,['unknown']);
    assert.deepEqual(body.relationship,{status:'unknown'});
    return {text:'I do not remember.',citations:[]};
  });
  assert.deepEqual(queries,[[],[]]);
  assert.deepEqual(result.receipt.sources,[]);
});

test('spectators, extra fields, stale model and returned prompt data are refused',async()=>{
  const {queries,grant,pov,ref,provider}=fixture();
  const incoming={from:'rain',text:'Hello'};
  await assert.rejects(pov.speak(ref,{...incoming,from:'spectator'},assert.fail));
  grant.perspective.facts=[{id:'x',text:'seen',hidden:'never send'}];
  await assert.rejects(pov.speak(ref,incoming,assert.fail));
  assert.equal(queries.length,0);
  grant.perspective.facts=[];
  await assert.rejects(pov.speak(ref,incoming,({messages})=>({text:messages[0].content,citations:[]})),
    {code:'npc_internal_reference_refused'});
  await assert.rejects(pov.speak(ref,incoming,()=>({text:'ok',citations:[],prompt:'never send'})));
  await assert.rejects(pov.speak(ref,incoming,()=>{
    provider.digest=hash('other');
    return {text:'late',citations:[]};
  }),{code:'npc_view_changed'});
});
