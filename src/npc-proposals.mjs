import {lstatSync} from 'node:fs';
import {basename,dirname,isAbsolute,join} from 'node:path';
import {exact,fail,hash,identifier,text} from './contract.mjs';
import {assertSecretFree} from './secret-boundary.mjs';
import {GameMemoryOwner} from './game-memory.mjs';
import {npcRole,readAudience} from './npc-recall.mjs';

const collection = 'npc-proposal';
const classifications = new Map([
  ['observation','observation'], ['interpretation','generated_proposal'], ['preference','preference']
]);
const denied = () => fail('npc_proposal_denied',undefined,403);
const stale = () => fail('npc_proposal_stale',undefined,409);
const digest = d => typeof d==='string' && /^[0-9a-f]{64}$/.test(d);
const same = (a,b) => hash(a)===hash(b);
const pin = ({record_id,sequence,digest}) => ({record_id,sequence,digest});
const identityPins = context => hash({identity:context.identity,pins:context.records.map(pin)});

// A separate, host-provisioned disposable writer. Never inherit a post-match
// grant or let a client name a namespace, owner file, speaker or audience.
function binding(path) {
  const dir=dirname(path), root=lstatSync(dir);
  if(!isAbsolute(path)||!basename(dir).startsWith('hapa-harness-npc-')||
      !root.isDirectory()||root.uid!==process.getuid()||root.mode&0o077) denied();
  const config=readAudience(path);
  exact(config,['writer','namespace_digest','scope','purpose','retention']);
  const {writer,namespace_digest,scope,purpose,retention}=config;
  if(!digest(namespace_digest)||purpose!=='encounter-memory'||retention!=='until-revoked'||
      !scope||typeof writer!=='string'||dirname(writer)!==dir) denied();
  const actor=identifier(scope.speaker_id), w=readAudience(writer);
  if(w.integration!=='disposable-owner'||w.avatarId!==actor||w.namespaceId!=='avatar:'+actor||
      w.db!==join(dir,'owner.db')||dirname(w.accessFile)!==dir||basename(w.script)!=='avatar_memory.py') denied();
  const db=lstatSync(w.db), access=readAudience(w.accessFile);
  if(!db.isFile()||db.uid!==process.getuid()||db.nlink!==1||db.mode&0o077||
      access.producer?.origin!=='fixture'||access.acting_avatar_id!==actor||
      access.principal_id!==w.principalId||access.view?.mode!=='author'||
      !same(access.write_avatar_ids,[actor])||!same(access.canon_write_avatar_ids,[])||
      !same(access.private_read_avatar_ids,[])||access.excluded_namespace_ids.includes(w.namespaceId)||
      access.excluded_record_ids.length) denied();
  return {config,w,access};
}

export function loadNpcProposals(path,runtime,recall) {
  if(!recall?.use||runtime.recoveryOnly) denied();
  const initial=binding(path), {config,w,access}=initial;
  const {scope,namespace_digest,purpose,retention}=config;
  const writer=new GameMemoryOwner(config.writer);
  if(!same(writer.config,w)) denied();
  const j=runtime.j, bindingDigest=hash(initial);
  let closed=false, busy=false;
  function check() {
    if(closed||runtime.recoveryOnly||hash(binding(path))!==bindingDigest) denied();
  }
  async function exclusive(fn) {
    if(busy) fail('npc_proposal_busy',undefined,503);
    busy=true;
    try { check(); return await fn(); } finally { busy=false; }
  }
  function get(id) {
    const job=j.get(collection,identifier(id));
    if(!job||job.binding!==bindingDigest) denied();
    return job;
  }
  function receipt(job) {
    return {proposal_id:job.id,preview_digest:job.preview_digest,state:job.state,
      kind:job.kind,classification:job.classification,purpose,retention,
      receipt:job.receipt??null,revocation:job.revocation??null};
  }
  function save(job,action,request_id) {
    j.capacity({bytes:131072,events:0});
    j.put(collection,job);
    // Only opaque commitments enter the local event stream. No outbox row.
    runtime.event('npc_proposal_'+action,{proposal_id:job.id,state:job.state,
      preview_digest:job.preview_digest,request_digest:hash(request_id)},
      {capture:false,authority:'disposable-owner:npc-review'});
  }
  function once(input,fn) {
    const key='npc-proposal:'+identifier(input.request_id);
    let fresh=false;
    j.transaction(()=>j.once(key,hash({bindingDigest,input}),()=>{
      j.capacity({bytes:4096,events:0});
      fn();fresh=true;return {recorded:true};
    }));
    return fresh;
  }

  // Pin the same source in both the authorized reader and the separate writer.
  // The second recall pass fences changes while awaiting the owner.
  async function page(sequence) {
    check();
    const p=await writer.call('mount',{namespace_id:w.namespaceId,after_sequence:sequence-1,limit:1,
      participant_view:{mode:'participant',project_id:scope.project_id,match_id:scope.match_id,role:npcRole(scope)}});
    check();
    if(p.namespace?.digest!==namespace_digest||p.namespace.owner_avatar_id!==scope.speaker_id||
        p.namespace.namespace_id!==w.namespaceId||p.access_policy?.base_digest!==hash(access)||
        !same(p.owner_revision,p.source_watermark)||p.records?.[0]?.sequence!==sequence) denied();
    return {head:p.owner_revision,record:p.records[0]};
  }
  async function proof(record_id) {
    const result=await recall.use(scope,async context=>{
      const r=context.records.find(x=>x.record_id===record_id);
      if(!r||!same(scope,context.scope)||context.identity.avatar_id!==scope.speaker_id) denied();
      const {head,record}=await page(r.sequence);
      if(!same(pin(record),pin(r))||record.content.text!==r.text) stale();
      return {source:{...pin(r),source:r.source},observed:r.text,head,identity:identityPins(context)};
    });
    check();
    return result;
  }
  // Find the same draft even if the underlying observation was edited.
  // Only the preview commitment includes the source revision and read head,
  // so a revision change cannot silently create a fresh pending operation.
  function draftId({source,kind,text}) {
    return 'npc:'+hash({namespace_digest,scope,record_id:source.record_id,
      kind,text:kind==='observation'?null:text});
  }
  function review(job,p) {
    const {id,kind,classification,text}=job;
    const draft={kind,classification,scope,source:p.source,purpose,retention,text};
    if(!same(p.source,job.source)||p.identity!==job.identity||!same(job.head,p.head)||
      classification!==classifications.get(kind)||id!==draftId(draft)||
      (kind==='observation'&&text!==p.observed)||
      hash({id,bindingDigest,identity:p.identity,head:p.head,draft})!==job.preview_digest) stale();
  }
  async function preview(input) {
    exact(input,['request_id','record_id','kind','text']);
    identifier(input.request_id);
    const classification=classifications.get(input.kind);
    if(!classification||(input.kind==='observation'&&Object.hasOwn(input,'text'))) denied();
    const p=await proof(identifier(input.record_id));
    const body=input.kind==='observation'?p.observed:text(input.text,'proposal',2048);
    const draft={kind:input.kind,classification,scope,source:p.source,purpose,retention,text:body};
    assertSecretFree(draft);
    const id=draftId(draft);
    const preview_digest=hash({id,bindingDigest,identity:p.identity,head:p.head,draft});
    once(input,()=>{
      if(j.get(collection,id)) {
        const previous=get(id);
        if(previous.state!=='pending'||previous.preview_digest!==preview_digest) stale();
        review(previous,p);
        return;
      }
      save({id,preview_digest,state:'pending',binding:bindingDigest,identity:p.identity,
        source:p.source,kind:input.kind,classification,text:body,head:p.head},'preview',input.request_id);
    });
    const job=get(id);
    if(job.state!=='pending'||job.preview_digest!==preview_digest) stale();
    review(job,p);
    return {...receipt(job),...draft};
  }

  function request(job,revoke,head) {
    const {speaker_id,player_id,project_id,match_id}=scope;
    const source=job.source;
    return {namespace_id:w.namespaceId,operation_id:job.id+(revoke?':revoke':':approve'),
      expected_sequence:head.sequence,expected_digest:head.digest,record_id:job.id,
      change_type:revoke?'tombstone':'append',classification:job.classification,
      content:revoke?{}:{text:job.text,kind:job.kind,scope,purpose,retention,preview_digest:job.preview_digest},
      sources:[source.source,{owner:'hapa-second-brain',contract:'hapa.avatar-memory/v1',
        namespace_id:w.namespaceId,id:source.record_id,revision:String(source.sequence),digest:source.digest}],
      reason:revoke?'Explicit encounter withdrawal':'Explicit encounter review',
      related_records:revoke?[job.id,source.record_id].sort():[source.record_id],
      visibility:{shared:false,excluded_avatar_ids:[],project_id,match_id,allowed_roles:[npcRole(scope)]},
      occurred_at:null,task_id:job.id,run_id:null,turn_id:null,parent_event_ids:[],
      about_entity_ids:[speaker_id,player_id].sort(),for_principal_ids:[player_id],claimed_author:null};
  }
  function verify(record,req) {
    if(!record) stale();
    const {digest:result,...other}=record;
    if(!digest(result)||hash(other)!==result||record.owner_avatar_id!==scope.speaker_id||
        record.sequence!==req.expected_sequence+1||record.parent_digest!==req.expected_digest||
        record.request_digest!==hash({request:req,binding:access})||
        !same(Object.fromEntries(Object.keys(req).map(k=>[k,record[k]])),req)) stale();
    return pin(record);
  }
  async function settle(job,req,reconcile,request_id) {
    const revoke=req.change_type==='tombstone';
    if(hash(req)!==job.intent_digest) stale();
    check();
    let response;
    if(reconcile) {
      try {
        response=await writer.call('lookup',{namespace_id:w.namespaceId,operation_id:req.operation_id});
      } catch(error) {
        // Tombstones deliberately disappear from lookup. Only replay the
        // exact withdrawal when its old CAS head can no longer append. A
        // denial alone never counts as proof. Require the original receipt.
        if(!revoke||error.code!=='record_access_denied') throw error;
        check();
        const page=await writer.call('mount',{namespace_id:w.namespaceId,after_sequence:Number.MAX_SAFE_INTEGER,limit:1});
        if(page.namespace?.digest!==namespace_digest||page.access_policy?.digest!==hash(access)||
          !Number.isSafeInteger(page.owner_revision?.sequence)||page.owner_revision.sequence<=req.expected_sequence) stale();
        check();
        response=await writer.call('append',req);
        if(response.status!=='already_committed') stale();
      }
      if(response.status==='not_found') return receipt(job);
    } else {
      try {
        response=await writer.call('append',req);
        runtime.fault('npc_proposal_after_append');
      } catch { return receipt(job); }
    }
    const result=verify(response.record,req);
    check();
    const expected=hash(job);
    delete job.text;
    job.state=revoke?'revoked':'committed';
    job[revoke?'revocation':'receipt']=result;
    j.transaction(()=>{
      if(hash(get(job.id))!==expected) stale();
      save(job,job.state,request_id);
    });
    return receipt(job);
  }
  async function decide(input) {
    exact(input,['request_id','proposal_id','preview_digest','action']);
    const job=get(input.proposal_id), {action,request_id}=input;
    identifier(request_id);
    if(job.preview_digest!==input.preview_digest) stale();
    if(action==='reconcile') {
      once(input,()=>{});
      if(!['outcome_unknown','revocation_unknown'].includes(job.state)) return receipt(job);
      const req=request(job,job.state==='revocation_unknown',job.intent_head);
      return settle(job,req,true,request_id);
    }
    if(action==='reject') {
      once(input,()=>{
        if(job.state!=='pending'||!same(get(job.id),job)) stale();
        delete job.text;
        job.state='rejected';
        save(job,action,request_id);
      });
      return receipt(get(job.id));
    }
    const revoke=action==='revoke';
    if(!revoke&&action!=='approve') denied();
    const expected=revoke?'committed':'pending';
    if(job.state!==expected) {
      // Replay returns current status only. Never re-dispatch a recorded intent.
      once(input,stale);
      return receipt(job);
    }
    let head;
    if(revoke) {
      // Withdrawal must still be possible after a game audience expires.
      const current=await page(job.receipt.sequence);
      if(!same(pin(current.record),job.receipt)) stale();
      head=current.head;
    } else {
      const p=await proof(job.source.record_id);
      review(job,p);
      head=p.head;
    }
    const req=request(job,revoke,head);
    const fresh=once(input,()=>{
      if(!same(get(job.id),job)) stale();
      job.state=revoke?'revocation_unknown':'outcome_unknown';
      job.intent_head=head;
      job.intent_digest=hash(req);
      save(job,action,request_id);
    });
    return fresh?settle(job,req,false,request_id):receipt(get(job.id));
  }

  // Only trusted in-process consumers can see an accepted memory. Authorize
  // again on return so a revoked grant or corrected owner record suppresses it.
  async function use(id,consume) {
    const job=get(id);
    if(job.state!=='committed') denied();
    const result=await recall.use(scope,async context=>{
      const source=context.records.find(r=>r.record_id===job.source.record_id);
      if(!source||!same(scope,context.scope)||identityPins(context)!==job.identity||
          !same(pin(source),pin(job.source))) denied();
      const {record}=await page(job.receipt.sequence);
      if(!same(pin(record),job.receipt)) stale();
      return consume(structuredClone(record.content));
    });
    check();
    return result;
  }

  // Trusted review only, inside one fenced NpcRecall.use. Resolve just the
  // selected pins. Never send pending draft text to history or from the DB.
  async function historyEvidence(context,ids) {
    if(!same(scope,context.scope)||!Array.isArray(ids)||ids.length>25) denied();
    const result=new Map();
    const query=j.db.prepare("SELECT json_remove(body,'$.text') body FROM objects WHERE kind=? AND id=?");
    const identity=identityPins(context);
    let head;
    for(const id of new Set(ids)) {
      const row=query.get(collection,identifier(id));
      if(!row) continue;
      const job=JSON.parse(row.body);
      if(job.binding!==bindingDigest||job.id!==id||job.identity!==identity||
          !['committed','pending','outcome_unknown'].includes(job.state)) continue;
      const source=context.records.find(r=>r.record_id===job.source.record_id);
      if(!source||!same(pin(source),pin(job.source))||!same(source.source,job.source.source)) continue;
      if(job.state==='committed'||!head) {
        const expected=job.state==='committed'?job.receipt:job.source;
        let current;
        try {current=await page(expected.sequence);}
        catch(error) {
          check();
          if(error.code==='npc_proposal_denied') continue;
          throw error;
        }
        if(!same(pin(current.record),pin(expected))) continue;
        if(head&&!same(head,current.head)) stale();
        head=current.head;
      }
      const state=job.state==='pending'&&!same(job.head,head)?'stale':job.state;
      result.set(id,{state,kind:job.kind,head,source:pin(source),receipt:job.receipt});
    }
    check();
    return result;
  }
  return {
    get busy(){return busy;},
    preview:input=>exclusive(()=>preview(structuredClone(input))),
    decide:input=>exclusive(()=>decide(structuredClone(input))),
    status:input=>exclusive(()=>{exact(input,['proposal_id']);return receipt(get(input.proposal_id));}),
    use:(id,consume)=>exclusive(()=>use(id,consume)),
    historyBinding(rt,reader) {
      check();
      if(rt!==runtime||reader!==recall) denied();
      return bindingDigest;
    },
    historyEvidence:(context,ids)=>exclusive(()=>historyEvidence(context,ids)),
    async close(){closed=true;await writer.close();}
  };
}
