import {exact,hash,identifier,text} from './contract.mjs';

const schema='hapa.context-changes/v1';
const maxRecords=256, maxChanges=32;
const digest=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const count=value=>Number.isSafeInteger(value)&&value>=0;
const equal=(a,b)=>hash(a)===hash(b);
function requireMatch(valid){if(!valid)throw Error('incompatible_context_manifest');}
function unavailable(truncated=false){
 return {schema,status:'unavailable',changes:[],no_longer_visible:null,
  omissions:{owner:null,selection:null,budget:null},truncated};
}

// Only material returned by the current owner call can name a record.
// Previous manifests retain opaque keys and revision metadata, never the
// request, namespace, record ID, messages, memory bodies or source pointers.
export class ContextChanges {
 #previous=null;
 clear(){this.#previous=null;}
 compare(input,mount,owner,context){
  const last=this.#previous;
  this.clear();
  try{
   exact(input,['mount_id','profile_id','request','correction','skill_ids','shared_namespace_ids']);
   const {request,correction=null,skill_ids=[],shared_namespace_ids=[]}=input;
   text(request,'request',8000);
   if(correction!==null)text(correction,'correction',8000);
   requireMatch(Array.isArray(skill_ids)&&skill_ids.length<=4&&Array.isArray(shared_namespace_ids)&&shared_namespace_ids.length<=2);
   skill_ids.forEach(identifier);shared_namespace_ids.forEach(identifier);
   requireMatch(mount.fixture===false&&identifier(input.mount_id)===mount.id&&
    identifier(input.profile_id)===context.profile_id&&digest(context.profile_digest)&&
    context.inference_performed===false&&context.remote_export===false&&!context.participant_view&&
    owner.namespace.owner_avatar_id===mount.avatar_id&&owner.namespace.namespace_id===mount.namespace_id&&
    owner.access_policy.view.mode==='author'&&owner.access_policy.digest===mount.policy_revision&&
    digest(mount.policy_revision)&&context.policy_digest===mount.policy_revision&&
    context.namespace_id===mount.namespace_id&&equal(context.owner_revision,owner.owner_revision)&&
    equal(context.source_watermark,owner.source_watermark));
   const search=owner.retrieval_query;
   requireMatch(search?.original_digest===hash(request)&&search.search_digest===hash(request.replace(/[\r\n\t]/g,' '))&&
    search.truncated===false&&equal(search,context.retrieval_query));
   const shared=owner.shared_contexts??[],sources=context.shared_sources??[];
   requireMatch(Array.isArray(shared)&&shared.length===shared_namespace_ids.length&&
    Array.isArray(sources)&&sources.length===shared.length);
   const namespaces=new Set(),scopePages=[],required=[],optional=[],seen=new Set();
   let unselected=0;
   for(const [i,page] of [owner,...shared].entries()){
    const ns=page.namespace,head=page.owner_revision;
    requireMatch(page.ok===true&&page.contract==='hapa.avatar-memory/v1'&&page.canonical_owner==='hapa-second-brain'&&
     page.access_policy.digest===mount.policy_revision&&equal(page.access_policy.view,owner.access_policy.view)&&
     identifier(ns.namespace_id)===(i?shared_namespace_ids[i-1]:mount.namespace_id)&&!namespaces.has(ns.namespace_id)&&
     identifier(ns.trust_domain_id)===owner.namespace.trust_domain_id&&digest(ns.digest)&&
     count(head.sequence)&&(head.sequence===0?head.digest===null:digest(head.digest))&&equal(head,page.source_watermark));
    if(i){
     const source=sources[i-1];
     requireMatch(source.namespace_id===ns.namespace_id&&source.owner_avatar_id===ns.owner_avatar_id&&
      source.policy_digest===mount.policy_revision&&equal(source.owner_revision,head)&&equal(source.source_watermark,head));
    }
    namespaces.add(ns.namespace_id);
    scopePages.push({namespace:ns.digest,actor:ns.owner_avatar_id,selection:page.selection_profile});
    const omitted=page.omissions?.eligible_unselected;
    unselected=unselected!==null&&count(omitted)&&count(unselected+omitted)?unselected+omitted:null;
    requireMatch(Array.isArray(page.records)&&Array.isArray(page.mandatory_records));
    if(page.records.length>50||seen.size+page.records.length+page.mandatory_records.length>maxRecords)
     return unavailable(true);
    const positions=new Set();
    for(const [rows,destination] of [[page.mandatory_records,required],[page.records,optional]]){
     for(const row of rows){
      requireMatch(row.namespace_id===ns.namespace_id&&row.owner_avatar_id===ns.owner_avatar_id&&
       row.trust_domain_id===ns.trust_domain_id&&row.change_type!=='tombstone'&&
       count(row.sequence)&&row.sequence>0&&row.sequence<=head.sequence&&!positions.has(row.sequence)&&digest(row.digest));
      positions.add(row.sequence);
      const id=i?'shared:'+hash({namespace:ns.namespace_id,record:identifier(row.record_id)}):identifier(row.record_id);
      requireMatch(!seen.has(id));seen.add(id);
      destination.push({source:i?'shared':'owned',id,revision:row.sequence,digest:row.digest,
       ...(i?{namespace_id:ns.namespace_id,record_id:row.record_id,owner_avatar_id:ns.owner_avatar_id}:{})});
     }
    }
   }
   const selection=context.omitted_for_selection??0,budget=context.omitted_for_budget;
   requireMatch(context.mandatory_count===required.length&&count(selection)&&selection<=optional.length&&count(budget)&&
    Array.isArray(context.selected_ids)&&context.selected_ids.length+budget+selection===optional.length&&
    Array.isArray(context.dependencies)&&context.dependencies.length===required.length+context.selected_ids.length);
   const selected=new Set(context.selected_ids);
   const eligible=optional.length-selection;
   requireMatch(equal(optional.slice(0,eligible).filter(r=>selected.has(r.id)).map(r=>r.id),context.selected_ids));
   const scope=hash({mount:mount.id,instance:mount.actor_instance,avatar:mount.avatar_id,policy:mount.policy_revision,
    request:hash(request),correction:correction===null?null:hash(correction),skill_ids,skills:context.skill_mount_digest,
    profile:context.profile_id,profile_digest:context.profile_digest,shared_namespace_ids,scopePages});
   const previous=last?.scope===scope?last.rows:null;
   const rows=new Map(),changes=[];
   let position=0,overlap=0;
   for(const [i,row] of [...required,...optional].entries()){
    const reason=i<required.length?'required':selected.has(row.id)?'selected':
     i-required.length>=eligible?'selection_limit':'token_budget';
    const included=reason==='required'||reason==='selected';
    const {source,...dependency}=row;
    if(included)requireMatch(equal(context.dependencies[position++],dependency));
    const {id,revision,digest:commitment}=row;
    const key=hash({source,id});
    rows.set(key,{revision,commitment,included,reason});
    if(!previous)continue;
    const old=previous.get(key);
    if(old){
     overlap++;
     requireMatch(old.revision<=revision&&(old.revision!==revision||old.commitment===commitment));
     if(old.revision===revision&&old.reason===reason)continue;
    }
    changes.push({source,id,change:!old?'added':old.revision!==revision?'revised':included?'included':'omitted',
     previous_revision:old?.revision??null,revision,included,reason});
   }
   this.#previous={scope,rows};
   return {schema,status:previous?'compared':'baseline',changes:changes.slice(0,maxChanges),
    no_longer_visible:previous?previous.size-overlap:null,omissions:{owner:unselected,selection,budget},
    truncated:changes.length>maxChanges};
  }catch{
   // A malformed, stale or untrusted receipt invalidates the baseline. Do not
   // echo errors or fall back to the last authorized set on a failed check.
   return unavailable();
  }
 }
}
