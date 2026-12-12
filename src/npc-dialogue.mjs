import {exact,fail,hash,identifier,text} from './contract.mjs';
import {gameResponse} from './game-requests.mjs';
import {assertSecretFree} from './secret-boundary.mjs';

const kind='npc_dialogue';
const deny=()=>fail('npc_dialogue_scope',undefined,403);
const stale=()=>fail('npc_dialogue_changed',undefined,409);

function route(recall,input) {
  exact(input,['request_id','session_epoch','grant_ids','text','deadline_ms','binding']);
  identifier(input.request_id);
  const {grant_ids,session_epoch,deadline_ms}=input;
  if (!Array.isArray(grant_ids) || !grant_ids.length || grant_ids.length>4 ||
      !Number.isSafeInteger(deadline_ms) || deadline_ms<1000 || deadline_ms>60000)
    fail('npc_dialogue_limit');
  if (input.text!==undefined) text(input.text,'player_line',2000);
  assertSecretFree(input);
  const turns=grant_ids.map(grant_id=>recall.pinFor({grant_id,session_epoch}));
  const first=turns[0];
  if (input.binding!==undefined) {
    exact(input.binding,['schema','position_digest','audience_digest','authority_digest']);
    if (input.binding.schema!=='hapa.npc-position/v1' || input.binding.audience_digest!==first.revision) stale();
  }
  const {player_id}=first.scope;
  if (!first.state_revision || (input.text!==undefined && !first.scope.listener_ids.includes(player_id))) deny();
  const speakers=new Map();
  const participants=scope=>hash([scope.speaker_id,...scope.listener_ids].sort());
  for (const [i,{scope,revision,state_revision}] of turns.entries()) {
    if (revision!==first.revision || state_revision!==first.state_revision) stale();
    // A change from private to group or a change of role needs a new
    // exchange with no carried text, even if both grants are valid.
    if (scope.player_id!==player_id || participants(scope)!==participants(first.scope) ||
        (i && scope.speaker_id===turns[i-1].scope.speaker_id) ||
        (speakers.has(scope.speaker_id) && speakers.get(scope.speaker_id)!==scope.grant_id)) deny();
    speakers.set(scope.speaker_id,scope.grant_id);
  }
  return turns;
}

async function generate(game,{provider,messages,signal}) {
  const p=provider.p,url=new URL(p.url);
  if (p.kind!=='openai-compatible'||url.protocol!=='http:'||url.hostname!=='127.0.0.1'||
      url.username||url.password||url.search||url.hash) deny();
  const res=await game.fetch(url.href,{method:'POST',redirect:'error',signal,
    headers:{'Content-Type':'application/json'},
    body:JSON.stringify({model:p.model,temperature:0.3,max_tokens:Math.min(512,p.max_tokens),
      reasoning_effort:'none',stream:false,response_format:{type:'json_object'},messages})});
  if (!res.ok) {await res.body?.cancel();fail('npc_provider_unavailable');}
  const data=await gameResponse(res);
  const choice=data.choices?.[0],message=choice?.message;
  if (!Array.isArray(data.choices) || data.choices.length!==1 || choice.finish_reason!=='stop' ||
      message?.role!=='assistant' || typeof message.content!=='string' ||
      message.tool_calls || message.function_call || message.refusal ||
      (data.model!==undefined && data.model!==p.model)) fail('npc_reply_invalid');
  return JSON.parse(message.content);
}

// Each exchange is one bounded, explicit, local invocation. The game journal
// consumes an ID before any model call. No plaintext or replayable response
// is stored. Only the addressed line can travel between isolated speakers.
export class NpcDialogue {
  constructor(perspective) {
    this.perspective=perspective;
    this.game=perspective.game;
    this.recall=perspective.recall;
  }
  #admit(input) {
    const {request_id,deadline_ms,...rest}=input;
    return this.game.requests.admit(kind,{request:{ref:{request_id},...rest},deadline_ms},'npc-dialogue');
  }
  #finish(admission,outcome,turns) {
    this.game.requests.finish(admission,{receipt:{schema:'hapa.npc-dialogue/v1',
      request_id:admission.request_id,outcome,turns,actions:false,writes:false}},
      {authority:'participant-game:npc-dialogue'});
  }
  stop(input) {
    exact(input,['request_id','reason']);
    const id=identifier(input.request_id),reason=input.reason;
    if (!['stopped','interrupted'].includes(reason)) fail('npc_stop_invalid');
    const key=this.game.requests.key(kind,id);
    const controller=this.game.active.get(key);
    if (controller) {
      controller.abort(reason);
      return {outcome:controller.signal.reason===reason?reason:'held'};
    }
    const prior=this.game.requests.j.get('game-request',key);
    // Stop may overtake the start request. Consume the ID so the delayed
    // request cannot dispatch even following supervisor replacement.
    if (!prior) {
      this.#finish(this.#admit({request_id:id,deadline_ms:0,reason}),reason,[]);
      return {outcome:reason};
    }
    if (prior.result?.receipt?.outcome===reason) return {outcome:reason};
    fail('npc_dialogue_not_active',undefined,409);
  }
  async run(input,{signal:client}={}) {
    const request=structuredClone(input);
    const turns=route(this.recall,request);
    const {deadline_ms,session_epoch}=request;
    const admission=this.#admit(request);
    const ctl=new AbortController(),{signal}=ctl;
    const disconnect=()=>ctl.abort('stopped');
    this.game.active.set(admission.id,ctl);
    const until=performance.now()+deadline_ms;
    const timer=setTimeout(()=>ctl.abort('deadline'),deadline_ms);
    client?.addEventListener('abort',disconnect,{once:true});
    if (client?.aborted) disconnect();
    const lines=[],receipts=[],pins=new Map();
    const guard=()=>{
      if (performance.now()>=until) ctl.abort('deadline');
      signal.throwIfAborted();
      const {revision}=this.recall.pinFor({grant_id:turns[0].scope.grant_id,session_epoch});
      if (revision!==turns[0].revision) stale();
      for (const pin of pins.values())
        if (this.game.providerFor(pin.participant)?.digest!==pin.provider_digest) stale();
    };
    const confirmOthers=async scope=>{
      for (const pin of pins.values()) {
        if (pin.scope.speaker_id===scope.speaker_id) continue;
        guard();
        await this.recall.confirm(pin.scope,pin.fingerprint,signal);
      }
      guard();
    };
    let outcome='completed';
    try {
      let incoming=request.text===undefined?null:{from:turns[0].scope.player_id,text:request.text};
      for (const {scope,state_revision} of turns) {
        guard();
        let verified;
        const {delivery,receipt}=await this.perspective.speak(scope,incoming,async (args,currentPin,position)=>{
          if (!receipts.length && request.binding &&
              (request.binding.position_digest!==position ||
               request.binding.authority_digest!==hash({fingerprint:currentPin,provider:args.provider.digest}))) stale();
          if (pins.has(scope.speaker_id) && pins.get(scope.speaker_id).fingerprint!==currentPin) stale();
          await confirmOthers(scope);
          return generate(this.game,args);
        },{signal,onVerified:pin=>{verified=pin;}});
        guard();
        if (!verified?.fingerprint || receipt.state_revision!==state_revision ||
            delivery.speaker_id!==scope.speaker_id || hash(delivery.listener_ids)!==hash(scope.listener_ids) ||
            (pins.has(scope.speaker_id) && pins.get(scope.speaker_id).fingerprint!==verified.fingerprint)) stale();
        pins.set(scope.speaker_id,{scope,...verified});
        receipts.push({seat:scope.seat,route_digest:hash(scope),view_digest:receipt.view_digest,
          provider_digest:receipt.provider_digest,citations:receipt.sources.length});
        if (delivery.listener_ids.includes(scope.player_id)) lines.push(delivery);
        incoming={from:delivery.speaker_id,text:delivery.text};
      }
      await confirmOthers(turns.at(-1).scope);
      guard();
    } catch {
      if (performance.now()>=until) ctl.abort('deadline');
      outcome=['deadline','interrupted','stopped'].includes(signal.reason)?signal.reason:'held';
      lines.length=0;
    } finally {
      clearTimeout(timer);
      client?.removeEventListener('abort',disconnect);
      this.game.active.delete(admission.id);
    }
    this.#finish(admission,outcome,receipts);
    return {outcome,completed_turns:receipts.length,lines};
  }
}
