import test from 'node:test';
import assert from 'node:assert/strict';
import {hash} from '../src/contract.mjs';
import {ModelContext} from '../src/model-context.mjs';
import {ContextChanges} from '../src/context-changes.mjs';

const mount={id:'mount-demo',actor_instance:'session-demo',avatar_id:'sun',namespace_id:'avatar:sun',
 fixture:false,policy_revision:hash('grant')};
const input={mount_id:mount.id,profile_id:'raon-nano',request:'Private question\nabout yesterday'};
const id=(name,n)=>({record_id:name,sequence:n,digest:hash({name,n}),content:{text:'HIDDEN-DATA-'+name},
 classification:'observation',change_type:'append',sources:[],related_records:[]});
function page(records=[],mandatory_records=[],actor='sun',sequence=80){
 const namespace_id='avatar:'+actor,trust_domain_id='demo';
 const bind=r=>({...r,owner_avatar_id:actor,namespace_id,trust_domain_id});
 const head={sequence,digest:hash({actor,sequence})};
 return {ok:true,contract:'hapa.avatar-memory/v1',canonical_owner:'hapa-second-brain',
  namespace:{namespace_id,trust_domain_id,owner_avatar_id:actor,digest:hash(namespace_id)},
  access_policy:{digest:mount.policy_revision,view:{mode:'author'}},
  owner_revision:head,source_watermark:head,records:records.map(bind),mandatory_records:mandatory_records.map(bind),
  omissions:{eligible_unselected:2},selection_profile:'fixture'};
}

// Exercise the actual owner -> compile -> dependency mapping. Only the
// tokenizer result is synthetic. invoke never creates a worker or reads a model.
async function prepare(owner,{request=input,actor=mount,budget=50,limit=50}={}){
 const compiler=Object.create(ModelContext.prototype);
 compiler.config={profiles:{[request.profile_id]:{artifactDirectory:'unused'}}};
 compiler.invoke=async raw=>{
  const {profile,candidates,envelope}=JSON.parse(raw);
  const selected_ids=candidates.slice(0,budget).map(r=>r.id);
  return {profile_id:profile.id,profile_digest:hash(profile),mandatory_count:envelope.mandatory_records.length,
   selected_ids,omitted_for_budget:candidates.length-selected_ids.length,messages_digest:hash('fictional'),
   inference_performed:false,remote_export:false};
 };
 const q=request.request;
 owner={...owner,retrieval_query:{original_digest:hash(q),search_digest:hash(q.replace(/[\r\n\t]/g,' ')),
  transform:'line-whitespace-to-space/v1',truncated:false}};
 const settings={selection_limit:limit,retrieval_limit:50};
 const selection=limit===50?null:{settings,configuration_digest:hash(settings),stage:'canary'};
 const context=await compiler.compile({mount:actor,owner,request:q,profileId:request.profile_id,
  correction:request.correction??null,selection});
 return [request,actor,owner,context];
}

test('revision, selection limit, budget and owner omissions are distinguished without source text',async()=>{
 const changes=new ContextChanges();
 const first=await prepare(page([id('unchanged',2),id('budget',3),id('later',4)],[id('required',1)]),{budget:2});
 assert.equal(changes.compare(...first).status,'baseline');
 const next=await prepare(page([id('unchanged',2),id('later',4),id('budget',3),id('new',6)],
  [id('required',5)],'sun',81),{budget:2,limit:3});
 const diff=changes.compare(...next);
 assert.equal(diff.status,'compared');
 assert.deepEqual(diff.omissions,{owner:2,selection:1,budget:1});
 assert.deepEqual(diff.changes.map(r=>[r.id,r.change,r.previous_revision,r.revision,r.included,r.reason]),[
  ['required','revised',1,5,true,'required'],['later','included',4,4,true,'selected'],
  ['budget','omitted',3,3,false,'token_budget'],['new','added',null,6,false,'selection_limit']
 ]);
 assert.doesNotMatch(JSON.stringify(diff),/HIDDEN|Private question|avatar:|[a-f0-9]{64}/);
 assert.deepEqual(changes.compare(...next).changes,[]);
 assert.deepEqual(Object.keys(changes),[]);
});

test('removal hides IDs and namespaces, same ID in another owner is distinct, no revival on remount',async()=>{
 const changes=new ContextChanges();
 const request={...input,shared_namespace_ids:['avatar:retired']};
 const group=rows=>({...page([id('same',1)]),shared_contexts:[page(rows,[],'retired')]});
 const prior=await prepare(group([id('same',2),id('secret-name',3)]),{request});
 changes.compare(...prior);
 const next=await prepare(group([id('same',4)]),{request});
 const compared=changes.compare(...next);
 assert.equal(compared.no_longer_visible,1);
 assert.equal(compared.changes.length,1);
 assert.equal(compared.changes[0].source,'shared');
 assert.equal(compared.changes[0].id,next[3].dependencies[1].id);
 assert(!JSON.stringify(compared).includes(prior[3].dependencies[2].id));
 assert.doesNotMatch(JSON.stringify(compared),/HIDDEN|secret-name|retired|avatar:/);
 const unshared=await prepare(page([]));
 assert.equal(changes.compare(...unshared).status,'baseline');
 const gone=await prepare(page([id('former-id',5)]));
 changes.compare(...gone);
 const removed=changes.compare(...unshared);
 assert.deepEqual(removed.changes,[]);
 assert.equal(removed.no_longer_visible,1);
 assert.doesNotMatch(JSON.stringify(removed),/former-id|HIDDEN/);
 const returned=changes.compare(...gone);
 assert.equal(returned.changes[0].previous_revision,null);
 assert.equal(returned.changes[0].change,'added');
 changes.clear();
 assert.equal(changes.compare(...gone).status,'baseline');
});

test('different purpose, correction, mount, profile or owner policy never compares across grants',async()=>{
 const changes=new ContextChanges();
 const prior=await prepare(page([id('unavailable-id',1)]));
 const newMount={...mount,id:'mount-b'};
 const policy={...mount,policy_revision:hash('new policy')};
 const restricted=page();restricted.access_policy.digest=policy.policy_revision;
 for(const args of [
  await prepare(page(),{request:{...input,request:input.request.replace('\n',' ')}}),
  await prepare(page(),{request:{...input,correction:'Correction to private request'}}),
  await prepare(page(),{actor:newMount,request:{...input,mount_id:newMount.id}}),
  await prepare(page(),{request:{...input,profile_id:'qwen27-conversation-64k'}}),
  await prepare(restricted,{actor:policy})
 ]){
  changes.compare(...prior);
  const result=changes.compare(...args);
  assert.equal(result.status,'baseline');
  assert.equal(result.no_longer_visible,null);
  assert.doesNotMatch(JSON.stringify(result),/unavailable-id|HIDDEN/);
 }
});

test('unverified dependencies or forged browser context clear the sole baseline and never supply identities',async()=>{
 const changes=new ContextChanges();
 const valid=await prepare(page([id('trusted',1)]));
 for(const mutate of [
  ([q])=>{q.dependencies=['forged'];},
  ([q])=>{q.request='forged';},
  ([,m])=>{m.fixture=true;},
  ([,,o])=>{o.canonical_owner='forged';},
  ([,,o])=>{o.records[0].change_type='tombstone';},
  ([,,o])=>{o.records[0].namespace_id='forged';},
  ([,,,c])=>{c.dependencies[0].id='forged';},
  ([,,,c])=>{c.dependencies[0].revision=9;},
  ([,,,c])=>{c.participant_view={mode:'participant'};},
  ([,,,c])=>{c.omitted_for_budget=1;}
 ]){
  changes.compare(...valid);
  const args=structuredClone(valid);mutate(args);
  const result=changes.compare(...args);
  assert.equal(result.status,'unavailable');
  assert.doesNotMatch(JSON.stringify(result),/forged|trusted|HIDDEN/);
  assert.equal(changes.compare(...valid).status,'baseline');
 }
});

test('compact storage and response bounds are explicit and omitted counts remain unknown when absent',async()=>{
 const changes=new ContextChanges();
 changes.compare(...await prepare(page()));
 const source=page(Array.from({length:40},(_,i)=>id('item-'+i,i+1)));
 delete source.omissions;
 const fresh=await prepare(source);
 const result=changes.compare(...fresh);
 assert.equal(result.truncated,true);
 assert.equal(result.changes.length,32);
 assert.equal(result.omissions.owner,null);
 assert.equal(changes.compare(...fresh).changes.length,0);
 const large=page([],Array.from({length:257},(_,i)=>id('required-'+i,i+1)),'sun',257);
 const oversized=changes.compare(...await prepare(large));
 assert.equal(oversized.status,'unavailable');
 assert.equal(oversized.truncated,true);
 assert.equal(changes.compare(...fresh).status,'baseline');
});
