import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,writeFileSync,readFileSync,symlinkSync,mkdirSync,readdirSync} from 'node:fs';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {runInNewContext} from 'node:vm';
import {randomUUID} from 'node:crypto';
import {join,isAbsolute} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {createServer} from 'node:http';
import {execFileSync} from 'node:child_process';
import {npcRole} from '../src/npc-recall.mjs';
import {loadNpcRoster} from '../src/npc-roster.mjs';
import {GameParticipant} from '../src/game-participant.mjs';
import {NpcPerspective} from '../src/npc-perspective.mjs';
import {startServer} from '../src/server.mjs';

const script=process.env.HAPA_AVATAR_MEMORY_SCRIPT;
test('an isolated review cannot follow a linked journal root',async t=>{
  const root=mkdtempSync(join(tmpdir(),'hapa-harness-npc-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const other=join(root,'untouched');
  mkdirSync(other,{mode:0o700});
  symlinkSync(other,join(root,'state'));
  await assert.rejects(startServer({root:join(root,'state'),npcProposalConfig:join(root,'binding.json')}),
    {code:'npc_proposal_isolated_fixture_required'});
  assert.deepEqual(readdirSync(other),[]);
});
test('speaker-specific memories, game observations and reviewed Builder metrics survive a provider swap',{
  skip:!script && 'Set HAPA_AVATAR_MEMORY_SCRIPT to an approved owner module'
},async t=>{
  assert(isAbsolute(script)&&script.endsWith('/avatar_memory.py'));
  const root=mkdtempSync(join(tmpdir(),'hapa-harness-npc-'));
  const save=(name,data)=>{
    const path=join(root,name);
    writeFileSync(path,JSON.stringify(data),{mode:0o600});
    return path;
  };
  const avatars=['sun','rain'];
  const builder=createServer((req,res)=>{
    const u=new URL(req.url,'http://invalid.example');
    const id=avatars[Number(u.searchParams.get('offset'))];
    if(req.method!=='GET'||u.pathname!=='/api/avatars'||u.searchParams.get('mode')!=='index'||
       u.searchParams.get('limit')!=='1'||!id)return res.writeHead(400).end();
    res.end(JSON.stringify({schemaVersion:'hapa.avatar-index.v1',avatars:[{id,primaryName:'PRIVATE_NAME_CANARY',updatedAt:'v1'}]}));
  });
  let roster,app;
  t.after(async()=>{
    try{await app?.close();await roster?.close();}finally{
      if(builder.listening)await new Promise(resolve=>builder.close(resolve));
      rmSync(root,{recursive:true,force:true});
    }
  });
  await new Promise((resolve,reject)=>builder.once('error',reject).listen(0,'127.0.0.1',resolve));
  const url='http://127.0.0.1:'+builder.address().port+'/';
  const seed=(file,args=[],input='')=>JSON.parse(execFileSync('/usr/bin/python3',
    ['-E','-s','-B',fileURLToPath(new URL(file,import.meta.url)),root,script,...args],
    {env:{PATH:'/usr/bin:/bin',LANG:'en_US.UTF-8',HAPA_NPC_TEST_CHILD:'1'},shell:false,windowsHide:true,
      timeout:15000,killSignal:'SIGKILL',maxBuffer:65536,input}));
  const refs=avatars.map((speaker_id,i)=>({grant_id:'grant-'+i,player_id:'player-1',speaker_id,
    listener_ids:[avatars[1-i]],role:'companion'}));
  const roles={sun1:npcRole(refs[0]),sun2:'other-player-role',rain1:npcRole(refs[1])};
  const {pins,records}=seed('./npc-recall-fixture.py',[url],JSON.stringify({roles}));
  const relationships=seed('./npc-perspective-fixture.py');
  const base={project_id:'hapa-versus',match_id:'encounter-1',session_epoch:4};
  const scope=i=>({...structuredClone(refs[i]),...base,seat:i?'B':'A'});
  const host={...base,schema:'hapa.npc-audience/v1',seats:{A:'sun',B:'rain'},
    grants:refs.map((g,i)=>({...g,records:records.filter(r=>r.record_id===g.speaker_id+'-note-1'),
      perspective:{state_revision:'state-5',facts:[{id:'own-fact',text:i?'Lake is visible':'Gate is visible'}],
        dispositions:[],relationship:{...relationships[g.speaker_id],target_avatar_id:avatars[1-i],
          projection:'reviewed-metrics/v1'}}}))};
  const audience_file=save('audience.json',host);
  const npcConfig=save('roster.json',{audience_file,actors:avatars.map(id=>({
    participant_id:id,avatar_id:id,owner_config:join(root,id+'.json'),namespace_digest:pins[id]}))});
  const provider={kind:'openai-compatible',url,model:'model-one',max_tokens:64};
  const gameConfig=save('game.json',{provider,providers:{alternate:{...provider,model:'model-two'}},
    participant_providers:{sun:'default'},avatars});
  roster=loadNpcRoster(npcConfig);
  const game=new GameParticipant(gameConfig,{j:{}},{fetchImpl:assert.fail});
  const perspective=new NpcPerspective({game,recall:roster.recallFor(game)});
  async function speak(i,model){
    const result=await perspective.speak(scope(i),{from:avatars[1-i],text:'What do you remember?'},
      ({provider,messages})=>{
        assert.equal(provider.p.model,model);
        const packet=JSON.parse(messages[1].content);
        assert.equal(packet.speaker,avatars[i]);
        assert.equal(packet.relationship.trust,i?-2:6);
        assert.equal(packet.relationship.target_avatar_id,avatars[1-i]);
        assert.equal(packet.visible_facts[0].text,i?'Lake is visible':'Gate is visible');
        assert.deepEqual(packet.memories,[{ref:'M1',text:'Fictional meeting '+avatars[i]+'-note-1'}]);
        assert.doesNotMatch(JSON.stringify(messages),/PRIVATE_|other-player|owner_config|file:|misaddressed|trust_domain|\.db/);
        return {text:i?'I remember the lake.':'I remember the gate.',citations:['M1']};
      });
    assert.deepEqual(result.delivery,{speaker_id:avatars[i],listener_ids:[avatars[1-i]],text:i?'I remember the lake.':'I remember the gate.'});
    assert.equal(result.receipt.sources[0].source.id,'event-'+avatars[i]+'-note-1');
    return result.receipt;
  }
  const first=await speak(0,'model-one');
  const other=await speak(1,'model-one');
  assert.notDeepEqual(first.sources,other.sources);
  game.config.participant_providers.sun='alternate';
  const second=await speak(0,'model-two');
  assert.equal(first.view_digest,second.view_digest);
  assert.deepEqual(first.sources,second.sources);
  assert.notEqual(first.provider_digest,second.provider_digest);
  await assert.rejects(perspective.speak(scope(0),{from:'rain',text:'Hello'},()=>{
    host.grants[0].perspective.state_revision='state-6';save('audience.json',host);
    return {text:'Too late',citations:[]};
  }),{code:'npc_audience_changed'});
  await roster.close();
  // Separate, disposable proposal binding. No reader inherits a write grant.
  const read=name=>JSON.parse(readFileSync(join(root,name),'utf8'));
  const {builderUrl,builderOffset,...reader}=read('sun.json');
  const writer=save('writer.json',{...reader,accessFile:save('write-access.json',{
    ...read('access-sun.json'),write_avatar_ids:['sun']
  })});
  const npcProposalConfig=save('proposal.json',{writer,namespace_digest:pins.sun,
    purpose:'encounter-memory',retention:'until-revoked',scope:scope(0)});
  const supervisor={root:join(root,'state'),interval:60000,gameConfig,npcConfig,npcProposalConfig};
  await assert.rejects(startServer({...supervisor,root:join(root,'other')}),{code:'npc_proposal_isolated_fixture_required'});
  app=await startServer(supervisor);
  const session=await fetch(app.url+'/session',{method:'POST',headers:{Origin:app.url,'Sec-Fetch-Site':'same-origin','X-Hapa-Intent':'first-party'}});
  const headers={Origin:app.url,'Sec-Fetch-Site':'same-origin','X-Hapa-Intent':'first-party',Cookie:session.headers.get('set-cookie').split(';')[0]};
  const res=await fetch(app.url+'/v1/harness/npc-perspective-check',{method:'POST',headers,body:JSON.stringify({grant_id:'grant-0',session_epoch:4})});
  assert.equal(res.status,200);
  assert.deepEqual(await res.json(),{schema:'hapa.npc-perspective-check/v1',avatar_id:'sun',identity_revision:'v1',
    state_revision:'state-6',visible_facts:1,relationship:'perspective',dispositions:['observed'],inference:false,body_disclosure:false});
  const js=await (await fetch(app.url+'/app.js')).text();
  const html=await (await fetch(app.url+'/')).text();
  const nodes={};
  for(const [,id] of html.matchAll(/id="(npc-proposal[^"]+)"/g)) nodes['#'+id]={value:'',hidden:true};
  const responses=[];
  const api=async(path,input)=>{
    const response=await fetch(app.url+path,{method:'POST',headers,body:JSON.stringify(input),redirect:'error',signal:AbortSignal.timeout(15000)});
    assert.equal(response.status,200);
    const body=await response.json();
    responses.push(body);
    return body;
  };
  const configure=runInNewContext(js.slice(js.indexOf('function bindNpcProposals('),js.indexOf('const showNpcProposals='))+
    'bindNpcProposals()',{$:key=>nodes[key],crypto:{randomUUID},api},{timeout:500});
  const cap=await (await fetch(app.url+'/capabilities',{headers})).json();
  assert.equal(cap.npc_proposals.configured,true);
  configure(cap);
  const field=k=>nodes['#npc-proposal-'+k];
  field('record').value='sun-note-1';
  field('record').oninput();
  await field('preview').onclick();
  assert.equal(field('body').textContent,'Fictional meeting sun-note-1');
  assert.equal(field('approve').disabled,false);
  await field('approve').onclick();
  assert.equal(responses[1].state,'committed');
  assert.equal(field('body').textContent,'');
  const {stdout}=await promisify(execFile)(process.execPath,[fileURLToPath(new URL('../src/cli.mjs',import.meta.url)),
    'npc-proposal-status',JSON.stringify({proposal_id:field('id').value})],
    {env:{HAPA_HARNESS_STATE:supervisor.root},shell:false,timeout:5000,killSignal:'SIGKILL',maxBuffer:65536});
  assert.deepEqual(JSON.parse(stdout),responses[1]);
  assert(!stdout.includes('Fictional meeting'));
  await field('revoke').onclick();
  assert.equal(responses[2].state,'revoked');
  assert.equal(app.rt.j.pending(),0);
  assert(!JSON.stringify(app.rt.j.events()).includes('Fictional meeting'));
});
