import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,readFileSync,writeFileSync,chmodSync,existsSync} from 'node:fs';
import {join,isAbsolute} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {createServer} from 'node:http';
import {execFileSync} from 'node:child_process';
import {npcRole} from '../src/npc-recall.mjs';
import {loadNpcRoster} from '../src/npc-roster.mjs';
import {GameParticipant} from '../src/game-participant.mjs';
import {startServer} from '../src/server.mjs';

const script=process.env.HAPA_AVATAR_MEMORY_SCRIPT;
test('two same-role players and a second speaker use exact Brain records. A spectator, rotation and revocation fail closed',{
  skip:!script && 'Set HAPA_AVATAR_MEMORY_SCRIPT to a reviewed avatar_memory.py'
},async t=>{
  assert(isAbsolute(script) && script.endsWith('/avatar_memory.py') && existsSync(script));
  const root=mkdtempSync(join(tmpdir(),'hapa-harness-npc-'));
  function save(name,data){
    const path=join(root,name);
    writeFileSync(path,JSON.stringify(data),{mode:0o600});
    return path;
  }
  const actors=['sun','rain'];
  let nextBuilder,roster,app;
  const builder=createServer((req,res)=>{
    const u=new URL(req.url,'http://fixture.invalid');
    const i=Number(u.searchParams.get('offset'));
    if(req.method!=='GET'||u.pathname!=='/api/avatars'||u.searchParams.get('mode')!=='index'||
       u.searchParams.get('limit')!=='1'||!actors[i])return res.writeHead(400).end();
    const hook=nextBuilder;nextBuilder=null;hook?.();
    res.end(JSON.stringify({schemaVersion:'hapa.avatar-index.v1',avatars:[
      {id:actors[i],primaryName:'private display',updatedAt:'revision-'+i}
    ]}));
  });
  t.after(async()=>{
    try{await app?.close();await roster?.close();}finally{
      if(builder.listening)await new Promise(resolve=>builder.close(resolve));
      rmSync(root,{recursive:true,force:true});
    }
  });
  await new Promise((resolve,reject)=>builder.once('error',reject).listen(0,'127.0.0.1',resolve));
  const url='http://127.0.0.1:'+builder.address().port+'/';
  const grant=(grant_id,speaker_id,player_id)=>({grant_id,speaker_id,player_id,listener_ids:[player_id],role:'coach'});
  const grants=[grant('sun1','sun','player-1'),grant('sun2','sun','player-2'),grant('rain1','rain','player-1')];
  const roles=Object.fromEntries(grants.map(g=>[g.grant_id,npcRole(g)]));
  const {pins,records}=JSON.parse(execFileSync('/usr/bin/python3',
    ['-E','-s','-B',fileURLToPath(new URL('./npc-recall-fixture.py',import.meta.url)),root,script,url],
    {env:{PATH:'/usr/bin:/bin',LANG:'en_US.UTF-8',HAPA_NPC_TEST_CHILD:'1'},shell:false,windowsHide:true,
      timeout:15000,killSignal:'SIGKILL',maxBuffer:65536,input:JSON.stringify({roles})}));
  assert.equal(records.length,7);
  const session={project_id:'hapa-versus',match_id:'encounter-1',session_epoch:9};
  const refs=grants.map(g=>({...g,...session,seat:g.speaker_id==='sun'?'A':'B'}));
  // Deliberately over-select the test candidates. Even an exact pinned digest
  // cannot override the record's principal, role, classification or lineage.
  const host={schema:'hapa.npc-audience/v1',...session,seats:{A:'sun',B:'rain'},grants:
    grants.map(g=>({...g,records:records.filter(r=>r.record_id.startsWith('rain-')===(g.speaker_id==='rain'))}))};
  const audience_file=save('audience.json',host);
  const npcConfig=save('roster.json',{audience_file,actors:actors.map(id=>({
    participant_id:id,avatar_id:id,owner_config:join(root,id+'.json'),namespace_digest:pins[id]
  }))});
  const gameConfig=save('game.json',{provider:{kind:'openai-compatible',url,model:'fictional',max_tokens:64},avatars:actors});
  roster=loadNpcRoster(npcConfig);
  const game=new GameParticipant(gameConfig,{j:{}});
  const recall=roster.recallFor(game);
  const read=ref=>recall.use(ref,c=>c.records.map(r=>[r.record_id,r.text,r.source.id]));
  for(const [i,id] of ['sun-note-1','sun-note-2','rain-note-1'].entries())
    assert.deepEqual(await read(refs[i]),[[id,'Fictional meeting '+id,'event-'+id]]);
  await assert.rejects(read({...refs[0],player_id:'player-2'}),{code:'npc_audience_denied'});
  await assert.rejects(read({...refs[0],listener_ids:['spectator']}),{code:'npc_audience_denied'});
  const rotated={...host,seats:{A:'rain',B:'sun'},session_epoch:10};
  nextBuilder=()=>save('audience.json',rotated);
  await assert.rejects(read(refs[0]),{code:'npc_audience_changed'});
  await assert.rejects(read(refs[0]),{code:'npc_audience_changed'});
  const next={...refs[0],seat:'B',session_epoch:10};
  const access=JSON.parse(readFileSync(join(root,'access-sun.json'),'utf8'));
  await assert.rejects(recall.use(next,({records})=>{
    assert.equal(records[0].record_id,'sun-note-1');
    save('access-sun.json',{...access,excluded_record_ids:['sun-note-1']});
    return 'must not escape';
  }),{code:'npc_audience_changed'});
  assert.deepEqual(await read(next),[]);
  chmodSync(audience_file,0o644);
  await assert.rejects(read(next),{code:'npc_audience_denied'});
  chmodSync(audience_file,0o600);
  await roster.close();
  const state=join(root,'state');
  app=await startServer({root:state,interval:60000,gameConfig,npcConfig});
  const headers={Authorization:'Bearer '+readFileSync(join(state,'operator.token'),'utf8')};
  const check=body=>fetch(app.url+'/v1/harness/npc-recall-check',{method:'POST',body:JSON.stringify(body),
    redirect:'error',headers,signal:AbortSignal.timeout(15000)});
  const receipt=await check({grant_id:'sun2',session_epoch:10});
  assert.equal(receipt.status,200);
  assert.deepEqual(await receipt.json(),{schema:'hapa.npc-recall-check/v1',status:'withheld_or_unresolved',
    admitted_observations:1,inference:false,body_disclosure:false});
  assert.equal((await check(next)).status,400);
  assert.equal((await check({grant_id:'spectator',session_epoch:10})).status,403);
  assert.equal(app.rt.j.all('game-request').length,0);
  assert.equal(app.rt.j.all('mount').length,0);
  await app.close();
  assert(!existsSync(join(state,'supervisor.lock')));
});
