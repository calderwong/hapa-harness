import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {Runtime} from '../src/runtime.mjs';
import {GameRequests} from '../src/game-requests.mjs';
import {NpcDialogue} from '../src/npc-dialogue.mjs';
import {NpcPerspective} from '../src/npc-perspective.mjs';
import {NpcRecall} from '../src/npc-recall.mjs';
import {hash} from '../src/contract.mjs';

const answer=(body,extra={})=>Response.json({choices:[{finish_reason:'stop',message:{
  role:'assistant',content:JSON.stringify(body),...extra}}]});
const request={request_id:'start',session_epoch:2,deadline_ms:5000,grant_ids:['a','b'],text:'How is the trail?'};
function fixture(t){
  const dir=mkdtempSync(join(tmpdir(),'hapa-harness-npc-'));
  let rt=new Runtime(dir);
  t.after(()=>{rt.close();rmSync(dir,{force:true,recursive:true});});
  const grant=(grant_id,speaker_id,listener_ids)=>({grant_id,player_id:'p',speaker_id,listener_ids,
    role:'companion',records:[],perspective:{facts:[{id:'fact',text:'only-'+speaker_id}],state_revision:'r1',dispositions:[]}});
  const host={schema:'hapa.npc-audience/v1',project_id:'demo',match_id:'m',session_epoch:2,
    seats:{A:'sun',B:'rain'},grants:[grant('a','sun',['p','rain']),grant('b','rain',['p','sun']),
      grant('x','sun',['rain']),grant('y','rain',['sun']),grant('solo','sun',['p'])]};
  const version={sun:1,rain:1};
  const recall=new NpcRecall({current:()=>structuredClone(host),read:async({scope:{speaker_id:id}})=>{
    if (id==='rain') game.beforeRain?.();
    return {identity:{avatar_id:id,participant_id:id,identity_revision:'v'+version[id]},page:null};
  }});
  const calls=[];
  const game={requests:new GameRequests(rt),active:new Map(),
    providerFor:id=>({digest:hash(id),p:{url:'http://127.0.0.1:1/',model:id,max_tokens:128,kind:'openai-compatible'}}),
    fetch:async (_,options)=>{
      const {messages,model}=JSON.parse(options.body);
      assert.equal(options.redirect,'error');
      const packet=JSON.parse(messages[1].content);
      calls.push({model,packet});
      if (game.onSend) return game.onSend({messages,signal:options.signal});
      return answer({text:'reply-'+model,citations:[]},{reasoning_content:'secret-thought'});
    }};
  return {host,game,calls,version,restart(){rt.close();rt=new Runtime(dir);game.requests=new GameRequests(rt);},
    dialogue:new NpcDialogue(new NpcPerspective({game,recall}))};
}

test('player can join a group, one actor alone, or leave two NPCs to talk privately',async t=>{
  const {dialogue,game,calls}=fixture(t);
  const result=await dialogue.run({...request,grant_ids:['a','b','a','b']});
  assert.equal(result.outcome,'completed');
  assert.equal(result.lines.length,4);
  assert.deepEqual(result.lines[0],{speaker_id:'sun',listener_ids:['p','rain'],text:'reply-sun'});
  assert.deepEqual(calls.map(c=>c.packet.incoming),[{from:'p',text:request.text},{from:'sun',text:'reply-sun'},
    {from:'rain',text:'reply-rain'},{from:'sun',text:'reply-sun'}]);
  for (const {model,packet} of calls){
    assert.deepEqual(packet.visible_facts,[{id:'fact',text:'only-'+model}]);
    assert(!JSON.stringify(packet).includes('secret-thought'));
  }
  const privateRequest={...request,request_id:'two',grant_ids:['x','y']};
  delete privateRequest.text;
  assert.deepEqual(await dialogue.run(privateRequest),{outcome:'completed',completed_turns:2,lines:[]});
  assert.equal(calls[4].packet.incoming,null);
  assert.deepEqual(calls[5].packet.incoming,{from:'sun',text:'reply-sun'});
  assert.equal((await dialogue.run({...request,request_id:'direct',grant_ids:['solo']})).lines.length,1);
  const j=game.requests.j;
  assert.doesNotMatch(JSON.stringify([j.events(),j.all('game-request')]),/How is|reply-sun|secret-thought|only-sun/);
  assert.equal(j.pending(),0);
});

test('no grant widening, silent role swap, direct player injection, turn or deadline bypass',async t=>{
  const {dialogue,host,calls}=fixture(t);
  host.grants.push({...host.grants[0],grant_id:'other',role:'coach'});
  for (const patch of [{grant_ids:['a','b','a','b','a']},{grant_ids:[]},{grant_ids:['x','b'],text:undefined},
    {grant_ids:['a','b','other']},{grant_ids:['a','a']},{grant_ids:['x','y']},{grant_ids:['solo','b']},
    {deadline_ms:60001},{session_epoch:1},{speaker_id:'rain'},{text:'界'.repeat(667)}])
    await assert.rejects(dialogue.run({...request,...patch}));
  host.grants[1].perspective.state_revision='r2';
  await assert.rejects(dialogue.run(request),{code:'npc_dialogue_changed'});
  assert.equal(calls.length,0);
});

test('state, identity, role or audience drift prevents further dispatch or disclosure',async t=>{
  const {dialogue,host,calls,game,version}=fixture(t);
  const original=structuredClone(host);
  for (const [i,mutate] of [
    ()=>host.grants[0].perspective.state_revision='r2',
    ()=>host.grants[0].listener_ids=['rain'],
    ()=>host.grants[1].role='coach',
    ()=>host.session_epoch++,
    ()=>{game.beforeRain=()=>version.sun++;},
  ].entries()) {
    game.onSend=()=>{mutate();return answer({text:'late',citations:[]});};
    const r=await dialogue.run({...request,request_id:'drift-'+i});
    assert.equal(r.outcome,'held');
    assert.deepEqual(r.lines,[]);
    assert.equal(calls.length,i+1);
    Object.assign(host,structuredClone(original));
  }
});

test('no tool request, raw prompt, claim of an action, truncated output or redirectable provider can relay',async t=>{
  const {dialogue,game,calls}=fixture(t);
  for (const [i,out] of [
    ()=>answer({text:'ok',citations:[]},{tool_calls:[{}]}),
    ({messages})=>answer({text:messages[1].content,citations:[]}),
    ()=>answer({text:'ok',citations:[],move:'forged'}),
    ()=>Response.json({choices:[{finish_reason:'length',message:{role:'assistant',content:'{}'}}]}),
    ()=>answer({text:'ok',citations:['M1']}),
  ].entries()) {
    game.onSend=out;
    assert.equal((await dialogue.run({...request,request_id:'bad-'+i})).outcome,'held');
    assert.equal(calls.length,i+1);
  }
  game.providerFor=()=>({digest:hash('bad'),p:{model:'fake',kind:'openai-compatible',url:'https://invalid.example'}});
  assert.equal((await dialogue.run(request)).outcome,'held');
  assert.equal(calls.length,5);
});

test('interrupt, stop and lost client fence late completions, even when the transport ignores abort',async t=>{
  const {dialogue,calls,game}=fixture(t);
  for(const reason of ['interrupted','stopped','disconnect']){
    const started=Promise.withResolvers(),end=Promise.withResolvers(),client=new AbortController();
    game.onSend=({signal})=>{started.resolve(signal);return end.promise;};
    const running=dialogue.run({...request,request_id:reason},{signal:client.signal});
    const signal=await started.promise;
    if(reason==='disconnect') client.abort();
    else assert.deepEqual(dialogue.stop({request_id:reason,reason}),{outcome:reason});
    assert.equal(signal.aborted,true);
    end.resolve(answer({text:'late',citations:[]}));
    assert.deepEqual(await running,{outcome:reason==='disconnect'?'stopped':reason,completed_turns:0,lines:[]});
    assert.equal(game.active.size,0);
  }
  assert.equal(calls.length,3);
});

test('one budget covers the entire exchange and never returns a partial transcript',async t=>{
  const {dialogue,calls,game}=fixture(t);
  game.onSend=({signal})=>calls.length===1?answer({text:'hi',citations:[]}):
    new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(signal.reason),{once:true}));
  assert.deepEqual(await dialogue.run({...request,deadline_ms:1000,grant_ids:['a','b','a']}),
    {outcome:'deadline',completed_turns:1,lines:[]});
  assert.equal(calls.length,2);
});

test('durable admission fences an overtaken start, duplicates and changed payloads after restart',async t=>{
  const {dialogue,calls,restart}=fixture(t);
  dialogue.stop({request_id:'stopped-before-start',reason:'stopped'});
  assert.equal((await dialogue.run(request)).outcome,'completed');
  restart();
  await assert.rejects(dialogue.run({...request,request_id:'stopped-before-start'}),{code:'request_conflict'});
  await assert.rejects(dialogue.run(request),{code:'npc_dialogue_duplicate'});
  await assert.rejects(dialogue.run({...request,text:'different'}),{code:'request_conflict'});
  assert.equal(calls.length,2);
});
