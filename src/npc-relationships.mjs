import {lstatSync} from 'node:fs';
import {basename,dirname,join,resolve} from 'node:path';
import {OwnerCommandTransport} from './capture-owner.mjs';
import {exact,fail,hash,identifier} from './contract.mjs';
import {readAudience} from './npc-recall.mjs';

const collection='npc-relationship';
const denied=()=>fail('npc_relationship_denied',undefined,403);
const stale=()=>fail('npc_relationship_stale',undefined,409);
const digest=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const same=(a,b)=>hash(a)===hash(b);
const verified=({digest:stored,...data})=>digest(stored)&&hash(data)===stored;
const dimensions=['trust','tension','loyalty'];

function binding(path,proposalPath,runtime) {
  const dir=dirname(path);
  if(path!==resolve(path)||!basename(dir).startsWith('hapa-harness-npc-')||
      runtime.recoveryOnly||runtime.j.root!==join(dir,'state')) denied();
  const inside=file=>{
    if(typeof file!=='string'||dirname(file)!==dir||resolve(file)!==file) denied();
    const s=lstatSync(file);
    if(s.uid!==process.getuid()||s.mode&0o077||!s.isFile()||s.nlink!==1) denied();
  };
  const st=lstatSync(dir);
  if(!st.isDirectory()||st.mode&0o077||st.uid!==process.getuid()) denied();
  inside(path);
  const config=readAudience(path);
  exact(config,['proposal_config','writer','relationship_id','target_avatar_id']);
  if(config.proposal_config!==proposalPath) denied();
  inside(proposalPath);inside(config.writer);
  const proposal=readAudience(proposalPath);
  inside(proposal.writer);
  const owner=readAudience(proposal.writer),writer=readAudience(config.writer);
  const actor=identifier(proposal.scope.speaker_id);
  const target=identifier(config.target_avatar_id);
  identifier(config.relationship_id);
  if(actor===target||target===proposal.scope.player_id||!Array.isArray(proposal.scope.listener_ids)||
      !proposal.scope.listener_ids.includes(target)||
      proposal.purpose!=='encounter-memory'||proposal.retention!=='until-revoked'||
      !digest(proposal.namespace_digest)||owner.db!==join(dir,'owner.db')||owner.integration!=='disposable-owner'||
      owner.namespaceId!=='avatar:'+actor||owner.avatarId!==actor||basename(owner.script)!=='avatar_memory.py'||
      owner.accessFile===writer.accessFile||!same(writer,{...owner,accessFile:writer.accessFile,
        script:join(dirname(owner.script),'builder_memory.py')})) denied();
  inside(owner.db);inside(owner.accessFile);inside(writer.accessFile);
  const access=readAudience(writer.accessFile);
  if(!same(access,readAudience(owner.accessFile))||access.producer?.origin!=='fixture'||
      access.view?.mode!=='author'||access.principal_id!==owner.principalId||
      access.acting_avatar_id!==actor||!same(access.write_avatar_ids,[actor])||
      !same(access.private_read_avatar_ids,[])||!same(access.canon_write_avatar_ids,[])||
      access.excluded_record_ids.length||access.excluded_namespace_ids.includes(owner.namespaceId)) denied();
  return {config,proposal,owner,writer,access};
}

function metrics(value) {
  const result={};
  for(const key of dimensions) {
    if(!Number.isInteger(value[key])||Math.abs(value[key])>10) denied();
    result[key]=value[key];
  }
  return result;
}

// Only an existing, unambiguous private edge is editable. Builder's interface
// is a whole projection replacement. Keep its current data in memory only,
// accept no client Mind, and constrain the fixture to stable, flat identities.
function select(mind,direction) {
  if(!Array.isArray(mind.relationships)||Buffer.byteLength(JSON.stringify(mind))>131072) denied();
  for(const items of Object.values(mind)) {
    if(!Array.isArray(items)||!items.length||items.length>32) denied();
    const ids=new Set();
    for(const row of items) {
      const id=identifier(row.id);
      if(ids.has(id)||Buffer.byteLength(JSON.stringify(row))>48000) denied();
      ids.add(id);
    }
  }
  const {relationship_id,target_avatar_id}=direction;
  const matches=mind.relationships.filter(e=>e.id===relationship_id||e.targetAvatarId===target_avatar_id);
  const edge=matches[0];
  if(matches.length!==1||edge.id!==relationship_id||edge.targetAvatarId!==target_avatar_id||
      edge.status!=='active'||edge.visibility!=='private'||!['perspective','disputed'].includes(edge.classification)) denied();
  return {edge,current:{...metrics(edge),classification:edge.classification}};
}

export function loadNpcRelationships(path,runtime,proposals,proposalPath) {
  if(!proposals?.use||!proposals?.status) denied();
  const initial=binding(path,proposalPath,runtime);
  const {config,proposal,owner,access}=initial;
  const bindingDigest=hash(initial);
  const {relationship_id,target_avatar_id}=config;
  const speaker_id=owner.avatarId, direction={speaker_id,target_avatar_id,relationship_id};
  const ref={namespace_id:owner.namespaceId,avatar_id:speaker_id};
  const record_id='builder:'+speaker_id+':'+hash({collection:'/mind/relationships',source_id:relationship_id}).slice(0,32);
  const builder=new OwnerCommandTransport(config.writer,{commands:['snapshot','replace'],
    contract:'hapa.builder-memory/v1',configKeys:['avatarId']});
  const brain=new OwnerCommandTransport(proposal.writer,{commands:['mount','lookup'],
    contract:'hapa.avatar-memory/v1',configKeys:['avatarId']});
  if(!same(brain.config,owner)||!same(builder.config,initial.writer)) denied();
  const j=runtime.j;
  let busy=false,closed=false;
  function check() {
    if(closed||bindingDigest!==hash(binding(path,proposalPath,runtime))) denied();
  }
  async function exclusive(input,fn) {
    if(busy) fail('npc_relationship_busy',undefined,503);
    busy=true;
    try{check();return await fn(structuredClone(input));}finally{busy=false;}
  }
  function get(id) {
    const job=j.get(collection,identifier(id));
    if(!job||job.binding!==bindingDigest) denied();
    return job;
  }
  function result(job) {
    const {id,proposal_id,change,before,after,state,preview_digest,receipt=null}=job;
    return {...direction,review_id:id,proposal_id,change,before,after,state,preview_digest,receipt};
  }
  async function authorizedResult(job) {
    // A journal receipt alone cannot resurrect scores after withdrawal.
    await proposals.use(job.proposal_id,()=>true);
    if(job.inherited_from) await proposals.use(job.inherited_from,()=>true);
    check();
    return result(job);
  }
  function save(job,request_id) {
    j.capacity({bytes:131072,events:0});
    j.put(collection,job);
    runtime.event('npc_relationship_review',{review_id:job.id,state:job.state,
      request_digest:hash(request_id),preview_digest:job.preview_digest},
      {capture:false,authority:'disposable-owner:npc-relationship'});
  }
  // Never let another proposal advance this same edge before the host can
  // verify an interrupted write. Keep the original review available by ID.
  function checkFence() {
    if(j.get('npc-relationship-fence',record_id)?.state==='outcome_unknown')
      fail('npc_relationship_reconciliation_required',undefined,409);
  }
  function fence(job) {
    j.put('npc-relationship-fence',{id:record_id,review_id:job.id,state:job.state});
  }
  function once(input,apply) {
    let fresh=false;
    j.transaction(()=>j.once('npc-relationship:'+identifier(input.request_id),hash({bindingDigest,input}),()=>{
      j.capacity({bytes:4096,events:0});
      apply();fresh=true;return {recorded:true};
    }));
    return fresh;
  }
  async function snapshot() {
    check();
    const {owner:stamp,mind}=await builder.call('snapshot',ref);
    check();
    if(stamp.owner!=='hapa-second-brain'||stamp.avatar_id!==speaker_id||stamp.namespace_id!==ref.namespace_id||
       stamp.policy_digest!==hash(access)||!digest(stamp.receipt_digest)||stamp.projection_digest!==hash(mind)||
       !Number.isSafeInteger(stamp.revision.sequence)||!digest(stamp.revision.digest)) stale();
    return {stamp,mind,...select(mind,direction)};
  }
  // The proposals consumer is read-only. Return only the source pins and the
  // Builder snapshot to the host. Never place the proposal body in the Mind.
  async function inspectCurrent(proposal_id) {
    const accepted=await proposals.status({proposal_id:identifier(proposal_id)});
    if(accepted.state!=='committed'||accepted.receipt.record_id!==proposal_id) denied();
    // A second proposal is not permission to read a withdrawn prior edge.
    // Keep the two source reads sequential. Neither consumer may write.
    const currentFence=()=>j.get('npc-relationship-fence',record_id)??null;
    const latest=currentFence();
    if(latest&&latest.state!=='committed') stale();
    const active=latest?get(latest.review_id):null;
    if(active&&active.state!=='committed') stale();
    const plan=await proposals.use(proposal_id,async content=>{
      if(!same(content.scope,proposal.scope)||content.preview_digest!==accepted.preview_digest||
          content.purpose!==proposal.purpose||content.retention!==proposal.retention) denied();
      check();
      const {record}=await brain.call('lookup',{namespace_id:ref.namespace_id,operation_id:proposal_id+':approve'});
      if(!record||!verified(record)||record.record_id!==proposal_id||record.digest!==accepted.receipt.digest||
         record.sequence!==accepted.receipt.sequence||record.owner_avatar_id!==speaker_id||
         record.namespace_id!==ref.namespace_id||record.authored_by?.id!==speaker_id||
         record.recorded_by!==access.principal_id||record.producer?.origin!=='fixture'||
         !same(record.for_principal_ids,[proposal.scope.player_id])||record.visibility?.shared!==false||
         !same(record.content,content)||record.classification!==accepted.classification||
         record.sources?.length!==2||record.sources[0].owner!==proposal.scope.project_id||
         record.sources[1].owner!=='hapa-second-brain'||record.sources[1].namespace_id!==ref.namespace_id) denied();
      const source={proposal_id,pin:accepted.receipt,event:record.sources[0],observation:record.sources[1],
        author:record.authored_by,recorded_by:record.recorded_by};
      const key=hash({record_id,namespace:proposal.namespace_digest,event_id:source.event.id,project:source.event.owner});
      const previous=j.get('npc-relationship-source',key);
      const snap=await snapshot();
      const expected=active?.receipt??previous;
      if(previous&&active&&previous.review_id!==active.id) stale();
      if(expected) {
        // A later edit could restore exactly the same scores. Compare the
        // actual current owner record too, not just the displayed numbers.
        const page=await brain.call('mount',{namespace_id:ref.namespace_id,after_sequence:expected.sequence-1,limit:1});
        const current=page.records?.[0];
        if(!same(page.owner_revision,snap.stamp.revision)||current?.record_id!==record_id||
           current.sequence!==expected.sequence||current.digest!==expected.digest||
           !same(snap.edge,current.content.legacy_value)) stale();
      }
      const version_digest=hash({bindingDigest,source,stamp:snap.stamp,previous});
      return {...snap,source,key,previous,version_digest};
    });
    if(active&&active.proposal_id!==proposal_id) {
      await proposals.use(active.proposal_id,()=>true);
      plan.inherited_from=active.proposal_id;
    }
    if(!same(latest,currentFence())) stale();
    check();
    return plan;
  }
  async function inspect(input) {
    exact(input,['proposal_id']);
    checkFence();
    const {current,stamp,version_digest,previous}=await inspectCurrent(input.proposal_id);
    return {...direction,current,revision:stamp.revision,version_digest,applied:!!previous};
  }
  function draft(plan,change,values) {
    const {source,current:before,version_digest,previous,stamp,edge,key}=plan;
    if(change==='apply') {
      if(previous||before.classification!=='perspective') denied();
    } else if(change==='correct'||change==='dispute') {
      if(!previous||previous.proposal_id!==source.proposal_id||previous.edge_digest!==hash(edge)) stale();
    } else denied();
    const after=change==='dispute'?{...before,classification:'disputed'}:{...metrics(values),classification:'perspective'};
    if(same(before,after)) denied();
    Object.assign(edge,after);
    const proof={source,change,version_digest,before,after,prior:stamp,prior_review:previous?.review_id??null,
      edge_digest:hash(edge),projection_digest:hash(plan.mind),key};
    const preview_digest=hash(proof);
    return {...proof,id:'relation:'+preview_digest,binding:bindingDigest,proposal_id:source.proposal_id,
      ...(plan.inherited_from?{inherited_from:plan.inherited_from}:{}),
      preview_digest,state:'pending'};
  }
  async function preview(input) {
    exact(input,['request_id','proposal_id','version_digest','change','metrics']);
    identifier(input.request_id);
    checkFence();
    if(input.change==='dispute') {if(Object.hasOwn(input,'metrics')) denied();}
    else {exact(input.metrics,dimensions);metrics(input.metrics);}
    const plan=await inspectCurrent(input.proposal_id);
    if(input.version_digest!==plan.version_digest) stale();
    const job=draft(plan,input.change,input.metrics);
    once(input,()=>{
      checkFence();
      const previous=j.get(collection,job.id);
      if(!previous) save(job,input.request_id);
      else if(!same(previous,job)) stale();
    });
    const stored=get(job.id);
    if(!same(stored,job)) stale();
    return result(stored);
  }

  function request(job,mind) {
    return {...ref,operation_id:job.id,expected_revision:job.prior.revision,
      occurred_at:job.occurred_at,mind};
  }
  // A lost reply can be recovered only from the exact resulting projection
  // and an owner head one past the old CAS. It cannot admit a fresh write.
  async function confirm(job,request_id,receipt) {
    const {stamp,mind,edge}=await snapshot();
    if(stamp.revision.sequence!==job.prior.revision.sequence+1||stamp.projection_digest!==job.projection_digest||
        hash(edge)!==job.edge_digest) stale();
    const req=request(job,mind);
    if(job.request_digest!==hash({request:req,binding:access})) stale();
    if(!receipt) {
      check();
      const replay=await builder.call('replace',req);
      if(replay.status!=='already_committed') stale();
      receipt=replay.receipt;
    }
    if(!verified(receipt)||receipt.digest!==stamp.receipt_digest||receipt.changed_records!==1||
        receipt.namespace_id!==ref.namespace_id||receipt.operation_id!==job.id||receipt.request_digest!==job.request_digest||
        receipt.prior_digest!==job.prior.receipt_digest||receipt.projection_digest!==job.projection_digest||
        receipt.policy_digest!==stamp.policy_digest||receipt.recorded_by!==owner.principalId||
        !same(receipt.owner_revision,stamp.revision)) stale();
    check();
    const page=await brain.call('mount',{namespace_id:ref.namespace_id,after_sequence:job.prior.revision.sequence,limit:1});
    check();
    const record=page.records?.[0];
    if(page.namespace?.digest!==proposal.namespace_digest||!same(page.source_watermark,stamp.revision)||
       !same(page.owner_revision,stamp.revision)||!record||!verified(record)||record.digest!==stamp.revision.digest||
       record.parent_digest!==job.prior.revision.digest||record.sequence!==stamp.revision.sequence||
       record.record_id!==record_id||record.owner_avatar_id!==speaker_id||record.change_type!=='correct'||
       record.classification!==(job.change==='dispute'?'dispute':'inference')||
       record.visibility.shared!==false||!same(record.content.legacy_value,edge)||
       record.content.legacy_pointer!==receipt.layout[record_id]||record.sources.length!==1||
       !same(record.sources[0],{owner:'hapa-avatar-builder',id:job.id,revision:job.occurred_at,digest:job.projection_digest})) stale();
    j.transaction(()=>{
      if(!same(get(job.id),job)) stale();
      job.state='committed';
      job.receipt={record_id,sequence:record.sequence,digest:record.digest,
        builder_receipt:receipt.digest,projection_digest:stamp.projection_digest,owner_revision:stamp.revision};
      job.author={authored_by:record.authored_by,recorded_by:record.recorded_by,
        actor_instance_id:record.actor_instance_id,human_principal_id:record.human_principal_id};
      j.put('npc-relationship-source',{id:job.key,proposal_id:job.proposal_id,review_id:job.id,
        edge_digest:job.edge_digest,sequence:record.sequence,digest:record.digest});
      fence(job);
      save(job,request_id);
    });
    return result(job);
  }
  async function decide(input) {
    exact(input,['request_id','review_id','preview_digest','action']);
    const {action,request_id}=input;
    identifier(request_id);
    const job=get(input.review_id);
    if(job.preview_digest!==input.preview_digest) stale();
    if(action==='reconcile') {
      once(input,()=>{});
      if(job.state!=='outcome_unknown') return authorizedResult(job);
      await authorizedResult(job);
      return confirm(job,request_id);
    }
    if(action==='reject') {
      once(input,()=>{
        if(job.state!=='pending'||!same(get(job.id),job)) stale();
        job.state='rejected';save(job,request_id);
      });
      return authorizedResult(get(job.id));
    }
    if(action!=='approve') denied();
    if(job.state!=='pending') {
      once(input,stale);
      return authorizedResult(job);
    }
    checkFence();
    const plan=await inspectCurrent(job.proposal_id);
    if(plan.version_digest!==job.version_digest||!same(draft(plan,job.change,job.after),job)) stale();
    const fresh=once(input,()=>{
      checkFence();
      if(!same(get(job.id),job)) stale();
      job.occurred_at=new Date(runtime.clock()).toISOString();
      job.request_digest=hash({request:request(job,plan.mind),binding:access});
      job.state='outcome_unknown';
      fence(job);
      save(job,request_id);
    });
    if(!fresh) return authorizedResult(get(job.id));
    check();
    let response;
    try {
      response=await builder.call('replace',request(job,plan.mind));
      runtime.fault('npc_relationship_after_replace');
    } catch(error) {
      if(error.code==='revision_conflict') {
        j.transaction(()=>{
          if(!same(get(job.id),job)) stale();
          job.state='stale';fence(job);save(job,request_id);
        });
        stale();
      }
      return result(job);
    }
    return confirm(job,request_id,response.receipt);
  }
  return {
    get busy(){return busy;},
    inspect:input=>exclusive(input,inspect),
    preview:input=>exclusive(input,preview),
    decide:input=>exclusive(input,decide),
    status:input=>exclusive(input,q=>{exact(q,['review_id']);return authorizedResult(get(q.review_id));}),
    historyBinding(rt,memory) {
      check();
      if(rt!==runtime||memory!==proposals) denied();
      return {scope:structuredClone(proposal.scope),target_avatar_id,binding:bindingDigest,
        fence:j.get('npc-relationship-fence',record_id)??null};
    },
    async close(){closed=true;await builder.close();await brain.close();}
  };
}
