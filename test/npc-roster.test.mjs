import test from 'node:test';
import assert from 'node:assert/strict';
import {Application} from '../src/application.mjs';
import {GameParticipant} from '../src/game-participant.mjs';
import {NpcRoster} from '../src/npc-roster.mjs';
import {hash} from '../src/contract.mjs';

function fixture() {
  const calls = [];
  const actors = ['sun','rain'].map(avatar_id => {
    const namespaceId = 'private:' + avatar_id;
    const namespace_digest = hash(namespaceId);
    const owner = {
      config: {avatarId:avatar_id, namespaceId, integration:'disposable-owner'},
      async identity(id) {
        calls.push(['identity',id]);
        return {owner:'hapa-avatar-builder', avatar_id, revision:'rev-'+id, digest:hash(id),
          display_name:'private display', source:'private source'};
      },
      async discover(after,limit) {
        calls.push(['discover',after,limit]);
        return {ok:true, contract:'hapa.avatar-memory/v1', namespaces:[{namespace_id:namespaceId,
          owner_avatar_id:avatar_id,digest:namespace_digest,trust_domain_id:'private domain'}]};
      },
      async close() {}
    };
    return {owner, avatar_id, participant_id:'player-'+avatar_id, namespace_digest};
  });
  const app = new Application({});
  app.game = Object.assign(Object.create(GameParticipant.prototype),{
    config:{avatars:actors.map(a=>a.avatar_id), participants:actors.map(a=>a.participant_id), participant_providers:{}},
    providers:{default:{name:'first'}, second:{name:'second'}}
  });
  app.npcRoster = new NpcRoster(actors);
  return {app,actors,calls,check:(input={})=>app.execute('npc-roster',input)};
}

test('two distinct avatars keep their owners across model changes and seat swaps',async()=>{
  const {app,check,calls} = fixture();
  const a = {seat:'A',participant_id:'player-sun',avatar_id:'sun',identity_revision:'rev-sun'};
  const b = {seat:'B',participant_id:'player-rain',avatar_id:'rain',identity_revision:'rev-rain'};
  assert.deepEqual(await check(),{schema:'hapa.npc-roster/v1',seats:[a,b]});
  assert.equal(app.game.providerFor(a.participant_id).name,'first');
  app.game.config.participant_providers[a.participant_id]='second';
  assert.equal(app.game.providerFor(a.participant_id).name,'second');
  assert.deepEqual((await check({swap:true})).seats,[{...b,seat:'A'},{...a,seat:'B'}]);
  assert.deepEqual(calls.filter(x=>x[0]==='identity').map(x=>x[1]),['sun','rain','rain','sun']);
  assert.deepEqual(calls.filter(x=>x[0]==='discover').map(x=>x[1]),['private:su','private:rai','private:rai','private:su']);
});

test('unavailable game, untrusted selectors and unknown seats fail before owner reads',async()=>{
  const {app,check,calls} = fixture();
  await assert.rejects(new Application({}).execute('npc-roster'),{code:'npc_roster_unavailable'});
  for (const input of [{owner_config:'fake'}, {role:'author'}, {participant_id:'sun'}, {namespace_id:'x'}, {swap:1}])
    await assert.rejects(check(input));
  app.game.config.participants.pop();
  await assert.rejects(check(),{code:'npc_not_admitted'});
  assert.deepEqual(calls,[]);
});

test('crossed identities, same namespace and mixed fixture/live pairs refuse',()=>{
  const {actors:[a,b]} = fixture();
  for (const other of [{...b,participant_id:a.avatar_id},{...b,participant_id:a.participant_id},
      {...b,avatar_id:a.avatar_id},{...b,namespace_digest:a.namespace_digest}])
    assert.throws(()=>new NpcRoster([a,other]));
  b.owner.config.integration='live-owner';
  assert.throws(()=>new NpcRoster([a,b]),{code:'npc_owner_mismatch'});
  b.owner.config.integration='disposable-owner';
  b.owner.config.namespaceId=a.owner.config.namespaceId;
  assert.throws(()=>new NpcRoster([a,b]),{code:'npc_binding_ambiguous'});
});

test('no partial or stale result after namespace drift, ambiguity or withdrawal',async()=>{
  const {app,actors,check} = fixture(), owner=actors[1].owner;
  const page=await owner.discover(), ns=page.namespaces[0];
  await check();
  for (const namespaces of [[{...ns,digest:hash('changed')}],[ns,ns],[{...ns,owner_avatar_id:'sun'}],
      [{...ns,namespace_id:'wrong'}],[]]) {
    owner.discover=async()=>({...page,namespaces,next_after:'more'});
    await assert.rejects(check(),{code:namespaces.length?'npc_owner_mismatch':'npc_namespace_unresolved'});
    assert.equal(app.ownerBusy,false);
  }
  owner.discover=async()=>page;
  owner.identity=async()=>({...await actors[0].owner.identity('sun')});
  await assert.rejects(check(),{code:'npc_owner_mismatch'});
  owner.identity=async()=>{throw Object.assign(Error('private diagnostic'),{code:'private_code'});};
  await assert.rejects(check(),{code:'npc_owner_unavailable',message:'npc_owner_unavailable'});
});

test('owner reservation and shutdown prevent overlap and late reads',async()=>{
  const {app,actors,check,calls} = fixture();
  const gate=Promise.withResolvers();
  actors[0].owner.identity=()=>gate.promise;
  const pending=check();
  await assert.rejects(check(),{code:'owner_busy'});
  await app.npcRoster.close();
  gate.resolve({});
  await assert.rejects(pending,{code:'npc_roster_closed'});
  assert.equal(app.ownerBusy,false);
  assert.deepEqual(calls,[]);
});
