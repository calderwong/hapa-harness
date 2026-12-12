import test from 'node:test';
import assert from 'node:assert/strict';
import {join,isAbsolute} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hash} from '../src/contract.mjs';
import {versusNpc} from '../src/npc-versus.mjs';
import {npcSupervisor} from './npc-supervisor-fixture.mjs';

const script=process.env.HAPA_AVATAR_MEMORY_SCRIPT,root=process.env.HAPA_VERSUS_ROOT;
test('private Harness controls a single confirmed planning turn through the actual Versus rules and replay',{
  skip:(!root||!script)&&'Set reviewed HAPA_VERSUS_ROOT and HAPA_AVATAR_MEMORY_SCRIPT',timeout:55000
},async t=>{
  assert(isAbsolute(root));
  const load=name=>import(pathToFileURL(join(root,name+'.js')).href);
  const game=await load('src/hapa/rules/session');
  const rules={...game,...await load('src/hapa/rules/state'),...await load('src/hapa/rules/match'),
    ...await load('src/hapa/controllers/model-decider'),...await load('src/hapa/controllers/heuristic-bot')};
  const {profileById,DEFAULT_PROFILE_ID}=await load('fixtures/hapa/profiles');
  const {CATALOG}=await load('fixtures/hapa/content');
  const session=game.createSession({matchId:'encounter-1',profile:profileById(DEFAULT_PROFILE_ID),catalog:CATALOG,seed:1});
  game.openTick(session);
  const bot=new rules.HeuristicBot({seat:'B',seed:4});
  const ordinary=new rules.HeuristicBot({seat:'B',seed:4});
  const f=await npcSupervisor(t,script,{dialogue:true,respond:packet=>{
    if (packet.decisions) return {choices:[{decision:packet.decisions[0].id,option:packet.decisions[0].options[1].key}],
      remark:'Untrusted commentary about a different move'};
    return {text:packet.speaker==='rain'?'Your turn.':'Ready.',citations:[]};
  }});
  const {host,save,api,packets}=f;
  const update=()=>{
    for(const g of host.grants){
      g.perspective.state_revision=rules.stateFingerprint(session.state);
      g.perspective.facts=[{id:'visible-tick',text:'Tick '+session.state.tick}];
    }
    save('audience.json',host);
  };
  update();
  const {records,perspective,...grant}=host.grants[1];
  const scope={...grant,seat:'B',project_id:host.project_id,match_id:host.match_id,session_epoch:host.session_epoch};
  const current={bot,session,scope,generation:4,identity_revision:'v1',controller_revision:'fictional-1',
    confirmable:true,other_plan:[],choose:()=>({pass:true})};
  const execute=(op,input)=>api('/v1/harness/'+op,input);
  const disabled=versusNpc({rules,read:assert.fail,execute:assert.fail});
  assert.deepEqual(await disabled.observe(),{state:'disabled'});
  const port=versusNpc({rules,read:()=>current,execute,enabled:true});
  const initial=await port.observe();
  assert.equal(initial.state,'observed');
  assert.deepEqual(initial.view,rules.seatView(session.state,session.ctx,'B'));
  assert.equal(packets.length,0);
  const talk=await port.talk({grant_ids:['grant-1','grant-0']});
  assert.deepEqual(talk,{outcome:'completed',completed_turns:2,lines:[]});
  assert.equal(packets[0].packet.revision,initial.state_revision);
  assert.deepEqual(packets[1].packet.incoming,{from:'rain',text:'Your turn.'});
  const first=await port.propose();
  const ticket=p=>({request_id:p.request_id,preview_digest:p.preview_digest});
  assert.equal(first.state,'pending_confirmation');
  assert.equal(session.replay.ticks.length,0);
  assert.equal(bot.rng,ordinary.rng);
  // Move on without accepting. The game can play normally, even with an
  // outstanding proposal. The previous ticket may never commit afterwards.
  const fallback=bot.plan(session.state,session.ctx);
  assert.deepEqual(fallback,ordinary.plan(session.state,session.ctx));
  game.closeTick(session,{A:[],B:fallback},current.choose);
  game.openTick(session);
  update();
  await assert.rejects(port.confirm(ticket(first)),{code:'npc_position_changed'});
  const next=await port.observe();
  assert.notEqual(next.state_revision,initial.state_revision);
  assert.notDeepEqual(next.view,initial.view);
  const second=await port.propose();
  assert.equal(second.state,'pending_confirmation');
  assert.equal(packets.length,4);
  assert.doesNotMatch(JSON.stringify(packets.slice(2)),/Fictional meeting|PRIVATE_|relationship|player-1|Your turn/);
  assert.equal(second.explanation[0].description,next.decisions[0].options[1].text);
  assert.doesNotMatch(JSON.stringify(second),/Untrusted/);
  assert.equal(session.replay.ticks.length,1);
  const result=await port.confirm(ticket(second));
  await assert.rejects(port.confirm(ticket(second)),{code:'npc_position_changed'});
  assert.equal(session.replay.ticks.length,2);
  assert.deepEqual(result.explanation,second.explanation);
  const applied=session.replay.ticks[1];
  assert.equal(result.result_digest,hash(applied));
  const [,row,column]=result.explanation[0].description.match(/move to R(\d+)C(\d+)/);
  assert(applied.plans.B.some(c=>c.type==='set_destination'&&c.target.row===+row&&c.target.column===+column));
  const replay=game.verifyReplay(session.replay);
  assert.equal(replay.ok,true);
  assert.equal(replay.ticks,2);
  assert.equal(f.journal().pending(),0);
});
