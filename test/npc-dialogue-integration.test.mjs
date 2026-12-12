import test from 'node:test';
import assert from 'node:assert/strict';
import {npcSupervisor} from './npc-supervisor-fixture.mjs';

const script=process.env.HAPA_AVATAR_MEMORY_SCRIPT;
test('two private seats, authenticated player, interruption and state change through the supervisor',{
  skip:!script&&'Explicit fixture owner module required',timeout:55000
},async t=>{
  let mode='reply',started;
  const f=await npcSupervisor(t,script,{dialogue:true,respond:async (packet,res)=>{
    if(mode==='pause'){
      started.resolve();
      await new Promise(resolve=>res.once('close',resolve));
    }
    if(mode==='advance'){
      f.host.grants[0].perspective.state_revision='new-position';
      f.save('audience.json',f.host);
    }
    return {text:packet.speaker==='sun'?'Meet me at the gate.':'I will be there.',
      citations:packet.memories.length?['M1']:[]};
  }});
  const {api,cli,host,packets,responses}=f;
  const path='/v1/harness/npc-dialogue';
  const input={request_id:'private',grant_ids:['grant-0','grant-1'],session_epoch:4,deadline_ms:20000};
  assert.equal(JSON.parse(await f.get('/capabilities')).npc_relationships.configured,false);
  assert.deepEqual(await cli('npc-dialogue',input),{outcome:'completed',completed_turns:2,lines:[]});
  assert.deepEqual(packets.map(p=>p.model),['one','two']);
  assert.deepEqual(packets.map(p=>p.packet.relationship.trust),[6,-2]);
  assert.deepEqual(packets.map(p=>p.packet.memories[0].text),['Fictional meeting sun-note-1','Fictional meeting rain-note-1']);
  assert.equal(packets[0].packet.incoming,null);
  assert.deepEqual(packets[1].packet.incoming,{from:'sun',text:'Meet me at the gate.'});
  assert.doesNotMatch(JSON.stringify(packets[1]),/sun-note|PRIVATE_|owner_config|hidden-note/);
  await api(path,input,409);
  await api(path,{...input,request_id:'forged',text:'Join'},403);
  const field=await f.panel('Dialogue','dialogue');
  const edit=(k,v)=>{field(k).value=v;field(k).oninput();};
  edit('epoch','4');edit('grants','grant-0, grant-1');
  mode='pause';started=Promise.withResolvers();
  const exchange=field('start').onclick();
  await Promise.race([started.promise,exchange.then(()=>assert.fail('Missing inference'))]);
  edit('text','Can I join?');
  await field('interrupt').onclick();
  await exchange;
  assert.match(field('status').textContent,/Interrupted/);
  assert.equal(field('text').value,'Can I join?');
  assert.equal(packets.length,3);
  assert(responses.some(r=>r.outcome==='interrupted'&&r.completed_turns===0));
  // A new audience needs fresh grants. No observation was approved for it.
  for (const grant of host.grants) {
    grant.listener_ids.push('player-1');grant.listener_ids.sort();
    grant.grant_id+='-group';grant.records=[];delete grant.perspective.relationship;
  }
  host.session_epoch++;
  f.save('audience.json',host);
  mode='reply';
  edit('epoch','5');edit('grants','grant-0-group,grant-1-group');
  await field('start').onclick();
  assert.match(field('lines').textContent,/sun → player-1, rain\nMeet me at the gate\.\n\nrain → player-1, sun\nI will be there\./);
  assert.deepEqual(packets[3].packet.incoming,{from:'player-1',text:'Can I join?'});
  assert.deepEqual(packets[4].packet.memories,[]);
  assert.equal(packets[4].packet.relationship.status,'unknown');
  mode='advance';
  await field('start').onclick();
  assert.equal(packets.length,6);
  assert.equal(field('lines').textContent,'');
  assert.equal(responses.at(-1).outcome,'held');
  assert.equal(f.journal().pending(),0);
  assert.doesNotMatch(JSON.stringify(f.journal().events()),/Fictional meeting|Meet me|Can I join|PRIVATE_|player-1/);
});
