import test from 'node:test';
import assert from 'node:assert/strict';
import {NpcGame} from '../src/npc-game.mjs';
import {hash} from '../src/contract.mjs';

const stale={code:'npc_position_changed'};
const ticket=({request_id,preview_digest})=>({request_id,preview_digest});
const question={grant_ids:['guide'],text:'Which gate leads to the harbor?'};

// An original text adventure. Only this host knows how gates map to rooms.
function courtyard(enabled=true) {
  const state={
    scope:{grant_id:'guide',session_epoch:3,project_id:'tidewalk',match_id:'journey-4',
      seat:'A',player_id:'guest',speaker_id:'finch',listener_ids:['guest'],role:'companion'},
    identity_revision:'finch-7',controller_revision:'guide-1',state_revision:'sha256:'+hash('court'),
    tick:1,phase_id:'depart',view:{room:'courtyard'},
    decisions:[{id:'gate',subject:'Choose a gate',options:[
      {key:'blue',text:'Open the blue gate'},{key:'gold',text:'Open the gold gate'}]}]
  };
  const exits={blue:'harbor',gold:'orchard'};
  const binding={schema:'hapa.npc-position/v1',audience_digest:hash('guest'),authority_digest:hash('current'),
    position_digest:hash({scope:state.scope,identity_revision:state.identity_revision,state_revision:state.state_revision})};
  const calls=[],effects=[];
  const host={
    current:()=>state,
    prepare:choices=>{
      assert.equal(choices.length,1);
      assert.equal(choices[0].decision,'gate');
      const room=exits[choices[0].option];
      return room?{room}:null;
    },
    apply(plan,proof){
      assert.equal(proof.plan_digest,hash(plan));
      effects.push(plan);
      state.view=plan;
      state.tick++;
      state.state_revision='sha256:'+hash(plan);
      state.decisions=[];
      return {...proof,result_digest:hash({room:plan.room,tick:state.tick})};
    }
  };
  function execute(operation,input) {
    calls.push({operation,input:structuredClone(input)});
    switch(operation) {
      case 'npc-position-check':
        assert.deepEqual(input,{grant_id:'guide',session_epoch:3,position_digest:binding.position_digest});
        return structuredClone(binding);
      case 'npc-dialogue': return {outcome:'completed',completed_turns:1,
        lines:[{speaker_id:'finch',listener_ids:['guest'],text:'Try blue.'}]};
      case 'npc-dialogue-stop': return {outcome:input.reason};
      case 'game-decision-cancel': return {request_id:input.request_id,cancelled:true};
      case 'game-decision': {
        const {request_id,match_id,session_epoch,seat,tick,kind,avatar_id,input_hash,decision_state_hash}=input.request.ref;
        const proposal={choices:[{decision:'gate',option:'blue'}],remark:'I already opened the gold gate.'};
        return {proposal,receipt:{schema:'hapa.game-decision-receipt/v1',request_id,match_id,session_epoch,seat,
          tick,kind,avatar_id,input_hash,decision_state_hash,request_digest:hash(input),model_requests:1,
          outcome:'proposal',output_hash:hash(JSON.stringify(proposal)),deadline_ms:input.deadline_ms}};
      }
      default: assert.fail('Unexpected Harness operation '+operation);
    }
  }
  return {game:new NpcGame({enabled,host,execute}),host,state,exits,binding,calls,effects,execute};
}

test('courtyard observes, asks the guide and confirms exactly the option shown once',async()=>{
  const {game,state,binding,calls,effects}=courtyard();
  const {tick,phase_id,state_revision,view,decisions}=state;
  assert.deepEqual(await game.observe(),{state:'observed',tick,phase_id,state_revision,view,decisions});
  const reply=await game.talk(question);
  assert.equal(reply.lines[0].text,'Try blue.');
  const dialogue=calls.find(c=>c.operation==='npc-dialogue').input;
  assert.deepEqual(dialogue,{...question,request_id:dialogue.request_id,session_epoch:3,binding,
    deadline_ms:dialogue.deadline_ms});
  const preview=await game.propose();
  const {request}=calls.find(c=>c.operation==='game-decision').input;
  assert.deepEqual(request,{schema:'hapa.versus.decision-request/v1',ref:{
    request_id:preview.request_id,match_id:'journey-4',seat:'A',session_epoch:3,avatar_id:'finch',
    avatar_identity_revision:'finch-7',controller_binding_revision:'guide-1',phase_id,tick,kind:'plan',
    choice_id:null,input_hash:hash({view,decisions}),decision_state_hash:hash('court')},view,decisions});
  const explanation=[{decision:'gate',subject:'Choose a gate',option:'blue',description:'Open the blue gate'}];
  assert.equal(preview.state,'pending_confirmation');
  assert.deepEqual(preview.explanation,explanation);
  assert.equal(JSON.stringify(preview).includes('already opened'),false);
  assert.deepEqual(effects,[]);
  preview.explanation[0].option='gold';
  const proof=ticket(preview);
  const first=game.confirm(proof);
  await assert.rejects(game.confirm(proof),stale);
  assert.deepEqual(await first,{schema:'hapa.npc-game-result/v1',state:'confirmed',...proof,
    plan_digest:hash({room:'harbor'}),result_digest:hash({room:'harbor',tick:2}),seat:'A',state_revision,explanation});
  await assert.rejects(game.confirm(proof),stale);
  assert.deepEqual(effects,[{room:'harbor'}]);
  assert.deepEqual(await game.propose(),{state:'no_options'});
  assert.equal(calls.filter(c=>c.operation==='game-decision').length,1);
});

test('receipt mismatch and invented options cannot reach the host planner',async()=>{
  for (const tamper of [
    r=>r.receipt.request_digest=hash('other'),r=>r.receipt.avatar_id='other',
    r=>r.receipt.model_requests=2,r=>r.proposal.choices[0].option='secret'
  ]) {
    const {game,execute,host}=courtyard();
    game.execute=(op,input)=>{
      const result=execute(op,input);
      if (op==='game-decision') tamper(result);
      return result;
    };
    host.prepare=()=>assert.fail('Invalid proposal reached planner');
    await assert.rejects(game.propose(),{code:'npc_choice_invalid'});
  }
});

test('changed authority, position, option wording or host plan invalidates confirmation',async()=>{
  for (const change of [
    f=>f.binding.authority_digest=hash('revoked'),f=>f.binding.audience_digest=hash('new audience'),
    f=>f.state.scope.session_epoch++,f=>f.state.identity_revision='finch-8',f=>f.state.controller_revision='guide-2',
    f=>f.state.decisions[0].options.shift(),f=>f.state.decisions[0].options[0].text='Stay here',
    f=>f.exits.blue='orchard'
  ]) {
    const f=courtyard(),proof=ticket(await f.game.propose());
    change(f);
    await assert.rejects(f.game.confirm(proof),stale);
    assert.deepEqual(f.effects,[]);
  }
});

test('forged tickets cannot move the player and an unacknowledged effect cannot replay',async()=>{
  const {game,host,effects}=courtyard(),proof=ticket(await game.propose());
  await assert.rejects(game.confirm({...proof,request_id:'forged'}),stale);
  await assert.rejects(game.confirm({...proof,preview_digest:hash('fake')}),stale);
  assert.deepEqual(effects,[]);
  const apply=host.apply;
  host.apply=(...args)=>{apply(...args);return null;};
  await assert.rejects(game.confirm(proof),{code:'npc_game_outcome_unknown'});
  await assert.rejects(game.confirm(proof),stale);
  assert.deepEqual(effects,[{room:'harbor'}]);
});

test('Stop addresses the in-flight operation and fences late replies and unconfirmed plans',async()=>{
  for (const kind of ['npc-dialogue','game-decision']) {
    const {game,execute,calls,effects}=courtyard();
    const started=Promise.withResolvers(),release=Promise.withResolvers();
    game.execute=(op,input)=>{
      const result=execute(op,input);
      if (op!==kind) return result;
      started.resolve(input.request_id??input.request.ref.request_id);
      return release.promise.then(()=>result);
    };
    const pending=kind==='npc-dialogue'?game.talk(question):game.propose();
    const request_id=await started.promise;
    await assert.rejects(game.propose(),{code:'npc_game_busy'});
    await game.stop('interrupted');
    assert.deepEqual(calls.at(-1),kind==='npc-dialogue'
      ?{operation:'npc-dialogue-stop',input:{request_id,reason:'interrupted'}}
      :{operation:'game-decision-cancel',input:{request_id}});
    release.resolve();
    await assert.rejects(pending,stale);
    game.execute=execute;
    const proof=ticket(await game.propose());
    await game.stop();
    await assert.rejects(game.confirm(proof),stale);
    assert.deepEqual(effects,[]);
  }
});

test('a Stop between position readback and continuation prevents observation and dispatch',async()=>{
  for (const run of [g=>g.observe(),g=>g.talk(question),g=>g.propose()]) {
    const {game,execute,calls}=courtyard();
    game.execute=(op,input)=>{
      const reply=execute(op,input);
      if (op==='npc-position-check') queueMicrotask(()=>queueMicrotask(()=>game.stop()));
      return reply;
    };
    await assert.rejects(run(game),stale);
    assert.deepEqual(calls.map(c=>c.operation),['npc-position-check']);
  }
});

test('disabled play leaves the host and Harness untouched',async()=>{
  const {game,host,calls}=courtyard(false);
  host.current=()=>assert.fail('Disabled play read the game');
  assert.deepEqual(await game.observe(),{state:'disabled'});
  await assert.rejects(game.propose(),{code:'npc_disabled'});
  await assert.rejects(game.talk(question),{code:'npc_disabled'});
  assert.deepEqual(calls,[]);
});
