import {hash} from './contract.mjs';

const unavailable=()=>({status:'comparison_unavailable'});
const identity=(namespace,owner,record)=>hash([namespace,owner,record]);

// Retain the two most recent opted-in compilations for one exact mount/purpose.
// Keys are derived from source identity. Historical names, bodies and content digests stay out.
export class ContextComparison {
 remember(mount,request,context){
  const key=hash([mount.id,request]);
  if(key!==this.key){this.key=key;this.pair=[];}
  let records=null;
  if(Array.isArray(context.dependencies)&&context.dependencies.length<=256){
   records=new Map();
   for(const dep of context.dependencies){
    const shared=dep.namespace_id!==undefined;
    const namespace=shared?dep.namespace_id:mount.namespace_id;
    const owner=shared?dep.owner_avatar_id:mount.avatar_id;
    const record=shared?dep.record_id:dep.id;
    if(![namespace,owner,record].every(v=>typeof v==='string'&&v.length>0&&v.length<=256)
      ||!Number.isSafeInteger(dep.revision)||dep.revision<0){records=null;break;}
    const id=identity(namespace,owner,record);
    if(records.has(id)&&records.get(id)!==dep.revision){records=null;break;}
    records.set(id,dep.revision);
   }
  }
  this.pair=[...this.pair.slice(-1),records];
 }

 async read(reader,historical,current,request,shared){
  if(!reader||historical.fixture||current.fixture||historical.avatar_id!==current.avatar_id
    ||historical.namespace_id!==current.namespace_id||current.avatar_id!==reader.config.avatarId
    ||current.namespace_id!==reader.config.namespaceId)return unavailable();
  if(this.key!==hash([historical.id,request])||this.pair?.length!==2||this.pair.includes(null))return unavailable();
  try{
   // Only ask for the caller's current selections. Never look up an old receipt ID.
   const authorPage=p=>p.access_policy?.view?.mode==='author'&&p.access_policy.digest===current.policy_revision;
   const primary=p=>authorPage(p)&&p.namespace?.namespace_id===current.namespace_id
      &&p.namespace.owner_avatar_id===current.avatar_id;
   if(!primary(await reader.page(0,1)))return unavailable();
   if(!Array.isArray(shared)||shared.length>2||new Set(shared).size!==shared.length||shared.includes(current.namespace_id))return unavailable();
   // Do not send a historical or no-longer-listed namespace to a record lookup.
   const listed=new Set();
   let cursor='';
   for(let page=0;listed.size<shared.length&&page<5;page++){
    const directory=await reader.discover(cursor,20);
    for(const entry of directory.namespaces)if(shared.includes(entry.namespace_id))listed.add(entry.namespace_id);
    if(!directory.next_after)break;
    if(page===4&&listed.size<shared.length)return unavailable();
    cursor=directory.next_after;
   }
   const selected=shared.filter(ns=>listed.has(ns));
   const owner=await reader.context(request,50,selected);
   if(!primary(owner))return unavailable();
   const pages=owner.shared_contexts??[];
   if(pages.length!==selected.length||pages.some((p,i)=>p.namespace.namespace_id!==selected[i]
      ||!authorPage(p)||p.namespace.trust_domain_id!==owner.namespace.trust_domain_id
      ||hash(p.access_policy.view)!==hash(owner.access_policy.view)))return unavailable();
   const [before,after]=this.pair,changes=[],seen=new Set();
   for(const page of [owner,...pages]){
    const {namespace_id,owner_avatar_id}=page.namespace;
    for(const r of [...page.mandatory_records,...page.records]){
     if(r.owner_avatar_id!==owner_avatar_id)continue;
     if(r.namespace_id!==namespace_id&&!(page===owner&&r.namespace_id===undefined))continue;
     const id=identity(namespace_id,owner_avatar_id,r.record_id);
     if(seen.has(id))continue;
     seen.add(id);
     const from=before.get(id)??null,to=after.get(id)??null;
     if(from===to)continue;
     changes.push({namespace_id,owner_avatar_id,record_id:r.record_id,
      change:from===null?'added':to===null?'omitted':'revised',before_revision:from,after_revision:to});
    }
   }
   // Recheck policy after all owner reads, before returning any record identities.
   if(!primary(await reader.page(0,1)))return unavailable();
   return {status:'compared',scope:historical.policy_revision===current.policy_revision
    ?'current owner-visible records':'policy changed; current owner-visible records',changes};
  }catch{return unavailable();}
 }
}
