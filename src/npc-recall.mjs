import {openSync, closeSync, constants, fstatSync, readFileSync} from 'node:fs';
import {exact, fail, hash, identifier} from './contract.mjs';
import {assertSecretFree} from './secret-boundary.mjs';
import {speakerView,validatePerspective} from './npc-perspective.mjs';

const denied = () => fail('npc_audience_denied', undefined, 403);
const stale = () => fail('npc_audience_changed', undefined, 409);
const digest = s => typeof s === 'string' && /^[0-9a-f]{64}$/.test(s);
const same = (a,b) => hash(a) === hash(b);
const epoch = n => Number.isSafeInteger(n) && n >= 0;

// The game's trusted host, not a browser request, owns this small current
// authorization snapshot. Never retain a prior grant on a failed read.
export function readAudience(path) {
  try {
    const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try {
      const st = fstatSync(fd);
      if (!st.isFile() || st.uid !== process.getuid() || st.mode & 0o077 || st.size > 32768) denied();
      return JSON.parse(readFileSync(fd,'utf8'));
    } finally { closeSync(fd); }
  } catch { denied(); }
}

// Role labels are selectors in the existing Brain contract. They are not
// credentials. Match, project and audience pins are independently required.
export function npcRole({player_id, speaker_id, listener_ids, role}) {
  return 'npc-v1-' + hash({player_id, speaker_id, listener_ids, role});
}

function authorize(host, request) {
  exact(host,['schema','project_id','match_id','session_epoch','seats','grants']);
  if (host.schema !== 'hapa.npc-audience/v1' || !epoch(host.session_epoch) ||
      !Array.isArray(host.grants) || host.grants.length > 16) denied();
  identifier(host.project_id);
  identifier(host.match_id);
  exact(host.seats,['A','B']);
  const actors = [identifier(host.seats.A), identifier(host.seats.B)];
  if (actors[0] === actors[1]) denied();
  if (host.session_epoch !== request.session_epoch) stale();
  const ids = new Set();
  let selected;
  for (const g of host.grants) {
    exact(g,['grant_id','player_id','speaker_id','listener_ids','role','records','perspective']);
    for (const k of ['grant_id','player_id','speaker_id','role']) identifier(g[k]);
    if (ids.has(g.grant_id) || !actors.includes(g.speaker_id) || actors.includes(g.player_id) ||
        !['coach','opponent','companion'].includes(g.role)) denied();
    ids.add(g.grant_id);
    const listeners = g.listener_ids;
    if (!Array.isArray(listeners) || listeners.length < 1 || listeners.length > 2 ||
        !same(listeners,[...new Set(listeners)].sort()) ||
        listeners.some(id=>id===g.speaker_id || !(actors.includes(id) || id===g.player_id))) denied();
    if (!Array.isArray(g.records) || g.records.length > 8) denied();
    const pins = new Set(), positions = new Set();
    for (const pin of g.records) {
      exact(pin,['record_id','sequence','digest']);
      identifier(pin.record_id);
      if (pins.has(pin.record_id) || positions.has(pin.sequence) || !epoch(pin.sequence) || !pin.sequence || !digest(pin.digest)) denied();
      pins.add(pin.record_id);
      positions.add(pin.sequence);
    }
    if (g.perspective!==undefined) validatePerspective(g.perspective,g,actors);
    if (g.grant_id === request.grant_id) selected = g;
  }
  if (!selected) denied();
  const {grant_id,player_id,speaker_id,listener_ids,role,records} = selected;
  const {session_epoch,project_id,match_id,seats} = host;
  const seat = seats.A === speaker_id ? 'A' : 'B';
  const scope = {grant_id,session_epoch,project_id,match_id,seat,player_id,speaker_id,listener_ids,role};
  return {scope,records,seats,perspective:selected.perspective,revision:hash(host)};
}

function selectRecord(item,scope,pins,namespace) {
  const pin = pins.find(p=>p.record_id===item?.record_id);
  if (!pin || item.sequence!==pin.sequence || item.digest!==pin.digest ||
      item.namespace_id!==namespace.namespace_id || item.owner_avatar_id!==scope.speaker_id ||
      item.trust_domain_id!==namespace.trust_domain_id || item.change_type!=='append' ||
      item.classification!=='observation' || !Array.isArray(item.related_records) || item.related_records.length ||
      !Array.isArray(item.parent_event_ids) || item.parent_event_ids.length ||
      !Array.isArray(item.for_principal_ids) || !same(item.for_principal_ids,[scope.player_id])) return null;
  const v = item.visibility;
  if (!v || v.shared!==false || v.project_id!==scope.project_id || v.match_id!==scope.match_id ||
      !Array.isArray(v.allowed_roles) || !same(v.allowed_roles,[npcRole(scope)]) ||
      !Array.isArray(v.excluded_avatar_ids) ||
      [scope.speaker_id,...scope.listener_ids].some(id=>v.excluded_avatar_ids.includes(id))) return null;
  // Only a direct game event is admissible here. Summaries, interpretations,
  // inherited chains and unrelated mandatory records need separate authority.
  const source = item.sources?.[0];
  if (!Array.isArray(item.sources) || item.sources.length!==1 || source?.owner!==scope.project_id ||
      Object.keys(source).some(k=>!['owner','id','revision'].includes(k)) ||
      !item.content || Object.keys(item.content).length!==1 ||
      typeof item.content.text!=='string' || !item.content.text.trim() || Buffer.byteLength(item.content.text)>2048) return null;
  const result = {...pin, source:{owner:scope.project_id,id:identifier(source.id),revision:identifier(source.revision)},
    classification:'observation',text:item.content.text};
  assertSecretFree(result);
  return result;
}

export class NpcRecall {
  #current;
  #read;
  constructor({current,read}) {
    this.#current = current;
    this.#read = read;
  }
  #binding(ref) {
    const grant = authorize(this.#current(),ref);
    // No caller-supplied identity, role, match or audience can replace an
    // authenticated host assertion. The exact expected seat matters too.
    if (!same(grant.scope,ref)) denied();
    return grant;
  }
  async #readCurrent(ref,signal,deadline) {
    signal?.throwIfAborted();
    const {scope,records:pins,seats,revision,perspective} = this.#binding(ref);
    const view = {mode:'participant',project_id:scope.project_id,match_id:scope.match_id,role:npcRole(scope)};
    if (!pins.length && !perspective) denied();
    const included = pins.filter(pin=>!perspective?.dispositions.some(d=>d.record_id===pin.record_id));
    const readPins = perspective?.relationship ? [...included,perspective.relationship] : included;
    const ensure = () => {
      signal?.throwIfAborted();
      if (performance.now() >= deadline) fail('npc_recall_timeout', undefined, 503);
      if (this.#binding(ref).revision!==revision) stale();
    };
    const {identity,page} = await this.#read({scope,seats,view,pins:readPins,ensure});
    ensure();
    if (identity?.avatar_id!==scope.speaker_id) denied();
    if (!readPins.length) {
      if (page!==null) denied();
      const context={scope,identity,records:[],game_view:speakerView(scope,perspective,pins,[],null)};
      return {context,fingerprint:hash({revision,context}),ensure};
    }
    const policy = page?.access_policy;
    if (page?.canonical_owner!=='hapa-second-brain' ||
        !policy?.view || !same(policy.view,view) || !digest(policy.digest) || !digest(policy.base_digest) ||
        !page.owner_revision || !page.source_watermark || !same(page.owner_revision,page.source_watermark) ||
        !Array.isArray(page.records) || page.shared_contexts) denied();
    const records = page.records.map(item=>selectRecord(item,scope,included,page.namespace)).filter(Boolean);
    if (new Set(records.map(r=>r.record_id)).size!==records.length) denied();
    const context = {scope,identity,records};
    if (perspective) {
      context.game_view=speakerView(scope,perspective,pins,records,page);
      const edge=perspective.relationship;
      const source=edge && page.records.find(r=>r.record_id===edge.record_id)?.sources?.[0]?.id;
      // A Harness-reviewed edge remains tied to the proposal that justified
      // it. A copied grant alone cannot restore that authority on restart.
      if (typeof source==='string' && source.startsWith('relation:'))
        context.review={id:source,record_id:edge.record_id,sequence:edge.sequence,digest:edge.digest};
    }
    const fingerprint = hash({revision,context,policy,head:page.owner_revision});
    return {context,fingerprint,ensure};
  }

  // Only an in-process trusted consumer receives material. Awaited output
  // cannot cross the boundary after a grant, seat, policy or owner change.
  async use(ref,consume,{signal}={}) {
    const expected = structuredClone(ref);
    const deadline = performance.now() + 55000;
    const first = await this.#readCurrent(expected,signal,deadline);
    first.ensure();
    if (!same(expected,ref)) stale();
    const result = await consume(first.context, first.fingerprint);
    first.ensure();
    const latest = await this.#readCurrent(expected,signal,deadline);
    if (latest.fingerprint!==first.fingerprint || !same(expected,ref)) stale();
    latest.ensure();
    return result;
  }

  // A relay also depends on the previous speaker. Check its exact original
  // pin again before dispatch, including owner policy and identity changes.
  async confirm(ref,fingerprint,signal) {
    const current=await this.#readCurrent(ref,signal,performance.now()+55000);
    current.ensure();
    if (current.fingerprint!==fingerprint) stale();
  }
  pinFor(input) {
    exact(input,['grant_id','session_epoch']);
    identifier(input.grant_id);
    if (!epoch(input.session_epoch)) denied();
    const {scope,revision,perspective}=authorize(this.#current(),input);
    return {scope,revision,state_revision:perspective?.state_revision,
      relationship_sequence:perspective?.relationship?.sequence};
  }
  scopeFor(input) { return this.pinFor(input).scope; }
  async check(input) {
    const scope=this.scopeFor(input);
    const {records:pins} = this.#binding(scope);
    if (!pins.length) return {schema:'hapa.npc-recall-check/v1',status:'no_pins',
      admitted_observations:0,inference:false,body_disclosure:false};
    return this.use(scope,({records})=>({
      schema:'hapa.npc-recall-check/v1',status:records.length===pins.length?'matched':'withheld_or_unresolved',
      admitted_observations:records.length,
      inference:false,body_disclosure:false
    }));
  }
}
