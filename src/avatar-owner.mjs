import {OwnerCommandTransport} from './capture-owner.mjs';
import {fail,hash,identifier} from './contract.mjs';

export class AvatarOwner extends OwnerCommandTransport {
 constructor(configPath){
  super(configPath,{commands:['mount','query','lookup','discover','context'],contract:'hapa.avatar-memory/v1',configKeys:['avatarId','builderUrl','builderOffset']});
  identifier(this.config.avatarId);
  const url=new URL(this.config.builderUrl);
  if(url.protocol!=='http:'||url.hostname!=='127.0.0.1'||url.username||url.password||url.pathname!=='/'||url.search||url.hash)fail('loopback_builder_required');
  if(!Number.isSafeInteger(this.config.builderOffset)||this.config.builderOffset<0)fail('builder_index_offset_required');
 }
 async identity(avatarId){
  if(avatarId!==this.config.avatarId)fail('exact_avatar_unavailable',undefined,404);
  const url=new URL('/api/avatars',this.config.builderUrl);url.search=new URLSearchParams({mode:'index',offset:String(this.config.builderOffset),limit:'1'}).toString();
  const response=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(5000)});
  if(!response.ok)fail('builder_identity_unavailable',undefined,503);
  const chunks=[];let bytes=0;
  for await(const chunk of response.body){bytes+=chunk.byteLength;if(bytes>131072)fail('builder_identity_transport_limit');chunks.push(Buffer.from(chunk));}
  const result=JSON.parse(Buffer.concat(chunks).toString('utf8'));
  const matches=result.avatars?.filter(a=>a.id===avatarId);
  if(result.schemaVersion!=='hapa.avatar-index.v1'||matches?.length!==1||result.avatars.length!==1)fail('builder_exact_identity_mismatch',undefined,409);
  const avatar=matches[0];if(!avatar.updatedAt||avatar.isExternalProjection||avatar.projection?.readOnly)fail('builder_identity_unqualified');
  return {owner:'hapa-avatar-builder',avatar_id:avatar.id,display_name:avatar.primaryName,revision:avatar.updatedAt,digest:hash(avatar),digest_scope:'owner-compact-index-record',source:url.toString(),assets:'owner-routed; no filesystem/image capability granted'};
 }
 async page(after=0,limit=20){
  const result=await this.call('mount',{namespace_id:this.config.namespaceId,after_sequence:after,limit});
  if(result.namespace?.owner_avatar_id!==this.config.avatarId||result.namespace?.namespace_id!==this.config.namespaceId)fail('owner_namespace_identity_mismatch',undefined,409);
  return result;
 }
 async mount(avatarId){const identity=await this.identity(avatarId);const memory=await this.page();return {identity,memory};}
 async discover(after='',limit=20){return this.call('discover',{after,limit});}
 async sharedPage(namespaceId,after=0,limit=20){identifier(namespaceId);return this.call('query',{namespace_id:namespaceId,after_sequence:after,limit});}
 async context(query,limit=50,sharedNamespaces=[],participantView=null){
  if(!Array.isArray(sharedNamespaces)||sharedNamespaces.length>2||new Set(sharedNamespaces).size!==sharedNamespaces.length||sharedNamespaces.includes(this.config.namespaceId))fail('shared_namespace_selection_invalid');
  sharedNamespaces.forEach(identifier);
  // Owner retrieval accepts single-line search text. Preserve the complete task
  // independently in the compiler/journal; only whitespace differs for search.
  const search=typeof query==='string'?query.replace(/[\r\n\t]/g,' '):query;
  const scope=participantView?{participant_view:participantView}:{};
  const result=await this.call('context',{namespace_id:this.config.namespaceId,query:search,limit,...scope});
  const shared=[];
  for(const namespaceId of sharedNamespaces){const page=await this.call('context',{namespace_id:namespaceId,query:search,limit,...scope});if(page.namespace?.namespace_id!==namespaceId||page.access_policy.digest!==result.access_policy.digest)fail('shared_policy_changed',undefined,409);shared.push(page);}
  return {...result,...(shared.length?{shared_contexts:shared}:{}),retrieval_query:{transform:'line-whitespace-to-space/v1',original_digest:hash(query),search_digest:hash(search),truncated:false}};
 }
}

// The canonical query selects sequence > after_sequence. The highest safe
// cursor gives us the authenticated head without retrieving a memory page.
// Reject surprising results rather than falling back to an ordinary read.
export async function namespaceHead(owner,namespace_id,avatar_id,view=null){
 identifier(namespace_id);identifier(avatar_id);
 const p=await owner.call('query',{namespace_id,after_sequence:Number.MAX_SAFE_INTEGER,limit:1,
  ...(view?{participant_view:view}:{})});
 const ns=p?.namespace,head=p?.source_watermark,policy=p?.access_policy;
 const digest=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
 if(p?.ok!==true||p.contract!=='hapa.avatar-memory/v1'||p.canonical_owner!=='hapa-second-brain'||
   p.freshness!=='transaction_snapshot'||ns?.namespace_id!==namespace_id||ns.owner_avatar_id!==avatar_id||
   !digest(ns.digest)||!ns.trust_domain_id||!digest(policy?.digest)||!policy.view||
   (view&&(!digest(policy.base_digest)||hash(policy.view)!==hash(view)))||
   !Number.isSafeInteger(head?.sequence)||head.sequence<0||(head.sequence? !digest(head.digest):head.digest!==null)||
   !p.owner_revision||hash(head)!==hash(p.owner_revision)||
   !Array.isArray(p.records)||p.records.length||p.next_after_sequence!==null||p.omitted_candidates!==0)
  fail('memory_scope_unverified',undefined,409);
 return {namespace_digest:ns.digest,domain:ns.trust_domain_id,head,policy};
}

// The configured operator may verify a proposed pairing before mounting
// either Avatar or letting the game offer them a seat. This gives no right
// to read a record, write a proposal or impersonate the other speaker.
export async function memoryScope(owner,{namespace_id,avatar_id}){
 const {namespaceId,avatarId}=owner.config;
 if(namespace_id===namespaceId||avatarId===avatar_id)fail('distinct_namespace_required');
 const own=await namespaceHead(owner,namespaceId,avatarId);
 const shared=await namespaceHead(owner,namespace_id,avatar_id);
 if(own.domain!==shared.domain||own.namespace_digest===shared.namespace_digest||
    own.policy.digest!==shared.policy.digest||hash(own.policy.view)!==hash(shared.policy.view))
  fail('memory_scope_changed',undefined,409);
 return {schema:'hapa.memory-scope/v1',same_domain:true,distinct_owners:true,policy_view:own.policy.view.mode,
   owned_revision:own.head.sequence,shared_revision:shared.head.sequence,record_bodies_returned:0,
   grant_issued:false,speaker_admitted:false,game_access_checked:false};
}

export async function verifyPreparedAccess(reader,owner,view){
 for(const page of [owner,...(owner.shared_contexts??[])]){
  const ns=page.namespace;
  const now=await namespaceHead(reader,ns.namespace_id,ns.owner_avatar_id,view);
  if(now.namespace_digest!==ns.digest||now.domain!==ns.trust_domain_id||
     now.policy.digest!==page.access_policy.digest||hash(now.head)!==hash(page.source_watermark))
   fail('prepared_access_changed','The source or permission changed during preparation. Prepare again.',409);
 }
}
