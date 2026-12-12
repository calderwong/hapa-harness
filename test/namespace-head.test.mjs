import test from 'node:test';
import assert from 'node:assert/strict';
import {hash} from '../src/contract.mjs';
import {memoryScope,verifyPreparedAccess} from '../src/avatar-owner.mjs';
function setup(){
 const view={mode:'author'};
 const make=id=>({ok:true,contract:'hapa.avatar-memory/v1',canonical_owner:'hapa-second-brain',freshness:'transaction_snapshot',
  namespace:{namespace_id:'avatar:'+id,owner_avatar_id:id,digest:hash(id),trust_domain_id:'demo'},
  owner_revision:{sequence:0,digest:null},source_watermark:{sequence:0,digest:null},access_policy:{digest:hash(view),view},
  records:[],next_after_sequence:null,omitted_candidates:0});
 const one=make('one'),two=make('two'),source={...structuredClone(one),shared_contexts:[structuredClone(two)]};
 const reader={config:{namespaceId:'avatar:one',avatarId:'one'},call:async(op,r)=>{
  assert.equal(op,'query');assert.equal(r.after_sequence,Number.MAX_SAFE_INTEGER);assert.equal(r.limit,1);
  return r.namespace_id==='avatar:one'?one:two;
 }};
 const input={namespace_id:'avatar:two',avatar_id:'two'};
 return {source,two,reader,input};
}
test('a newly revoked shared source, grant change or later watermark fences prepared output',async()=>{
 const {source,two,reader}=setup();
 await verifyPreparedAccess(reader,source,null);
 two.source_watermark=two.owner_revision={sequence:1,digest:hash('changed')};
 await assert.rejects(verifyPreparedAccess(reader,source,null),{code:'prepared_access_changed'});
 two.source_watermark=two.owner_revision={sequence:0,digest:null};
 two.access_policy.digest=hash('revoked');
 await assert.rejects(verifyPreparedAccess(reader,source,null),{code:'prepared_access_changed'});
});
test('scope refuses wrong identities, a different trust domain and any unexpected record response',async()=>{
 const {reader,two,input}=setup();
 await assert.rejects(memoryScope(reader,{...input,avatar_id:'third'}),{code:'memory_scope_unverified'});
 two.namespace.trust_domain_id='different';
 await assert.rejects(memoryScope(reader,input),{code:'memory_scope_changed'});
 two.namespace.trust_domain_id='demo';two.records=[{id:'unrequested'}];
 await assert.rejects(memoryScope(reader,input),{code:'memory_scope_unverified'});
});
