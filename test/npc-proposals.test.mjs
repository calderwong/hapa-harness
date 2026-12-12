import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,rmSync,readFileSync,writeFileSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {isAbsolute,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {Runtime} from '../src/runtime.mjs';
import {AvatarOwner} from '../src/avatar-owner.mjs';
import {participantViewCheck} from '../src/model-context.mjs';
import {NpcRecall,npcRole} from '../src/npc-recall.mjs';
import {loadNpcProposals} from '../src/npc-proposals.mjs';

function scratch(t,close) {
  const root=mkdtempSync(join(tmpdir(),'hapa-harness-npc-'));
  t.after(async()=>{
    try{await close?.();}finally{rmSync(root,{recursive:true,force:true});}
  });
  function save(name,value) {
    const path=join(root,name);
    writeFileSync(path,JSON.stringify(value),{mode:0o600});
    return path;
  }
  return {root,save,read:name=>JSON.parse(readFileSync(join(root,name),'utf8'))};
}
const grant={grant_id:'sun1',player_id:'player-1',speaker_id:'sun',listener_ids:['player-1'],role:'coach'};
const session={project_id:'hapa-versus',match_id:'encounter-1',session_epoch:9};
const scope={...session,...grant,seat:'A'};
const config={scope,purpose:'encounter-memory',retention:'until-revoked'};
test('no live or inherited proposal writer',t=>{
  const {save}=scratch(t);
  const writer=save('writer.json',{integration:'live-owner'});
  const path=save('config.json',{...config,writer,namespace_digest:'0'.repeat(64)});
  assert.throws(()=>loadNpcProposals(path,{},{use(){}}),{code:'npc_proposal_denied'});
});

const script=process.env.HAPA_AVATAR_MEMORY_SCRIPT;
test('explicit proposal, exact preview recovery, append, lost acknowledgment, scoped use and withdrawal',{
  timeout:60000,skip:!script&&'Set HAPA_AVATAR_MEMORY_SCRIPT to a reviewed avatar_memory.py'
},async t=>{
  assert(isAbsolute(script)&&script.endsWith('/avatar_memory.py')&&existsSync(script));
  let reader,rt,app;
  const {root,save,read}=scratch(t,async()=>{
    await close();await reader?.close();
    if(reader) assert.equal(reader.active,null);
  });
  const roles={sun1:npcRole(grant),sun2:'other-player',rain1:'other-avatar'};
  // One guarded child seeds scratch. All subsequent owner calls are serial,
  // bounded and headless. Identity is fictional, the Builder URL is never used.
  const {pins,records}=JSON.parse(execFileSync('/usr/bin/python3',
    ['-E','-s','-B',fileURLToPath(new URL('./npc-recall-fixture.py',import.meta.url)),root,script,'http://127.0.0.1:1/'],
    {env:{PATH:'/usr/bin:/bin',LANG:'en_US.UTF-8',HAPA_NPC_TEST_CHILD:'1'},shell:false,windowsHide:true,
      timeout:15000,killSignal:'SIGKILL',maxBuffer:65536,input:JSON.stringify({roles})}));
  const {builderUrl,builderOffset,...base}=read('sun.json');
  const access={...read('access-sun.json'),write_avatar_ids:['sun']};
  const writer=save('writer.json',{...base,accessFile:save('write-access.json',access)});
  const path=save('config.json',{...config,writer,namespace_digest:pins.sun});
  const grants=[{...grant,records:records.filter(x=>x.record_id==='sun-note-1')}];
  const host={schema:'hapa.npc-audience/v1',...session,seats:{A:'sun',B:'rain'},grants};
  reader=new AvatarOwner(join(root,'sun.json'));
  let revision='rev-1';
  const recall=new NpcRecall({current:()=>host,read:async({view})=>({
    identity:{avatar_id:'sun',identity_revision:revision},
    page:await reader.call('query',{namespace_id:'avatar:sun',after_sequence:0,limit:1,participant_view:view})
  })});
  async function close() {
    await app?.close();app=null;
    rt?.close();rt=null;
  }
  async function restart(fault) {
    await close();
    rt=new Runtime(join(root,'state'),{maxBytes:8*1024**2,fault});
    app=loadNpcProposals(path,rt,recall);
  }
  await restart();
  const draft={request_id:'draft',record_id:'sun-note-1',kind:'interpretation',text:'Fictional meeting was welcome'};
  const decision=({proposal_id,preview_digest},action,request_id=action)=>({proposal_id,preview_digest,request_id,action});
  await assert.rejects(app.preview({...draft,kind:'hard_canon'}));
  await assert.rejects(app.preview({...draft,record_id:'sun-note-2'}));
  await assert.rejects(app.preview({...draft,player_id:'player-2'}));
  const rejected=await app.preview({...draft,request_id:'preference',kind:'preference'});
  assert.equal(rejected.classification,'preference');
  assert.equal((await app.decide(decision(rejected,'reject'))).state,'rejected');
  await assert.rejects(app.decide(decision(rejected,'approve','late')));
  await assert.rejects(app.use(rejected.proposal_id,assert.fail));
  const direct={request_id:'direct',record_id:'sun-note-1',kind:'observation'};
  const original=await app.preview(direct);
  assert.equal(original.text,'Fictional meeting sun-note-1');
  const preview=await app.preview(draft);
  assert.equal(preview.classification,'generated_proposal');
  await assert.rejects(app.preview({...draft,text:'Changed meeting'}),{code:'request_conflict'});
  assert.equal((await reader.page()).owner_revision.sequence,6);
  const disconnect=name=>{if(name==='npc_proposal_after_append')throw Error('lost acknowledgment');};
  await restart(disconnect);
  const recovered={...draft,request_id:'recover'};
  host.grants=[];
  await assert.rejects(app.preview(recovered));
  await assert.rejects(app.decide(decision(preview,'approve')));
  host.grants=grants;
  revision='rev-2';
  await assert.rejects(app.preview(recovered),{code:'npc_proposal_stale'});
  revision='rev-1';
  assert.deepEqual(await app.preview(recovered),preview);
  const approve=decision(preview,'approve');
  await assert.rejects(app.decide({...approve,preview_digest:'0'.repeat(64)}));
  assert.equal((await app.decide(approve)).state,'outcome_unknown');
  await restart();
  assert.equal((await app.decide(approve)).state,'outcome_unknown');
  await assert.rejects(app.use(preview.proposal_id,assert.fail));
  const committed=await app.decide(decision(preview,'reconcile'));
  assert.equal(committed.state,'committed');
  assert.equal(committed.receipt.sequence,7);
  assert.deepEqual(await app.decide(approve),committed);
  const current=await reader.page(6,1);
  assert.equal(current.owner_revision.sequence,7);
  const memory=current.records[0];
  assert.equal(memory.classification,'generated_proposal');
  assert.deepEqual(memory.sources[0],preview.source.source);
  assert.equal(memory.sources[1].digest,preview.source.digest);
  assert.deepEqual(memory.for_principal_ids,[grant.player_id]);
  assert.deepEqual(memory.visibility.allowed_roles,[roles.sun1]);
  assert.deepEqual(memory.content.scope,scope);
  assert.equal(memory.content.retention,config.retention);
  assert.equal(memory.content.purpose,config.purpose);
  assert.equal(await app.use(preview.proposal_id,c=>c.text),draft.text);
  await assert.rejects(app.preview({...direct,request_id:'stale'}),{code:'npc_proposal_stale'});
  await assert.rejects(app.decide(decision(original,'approve','stale-approval')),{code:'npc_proposal_stale'});
  const view={mode:'participant',project_id:session.project_id,match_id:session.match_id,role:'coach'};
  const later=await reader.context('meeting',20,[],participantViewCheck(view));
  assert(!JSON.stringify(later).includes(draft.text));
  assert.throws(()=>participantViewCheck({...view,role:roles.sun1}),{code:'npc_audience_required'});
  host.grants=[];
  await assert.rejects(app.use(preview.proposal_id,assert.fail));
  await restart(disconnect);
  const revoke=decision(preview,'revoke');
  assert.equal((await app.decide(revoke)).state,'revocation_unknown');
  await restart();
  await assert.rejects(app.use(preview.proposal_id,assert.fail));
  const withdrawn=await app.decide(decision(preview,'reconcile','recover-revoke'));
  assert.equal(withdrawn.state,'revoked');
  assert.equal(withdrawn.revocation.sequence,8);
  host.grants=grants;
  await restart();
  assert.deepEqual(await app.decide(revoke),withdrawn);
  await assert.rejects(app.use(preview.proposal_id,assert.fail));
  assert.equal((await reader.page()).owner_revision.sequence,8);
  assert.equal(rt.j.pending(),0);
  assert(!JSON.stringify(rt.j.events(0,50)).includes(draft.text));
  save('write-access.json',{...access,write_avatar_ids:[]});
  await assert.rejects(app.status({proposal_id:preview.proposal_id}));
});
