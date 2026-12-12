import {fail,hash,identifier} from './contract.mjs';
import {NpcGame} from './npc-game.mjs';

// Optional private, local headless table at the existing planning boundary.
// The caller supplies the actual Versus modules, current game and already
// agreed other plan. No dynamic path, model endpoint or owner data in source.
export function versusNpc({rules,read,execute,enabled=false}) {
  const refuse=()=>fail('versus_plan_unavailable',undefined,409);
  function table() {
    const table=read();
    const {session,bot,scope,generation,identity_revision,controller_revision,other_plan}=table;
    const {state,ctx,manifest}=session;
    if (scope.project_id!=='hapa-versus'||scope.match_id!==manifest.matchId||
        generation!==scope.session_epoch||bot.seat!==scope.seat||!['A','B'].includes(bot.seat)||
        !['opponent','companion'].includes(scope.role)||table.confirmable!==true||
        state.phase!=='planning'||state.outcome||session.fixture||!Array.isArray(other_plan)||
        typeof table.choose!=='function'||!Number.isSafeInteger(bot.rng)) refuse();
    identifier(identity_revision);identifier(controller_revision);
    const other=scope.seat==='A'?'B':'A';
    if (rules.validatePlan(state,ctx,other,other_plan).errors.length) refuse();
    // Keep the ordinary bot and its random stream untouched until confirmation.
    // options() and plan() can both be evaluated on this disposable copy.
    const local=new rules.HeuristicBot({seat:bot.seat,seed:bot.rng,aggression:bot.aggression,id:bot.id});
    if (local.revision!==bot.revision||local.rng!==bot.rng) refuse();
    return {...table,state,ctx,other,local,packet:rules.planPacket(state,ctx,local)};
  }
  const host={
    current() {
      const {scope,identity_revision,controller_revision,state,ctx,local,packet,other_plan}=table();
      return {scope,identity_revision,state_revision:rules.stateFingerprint(state),tick:state.tick,
        phase_id:state.phase,controller_revision:hash({controller_revision,other_plan,
          revision:local.revision,seed:local.rng,aggression:local.aggression}),
        view:rules.seatView(state,ctx,scope.seat),decisions:packet?.decisions??[]};
    },
    prepare(choices) {
      const {state,ctx,scope,local,packet}=table();
      if (!packet) refuse();
      const result=rules.realizePlanChoice(state,ctx,scope.seat,local,packet,choices);
      if (!Array.isArray(result.commands)) refuse();
      const validated=rules.validatePlan(state,ctx,scope.seat,result.commands);
      if (validated.errors.length||hash(validated.accepted)!==hash(result.commands)) refuse();
      return {commands:result.commands,rng:local.rng};
    },
    apply(plan,ticket) {
      const {session,scope,other,other_plan,bot,choose,state,ctx}=table();
      const seat=scope.seat;
      const accepted=rules.validatePlan(state,ctx,seat,plan.commands);
      if (accepted.errors.length||hash(accepted.accepted)!==hash(plan.commands)||hash(plan)!==ticket.plan_digest) refuse();
      const count=session.replay.ticks.length;
      // Only the native game resolves this tick and records the accepted plan.
      // Any ambiguous outcome consumes this confirmation without retry.
      bot.rng=plan.rng;
      const result=rules.closeTick(session,{[seat]:plan.commands,[other]:other_plan},choose);
      const tick=session.replay.ticks[count];
      if (session.replay.ticks.length!==count+1||result.rejected[seat].length||
          result.rejected[other].length||hash(tick.plans[seat])!==hash(plan.commands)||
          tick.fingerprint!==rules.stateFingerprint(session.state)) fail('npc_game_outcome_unknown',undefined,409);
      return {...ticket,result_digest:hash(tick)};
    }
  };
  return new NpcGame({host,execute,enabled});
}
