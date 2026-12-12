import {exact,fail,hash,identifier} from './contract.mjs';

const limit=12;
const windowSize=128;
const denied=()=>fail('npc_history_denied',undefined,403);
const stale=()=>fail('npc_history_changed',undefined,409);
const same=(a,b)=>hash(a)===hash(b);
const sequence=value=>Number.isSafeInteger(value)&&value>0;
const absent=(status='withheld')=>({status,revision:null,metrics:null,visibility:'withheld'});
const visibility='owner-only';

function scores(item) {
  const {trust,tension,loyalty}=item;
  if(![trust,tension,loyalty].every(value=>Number.isFinite(value)&&Math.abs(value)<=10)) denied();
  return {trust,tension,loyalty};
}

function perspective(context,pin) {
  const view=context.game_view?.relationship;
  if(!view||view.status==='unknown') return absent('unknown');
  if(!['perspective','disputed','superseded'].includes(view.status)||!sequence(pin.relationship_sequence)) return absent();
  return {status:view.status,revision:pin.relationship_sequence,
    metrics:view.status==='perspective'?scores(view):null,visibility:'granted-perspective'};
}

// SQLite rowid is the creation cursor, not the authoritative revision.
// Bound the physical scan as well as returned rows. A coarse cutoff is
// reported even if the omitted region happens to contain no relevant items.
function recent(j,binding,memoryBinding) {
  const floor=Math.max(0,j.db.prepare('SELECT max(rowid) AS n FROM objects').get().n-windowSize);
  const select=j.db.prepare(`SELECT id FROM objects NOT INDEXED WHERE rowid>? AND kind=?
    AND json_extract(body,'$.binding')=?
    AND json_extract(body,'$.state') IN ('pending','outcome_unknown',?)
    ORDER BY rowid DESC LIMIT ?`);
  const drafts=select.all(floor,'npc-proposal',memoryBinding,'pending',limit+1);
  const reviews=select.all(floor,'npc-relationship',binding,'committed',limit+1);
  return {drafts:drafts.slice(0,limit).map(row=>row.id),
    reviews:reviews.slice(0,limit).map(({id})=>j.get('npc-relationship',id)),
    truncated:floor>0||drafts.length>limit||reviews.length>limit};
}

function admitted(job,evidence) {
  const source=evidence.get(job.proposal_id);
  return source?.state==='committed'&&same(source.receipt,job.source.pin)&&
    source.source.digest===job.source.observation.digest&&source.source.record_id===job.source.observation.id&&
    String(source.source.sequence)===job.source.observation.revision;
}

function verified(job) {
  if(!['apply','correct','dispute'].includes(job.change)||job.state!=='committed'||
      !sequence(job.receipt?.sequence)||job.receipt.sequence!==job.receipt.owner_revision.sequence||
      job.receipt.digest!==job.receipt.owner_revision.digest||job.projection_digest!==job.receipt.projection_digest||
      job.id!=='relation:'+job.preview_digest) return false;
  const {source,change,version_digest,before,after,prior,prior_review,edge_digest,projection_digest,key}=job;
  return job.preview_digest===hash({source,change,version_digest,before,after,prior,prior_review,edge_digest,projection_digest,key});
}

function historyRows(reviews,evidence) {
  const visible=reviews.filter(job=>verified(job)&&admitted(job,evidence));
  return visible.sort((a,b)=>b.receipt.sequence-a.receipt.sequence).map(job=>{
    const proof=evidence.get(job.proposal_id);
    // A surviving edit must not indirectly reveal an omitted predecessor.
    const previous=visible.find(row=>row.id===job.prior_review&&row.receipt.sequence<job.receipt.sequence);
    return {change:job.change,revision:job.receipt.sequence,
      before:previous&&previous.after.classification==='perspective'&&same(previous.after,job.before)?scores(job.before):null,
      after:job.after.classification==='perspective'?scores(job.after):null,
      evidence:{source_revision:proof.source.sequence,proposal_revision:proof.receipt.sequence},visibility};
  });
}

function outstandingRows({reviews,drafts},evidence) {
  const rows=[];
  for(const job of reviews) {
    if(!['pending','outcome_unknown'].includes(job.state)||!['apply','correct','dispute'].includes(job.change)||
       !admitted(job,evidence)) continue;
    const source=evidence.get(job.proposal_id);
    const state=job.state==='pending'&&!same(job.prior.revision,source.head)?'stale':job.state;
    rows.push({type:'relationship',kind:job.change,state,source_revision:source.source.sequence,visibility});
  }
  for(const id of drafts) {
    const proof=evidence.get(id);
    if(!proof||!['pending','outcome_unknown','stale'].includes(proof.state)||
        !['observation','interpretation','preference'].includes(proof.kind)) continue;
    rows.push({type:'memory',kind:proof.kind,state:proof.state,source_revision:proof.source.sequence,visibility});
  }
  return rows;
}

function version(j) {
  return j.db.prepare('SELECT total_changes() AS local, data_version AS external FROM pragma_data_version').get();
}

export class NpcHistory {
  #recall;
  #proposals;
  #relationships;
  #runtime;
  #busy=false;
  constructor({recall,proposals,relationships,runtime}) {
    if(!recall?.pinFor||!recall?.use||!proposals?.historyBinding||!relationships?.historyBinding||
        !runtime?.j||runtime.recoveryOnly) denied();
    this.#recall=recall;this.#proposals=proposals;this.#relationships=relationships;this.#runtime=runtime;
  }
  get busy(){return this.#busy;}
  async allows(context) {
    const {review,scope}=context;
    const auth=this.#binding();
    if (!review || !same(scope,auth.scope) || auth.fence?.state!=='committed' ||
        auth.fence.review_id!==review.id || !/^relation:[a-f0-9]{64}$/.test(review.id)) return false;
    const job=this.#runtime.j.get('npc-relationship',review.id);
    if (job?.binding!==auth.binding || !verified(job) || job.receipt.record_id!==review.record_id ||
        job.receipt.sequence!==review.sequence || job.receipt.digest!==review.digest) return false;
    const evidence=await this.#proposals.historyEvidence(context,[job.proposal_id]);
    return admitted(job,evidence) && same(auth,this.#binding());
  }
  #binding() {
    return {memoryBinding:this.#proposals.historyBinding(this.#runtime,this.#recall),
      ...this.#relationships.historyBinding(this.#runtime,this.#proposals)};
  }
  async #owner(context,pin,auth) {
    const {j}=this.#runtime;
    const selected=recent(j,auth.binding,auth.memoryBinding);
    const latest=auth.fence?.state==='committed'?j.get('npc-relationship',auth.fence.review_id):null;
    const match=latest?.binding===auth.binding&&verified(latest);
    const ids=[...selected.drafts,...selected.reviews.map(row=>row.proposal_id)];
    if(match) ids.push(latest.proposal_id);
    const evidence=await this.#proposals.historyEvidence(context,ids);
    const granted=perspective(context,pin);
    // Once Harness has committed a change, an old host pin must never revive
    // a withdrawn source. Only an exact current Builder + Brain read qualifies.
    let current=auth.fence||context.review?absent():granted;
    if(match&&admitted(latest,evidence)) {
      try {
        const state=await this.#relationships.inspect({proposal_id:latest.proposal_id});
        if(state.applied&&same(state.current,latest.after)) {
          const status=state.current.classification==='disputed'?'disputed':'perspective';
          const metrics=status==='perspective'?scores(state.current):null;
          const revision=latest.receipt.sequence;
          const shared=granted.revision===revision&&granted.status===status&&same(granted.metrics,metrics);
          current={status,metrics,revision,visibility:shared?'granted-perspective':visibility};
        }
      } catch(error) {
        if(!['npc_relationship_stale','npc_proposal_denied','npc_proposal_stale'].includes(error.code)) throw error;
      }
    }
    const history=historyRows(selected.reviews,evidence);
    const outstanding=outstandingRows(selected,evidence);
    return {access:'owner-review',current,history,outstanding:outstanding.slice(0,limit),
      truncated:selected.truncated||outstanding.length>limit};
  }

  async inspect(input) {
    if(this.#busy) fail('npc_history_busy',undefined,503);
    this.#busy=true;
    try {
      exact(input,['grant_ids','session_epoch']);
      const {grant_ids,session_epoch}=structuredClone(input);
      if(!Array.isArray(grant_ids)||grant_ids.length!==2||grant_ids[0]===grant_ids[1]) denied();
      const pins=()=>grant_ids.map(id=>this.#recall.pinFor({grant_id:identifier(id),session_epoch}));
      const initial=pins();
      const auth=this.#binding();
      const writer=initial.find(p=>same(p.scope,auth.scope));
      const reverse=initial.find(p=>p!==writer);
      if(!writer||!reverse||writer.revision!==reverse.revision||writer.state_revision!==reverse.state_revision) denied();
      const a=writer.scope,b=reverse.scope;
      if(a.seat===b.seat||a.player_id!==b.player_id||a.speaker_id===b.speaker_id||
          b.speaker_id!==auth.target_avatar_id||!a.listener_ids.includes(b.speaker_id)||
          !b.listener_ids.includes(a.speaker_id)||a.listener_ids.includes(a.player_id)!==b.listener_ids.includes(b.player_id)) denied();
      const start=version(this.#runtime.j);
      // Nested recalls fence both directions against changes while the
      // operator view is being assembled. No cache survives a remount.
      const output=await this.#recall.use(a,async first=>this.#recall.use(b,async second=>{
        const owner=await this.#owner(first,writer,auth);
        const directions=[
          {from:a.seat,to:b.seat,...owner},
          {from:b.seat,to:a.seat,access:'perspective-only',current:second.review?absent():perspective(second,reverse),
            history:null,outstanding:null,truncated:null}
        ].sort((x,y)=>x.from.localeCompare(y.from));
        return {schema:'hapa.npc-history/v1',limit,directions};
      }));
      if(!same(initial,pins())||!same(auth,this.#binding())||!same(start,version(this.#runtime.j))) stale();
      return output;
    } finally {this.#busy=false;}
  }
}
