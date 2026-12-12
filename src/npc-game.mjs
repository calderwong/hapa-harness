import {canonical,exact,fail,hash,id,identifier} from './contract.mjs';
import {assertSecretFree} from './secret-boundary.mjs';

const stale=()=>fail('npc_position_changed',undefined,409);
const invalid=()=>fail('npc_choice_invalid',undefined,409);
const digest=d=>typeof d==='string'&&/^[a-f0-9]{64}$/.test(d);

// Trusted local host adapter. The game supplies current(), prepare() and
// apply(). The operator transport supplies execute(operation,input). A
// browser never supplies a position, command, callback or identity.
export class NpcGame {
  #pending=null;
  #generation=0;
  #active=null;
  constructor({host,execute,enabled=false}) {
    this.host=host;
    this.execute=execute;
    this.enabled=enabled===true;
  }
  #read() {
    if (!this.enabled) fail('npc_disabled',undefined,409);
    const state=structuredClone(this.host.current());
    exact(state,['scope','identity_revision','state_revision','controller_revision','phase_id','tick','view','decisions']);
    const {scope,identity_revision,state_revision,controller_revision,phase_id,tick,view,decisions}=state;
    exact(scope,['grant_id','session_epoch','project_id','match_id','seat','player_id','speaker_id','listener_ids','role']);
    for (const key of ['grant_id','project_id','match_id','player_id','speaker_id','role']) identifier(scope[key]);
    for (const v of [identity_revision,state_revision,controller_revision,phase_id]) identifier(v);
    if (!['A','B'].includes(scope.seat)||!Number.isSafeInteger(tick)||tick<0||
        !Number.isSafeInteger(scope.session_epoch)||scope.session_epoch<0||
        !Array.isArray(scope.listener_ids)||!Array.isArray(decisions)||decisions.length>8||
        Buffer.byteLength(canonical(state))>32768) invalid();
    assertSecretFree(state);
    const ids=new Set();
    for (const item of decisions) {
      exact(item,['id','subject','options']);
      if (ids.has(identifier(item.id))||!Array.isArray(item.options)||!item.options.length||item.options.length>8) invalid();
      ids.add(item.id);
      const keys=new Set();
      for (const o of item.options) {
        exact(o,['key','text']);
        if (keys.has(identifier(o.key))||typeof o.text!=='string'||!o.text.trim()) invalid();
        keys.add(o.key);
      }
    }
    return {state,digest:hash(state),position_digest:hash({scope,identity_revision,state_revision})};
  }
  #guard(pin,gen,until) {
    if (gen!==this.#generation||performance.now()>=until||this.#read().digest!==pin.digest) stale();
  }
  async #bind(pin,gen,until) {
    const {grant_id,session_epoch}=pin.state.scope;
    const stamp=await this.execute('npc-position-check',{grant_id,session_epoch,position_digest:pin.position_digest});
    this.#guard(pin,gen,until);
    if (stamp?.schema!=='hapa.npc-position/v1'||stamp.position_digest!==pin.position_digest||
        !digest(stamp.audience_digest)||!digest(stamp.authority_digest)) stale();
    return structuredClone(stamp);
  }
  async observe() {
    if (!this.enabled) return {state:'disabled'};
    const pin=this.#read(),gen=this.#generation,until=performance.now()+60000;
    await this.#bind(pin,gen,until);
    this.#guard(pin,gen,until);
    const {tick,phase_id,state_revision,view,decisions}=pin.state;
    return {state:'observed',tick,phase_id,state_revision,view,decisions};
  }
  async stop(reason='stopped') {
    if (!['stopped','interrupted'].includes(reason)) invalid();
    this.#generation++;
    this.#pending=null;
    const active=this.#active;
    if (!active) return {outcome:reason};
    if (active.kind==='dialogue') return this.execute('npc-dialogue-stop',{request_id:active.id,reason});
    await this.execute('game-decision-cancel',{request_id:active.id});
    return {outcome:reason};
  }
  async talk(input) {
    exact(input,['grant_ids','text','deadline_ms']);
    if (this.#active) fail('npc_game_busy',undefined,409);
    const pin=this.#read(),gen=++this.#generation,request_id=id('talk');
    this.#pending=null;
    const request=structuredClone(input);
    const {grant_id,session_epoch}=pin.state.scope;
    if (request.grant_ids?.[0]!==grant_id) invalid();
    const limit=request.deadline_ms??30000;
    if (!Number.isSafeInteger(limit)||limit<1000||limit>60000) invalid();
    const until=performance.now()+limit;
    const binding=await this.#bind(pin,gen,until);
    this.#guard(pin,gen,until);
    const deadline_ms=Math.floor(until-performance.now());
    if (deadline_ms<1000) stale();
    this.#active={kind:'dialogue',id:request_id};
    try {
      const result=await this.execute('npc-dialogue',{...request,request_id,session_epoch,deadline_ms,binding});
      if (result.outcome==='completed') this.#guard(pin,gen,until);
      return result;
    }finally{this.#active=null;}
  }
  async propose({deadline_ms=12000}={}) {
    if (this.#active) fail('npc_game_busy',undefined,409);
    if (!Number.isSafeInteger(deadline_ms)||deadline_ms<100||deadline_ms>15000) invalid();
    const pin=this.#read(),gen=++this.#generation;
    this.#pending=null;
    const {scope,view,decisions,state_revision,identity_revision,controller_revision,tick,phase_id}=pin.state;
    if (!decisions.length) return {state:'no_options'};
    const until=performance.now()+deadline_ms;
    const binding=await this.#bind(pin,gen,until);
    this.#guard(pin,gen,until);
    const ref={match_id:scope.match_id,session_epoch:scope.session_epoch,seat:scope.seat,
      avatar_id:scope.speaker_id,avatar_identity_revision:identity_revision,
      controller_binding_revision:controller_revision,tick,phase_id,kind:'plan',request_id:id('choice'),
      choice_id:null,decision_state_hash:state_revision.replace(/^sha256:/,''),input_hash:hash({view,decisions})};
    const request={schema:'hapa.versus.decision-request/v1',ref,view,decisions};
    const input={request,deadline_ms:Math.floor(until-performance.now())};
    if (input.deadline_ms<100) stale();
    this.#active={kind:'decision',id:ref.request_id};
    const expected=hash(input);
    let response;
    try{response=await this.execute('game-decision',structuredClone(input));}
    finally{this.#active=null;}
    this.#guard(pin,gen,until);
    const {proposal,receipt}=structuredClone(response);
    if (receipt?.schema!=='hapa.game-decision-receipt/v1'||receipt.outcome!=='proposal'||
        receipt.request_digest!==expected||receipt.model_requests!==1||
        ['request_id','seat','match_id','session_epoch','tick','kind','avatar_id','input_hash','decision_state_hash']
          .some(k=>receipt[k]!==ref[k])) invalid();
    exact(proposal,['choices','remark']);
    if (!Array.isArray(proposal.choices)||!proposal.choices.length||proposal.choices.length>decisions.length) invalid();
    const seen=new Set(),choices=proposal.choices;
    const explanation=choices.map(c=>{
      exact(c,['decision','option']);
      const d=decisions.find(x=>x.id===c.decision),o=d?.options.find(x=>x.key===c.option);
      if (!o||seen.has(c.decision)) invalid();
      seen.add(c.decision);
      // The game label is bound to the option. No generated commentary
      // can claim that a different move happened.
      return {decision:d.id,subject:d.subject,option:o.key,description:o.text};
    });
    if (hash(await this.#bind(pin,gen,until))!==hash(binding)) stale();
    this.#guard(pin,gen,until);
    const plan=this.host.prepare(structuredClone(choices));
    if (!plan||typeof plan.then==='function') invalid();
    const preview={state:'pending_confirmation',request_id:ref.request_id,state_revision,seat:scope.seat,
      explanation,plan_digest:hash(plan),input_hash:ref.input_hash};
    const preview_digest=hash({preview,authority:binding,position:pin.digest});
    this.#pending={gen,pin,binding,choices,preview,preview_digest,until:performance.now()+60000};
    return structuredClone({...preview,preview_digest});
  }
  async confirm(input) {
    exact(input,['request_id','preview_digest']);
    const pending=this.#pending;
    if (!pending||pending.preview.request_id!==input.request_id||
        pending.preview_digest!==input.preview_digest) stale();
    // Consume before the first await. No pending ticket survives a restart,
    // cancellation, failed recheck or ambiguous game acknowledgment.
    this.#pending=null;
    const {pin,gen,binding,choices,preview,until}=pending;
    this.#guard(pin,gen,until);
    if (hash(await this.#bind(pin,gen,until))!==hash(binding)) stale();
    const plan=this.host.prepare(structuredClone(choices));
    if (!plan||hash(plan)!==preview.plan_digest) stale();
    this.#guard(pin,gen,until);
    const ticket={request_id:preview.request_id,preview_digest:pending.preview_digest,plan_digest:preview.plan_digest};
    const effect=this.host.apply(structuredClone(plan),structuredClone(ticket));
    if (!effect||effect.request_id!==ticket.request_id||effect.plan_digest!==ticket.plan_digest||
        !digest(effect.result_digest)) fail('npc_game_outcome_unknown',undefined,409);
    return {schema:'hapa.npc-game-result/v1',state:'confirmed',...ticket,
      result_digest:effect.result_digest,explanation:preview.explanation,seat:preview.seat,
      state_revision:preview.state_revision};
  }
}
