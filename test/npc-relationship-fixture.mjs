import {execFileSync} from 'node:child_process';
import {readFileSync,writeFileSync} from 'node:fs';
import {dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {npcRole} from '../src/npc-recall.mjs';

// Only callable on an empty, owner-private test directory. The two guarded
// children run once in order, without a service, native model or child fan-out.
export function setupNpcRelationshipFixture(root,script,url) {
  const read=name=>JSON.parse(readFileSync(join(root,name),'utf8'));
  const save=(name,data)=>{
    const path=join(root,name);
    writeFileSync(path,JSON.stringify(data),{mode:0o600});
    return path;
  };
  const seed=(file,args=[],input='')=>JSON.parse(execFileSync('/usr/bin/python3',
    ['-E','-s','-B',fileURLToPath(new URL(file,import.meta.url)),root,script,...args],
    {env:{PATH:'/usr/bin:/bin',LANG:'en_US.UTF-8',HAPA_NPC_TEST_CHILD:'1'},shell:false,windowsHide:true,
      timeout:15000,killSignal:'SIGKILL',maxBuffer:65536,input}));
  const avatars=['sun','rain'];
  const grants=avatars.map((speaker_id,i)=>({grant_id:'grant-'+i,speaker_id,player_id:'player-1',
    listener_ids:[avatars[1-i]],role:'companion'}));
  const roles={sun1:npcRole(grants[0]),sun2:'other-player',rain1:npcRole(grants[1])};
  const {pins,records}=seed('./npc-recall-fixture.py',[url],JSON.stringify({roles}));
  const relationships=seed('./npc-perspective-fixture.py');
  const session={project_id:'hapa-versus',match_id:'encounter-1',session_epoch:4};
  const scope={...session,...grants[0],seat:'A'};
  const host={schema:'hapa.npc-audience/v1',...session,seats:{A:'sun',B:'rain'},
    grants:grants.map((grant,i)=>({...grant,records:records.filter(r=>r.record_id===grant.speaker_id+'-note-1'),
      perspective:{state_revision:'state-1',facts:[],dispositions:[],
        relationship:{...relationships[grant.speaker_id],target_avatar_id:avatars[1-i],projection:'reviewed-metrics/v1'}}}))};
  const npcConfig=save('roster.json',{audience_file:save('audience.json',host),actors:avatars.map(id=>({
    participant_id:id,avatar_id:id,owner_config:join(root,id+'.json'),namespace_digest:pins[id]
  }))});
  const {builderUrl,builderOffset,...base}=read('sun.json');
  const access={...read('access-sun.json'),write_avatar_ids:['sun']};
  const writer=save('writer.json',{...base,accessFile:save('write-access.json',access)});
  const npcProposalConfig=save('proposal.json',{writer,namespace_digest:pins.sun,
    purpose:'encounter-memory',retention:'until-revoked',scope});
  const builder=save('builder.json',{...base,script:join(dirname(script),'builder_memory.py'),
    accessFile:save('builder-access.json',access)});
  const npcRelationshipConfig=save('relationship.json',{writer:builder,proposal_config:npcProposalConfig,
    relationship_id:'sun-to-rain',target_avatar_id:'rain'});
  return {npcConfig,npcProposalConfig,npcRelationshipConfig,scope,host,avatars,pins,relationships,read,save};
}
