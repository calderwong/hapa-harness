import {openSync,closeSync,fstatSync,readSync,constants,realpathSync} from 'node:fs';
import {isAbsolute,join} from 'node:path';
import {exact,identifier,hash,fail,text} from './contract.mjs';

const v1='hapa.skill-mount/v1',v2='hapa.skill-mount/v2';
function canonicalPath(path){
 try{if(realpathSync(path)===path)return path;}catch{}
 fail('skill_source_boundary');
}
function bounded(path,max,privateFile=false){
 if(typeof path!=='string'||!isAbsolute(path))fail('skill_absolute_path_required');
 if(!privateFile)canonicalPath(path);
 let fd;
 try{
  fd=openSync(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
  const s=fstatSync(fd);
  if(!s.isFile()||s.size>max||(privateFile&&((s.mode&0o077)||s.uid!==process.getuid())))fail('skill_source_boundary');
  const bytes=Buffer.alloc(s.size+1);
  let n=0,read;
  while(n<bytes.length&&(read=readSync(fd,bytes,n,bytes.length-n,null)))n+=read;
  if(n!==s.size)fail('skill_source_boundary');
  const body=bytes.toString('utf8',0,n);
  if(!Buffer.from(body,'utf8').equals(bytes.subarray(0,n)))fail('skill_utf8_required');
  return body;
 }catch(error){
  if(error.code==='skill_utf8_required')throw error;
  fail('skill_source_boundary');
 }finally{if(fd!==undefined)closeSync(fd);}
}
function parse(raw){
 try{return JSON.parse(raw);}catch{fail('skill_mount_contract');}
}
function within(root,relative){
 if(typeof relative!=='string'||relative.length>1024||/[\\:\x00-\x1f]/.test(relative)||
    relative.split('/').some(part=>!part||part==='.'||part==='..'))fail('skill_relative_path_required');
 return join(root,relative);
}
function qualify(owner,id){
 if(identifier(id).includes(':'))fail('skill_local_id');
 return identifier(owner+':'+id);
}
const sha=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);

// A portable catalog can describe text but cannot select a root, an Avatar,
// a tool or a grant. Normalize each owner into the same selection path as v1.
function portable(binding){
 exact(binding,['contract','avatar_id','catalogs']);
 identifier(binding.avatar_id);
 if(!Array.isArray(binding.catalogs)||binding.catalogs.length>16)fail('skill_mount_bound');
 const skills=[],documents=[],owners=new Set();
 let bytes=0;
 for(const host of binding.catalogs){
  exact(host,['owner','root','manifest','sha256','skill_ids']);
  const {owner,root,manifest,sha256,skill_ids}=host;
  identifier(owner);
  if(owners.has(owner)||typeof root!=='string'||!isAbsolute(root)||!sha(sha256)||
     !Array.isArray(skill_ids)||skill_ids.length>16||new Set(skill_ids).size!==skill_ids.length)fail('skill_catalog_binding');
  owners.add(owner);
  const path=within(root,manifest);
  if(!skill_ids.length)continue;
  canonicalPath(root);
  const raw=bounded(path,32768);
  bytes+=Buffer.byteLength(raw);
  if(bytes>262144)fail('skill_mount_bound');
  if(hash(raw)!==sha256)fail('skill_catalog_changed','Requalify the changed skill catalog.',409);
  const catalog=parse(raw);
  exact(catalog,['contract','owner','skills','documents']);
  if(catalog.contract!=='hapa.skill-catalog/v1'||catalog.owner!==owner)fail('skill_catalog_owner');
  if(!Array.isArray(catalog.skills)||catalog.skills.length>16||
     !Array.isArray(catalog.documents)||catalog.documents.length>32)fail('skill_mount_bound');
  const grants=new Set(skill_ids.map(id=>qualify(owner,id))),seen=new Set(),wanted=new Set();
  for(const skill of catalog.skills){
   exact(skill,['id','purpose','entrypoint','document_ids']);
   const id=qualify(owner,skill.id);
   if(seen.has(id))fail('skill_binding');
   seen.add(id);
   if(!grants.delete(id))continue;
   if(!Array.isArray(skill.document_ids)||skill.document_ids.length>32)fail('skill_binding');
   const document_ids=skill.document_ids.map(local=>qualify(owner,local));
   for(const doc of document_ids)wanted.add(doc);
   skills.push({id,owner,source_id:skill.id,catalog_revision:'sha256:'+sha256,purpose:skill.purpose,
    entrypoint:qualify(owner,skill.entrypoint),document_ids});
  }
  if(grants.size)fail('skill_not_granted');
  for(const doc of catalog.documents){
   exact(doc,['id','path','sha256','max_bytes']);
   const id=qualify(owner,doc.id),path=within(root,doc.path);
   if(wanted.has(id))documents.push({...doc,id,owner,path,source_id:doc.id});
  }
 }
 // Host root order must not affect the portable receipt.
 documents.sort((a,b)=>a.owner<b.owner?-1:a.owner>b.owner?1:0);
 return {contract:v2,avatar_id:binding.avatar_id,skills,documents};
}

// A host-selected, hash-pinned textual procedure is not an executable plugin,
// a model-selected file path, a memory assertion or an execution grant.
export class SkillMount {
 constructor(configPath){
  const raw=bounded(configPath,32768,true);this.configPath=configPath;this.bindingDigest=hash(raw);
  const binding=parse(raw),portableBinding=binding?.contract===v2;
  if(portableBinding)canonicalPath(configPath);
  this.config=portableBinding?portable(binding):binding;
  exact(this.config,['contract','avatar_id','skills','documents']);
  if(!portableBinding&&this.config.contract!==v1)fail('skill_mount_contract');identifier(this.config.avatar_id);
  if(!Array.isArray(this.config.skills)||this.config.skills.length>16||!Array.isArray(this.config.documents)||this.config.documents.length>32)fail('skill_mount_bound');
  const docs=new Set();for(const d of this.config.documents){if(!portableBinding)exact(d,['id','owner','path','sha256','max_bytes']);identifier(d.id);identifier(d.owner);
   if(docs.has(d.id)||typeof d.path!=='string'||!isAbsolute(d.path)||!Number.isSafeInteger(d.max_bytes)||d.max_bytes<1||d.max_bytes>131072||!sha(d.sha256))fail('skill_document_binding');
   canonicalPath(d.path);docs.add(d.id);}
  const skills=new Set();for(const s of this.config.skills){if(!portableBinding)exact(s,['id','entrypoint','document_ids','purpose']);identifier(s.id);text(s.purpose,'skill_purpose',2000);
   if(skills.has(s.id)||!Array.isArray(s.document_ids)||s.document_ids.length>32||new Set(s.document_ids).size!==s.document_ids.length||!s.document_ids.includes(s.entrypoint)||s.document_ids.some(id=>!docs.has(id)))fail('skill_binding');skills.add(s.id);}
 }
 refresh(){
  // Only an explicit owner rewrite of the private hash-pinned manifest can
  // admit changed text. A source edit alone still refuses. Each mount takes
  // one fully validated snapshot; active task contexts remain immutable.
  if(this.config.contract===v1&&hash(bounded(this.configPath,32768,true))===this.bindingDigest)return;
  const next=new SkillMount(this.configPath);
  if(next.config.avatar_id!==this.config.avatar_id)fail('skill_avatar_binding_changed');
  this.config=next.config;this.bindingDigest=next.bindingDigest;
 }
 inventory(){this.refresh();return this.config.skills.map(s=>({id:s.id,...identity(s),purpose:s.purpose,status:'available_text; not an execution grant',document_ids:[...s.document_ids]}));}
 mount(avatarId,ids){
  this.refresh();
  if(avatarId!==this.config.avatar_id)fail('skill_avatar_mismatch');
  if(!Array.isArray(ids)||ids.length>4||new Set(ids).size!==ids.length)fail('skill_selection_bound');
  const selected=ids.map(id=>{const s=this.config.skills.find(v=>v.id===id);if(!s)fail('skill_not_granted');return s;});
  const wanted=new Set(selected.flatMap(s=>s.document_ids));let bytes=0;
  const documents=this.config.documents.filter(d=>wanted.has(d.id)).map(d=>{
   const body=bounded(d.path,d.max_bytes);if(hash(body)!==d.sha256)fail('skill_source_changed','Requalify the changed procedure before mounting it.',409);
   bytes+=Buffer.byteLength(body);if(bytes>262144)fail('skill_aggregate_bound');
   return {id:d.id,owner:d.owner,...(d.source_id?{source_id:d.source_id}:{}),revision:'sha256:'+d.sha256,body,bytes:Buffer.byteLength(body)};
  });
  const metadata=selected.map(s=>({id:s.id,...identity(s),purpose:s.purpose,entrypoint:s.entrypoint,documents:documents.filter(d=>s.document_ids.includes(d.id)).map(({body,...d})=>d),status:'complete_pinned_text_presented; model_acknowledgment_unproven',execution_grants:[]}));
  return {metadata,documents,digest:hash({metadata,documents}),bytes,authority:'procedure text within explicit host grants; no shell, network, plugin or source authority added'};
 }
}
function identity(skill){
 return skill.owner?{owner:skill.owner,source_id:skill.source_id,catalog_revision:skill.catalog_revision}:{};
}
