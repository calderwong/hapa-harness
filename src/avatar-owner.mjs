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
