import {openSync,closeSync,fstatSync,readFileSync,constants,realpathSync} from 'node:fs';
import {isAbsolute} from 'node:path';
import {exact,identifier,hash,fail,text} from './contract.mjs';
import {portableGrant,readPortableSkill} from './portable-skill.mjs';

function bounded(path,max,privateFile=false){
 if(typeof path!=='string'||!isAbsolute(path))fail('skill_absolute_path_required');
 const fd=openSync(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
 try{const s=fstatSync(fd);if(!s.isFile()||s.size>max||(privateFile&&((s.mode&0o077)||s.uid!==process.getuid())))fail('skill_source_boundary');
  const bytes=readFileSync(fd),body=bytes.toString('utf8');if(!Buffer.from(body,'utf8').equals(bytes))fail('skill_utf8_required');return body;
 }finally{closeSync(fd);}
}

// A host-selected, hash-pinned textual procedure is not an executable plugin,
// a model-selected file path, a memory assertion or an execution grant.
export class SkillMount {
 constructor(configPath){
  const raw=bounded(configPath,32768,true);this.configPath=configPath;this.bindingDigest=hash(raw);
  this.config=JSON.parse(raw);exact(this.config,['contract','avatar_id','skills','documents','packages']);
  if(this.config.contract!=='hapa.skill-mount/v1')fail('skill_mount_contract');identifier(this.config.avatar_id);
  if(!Array.isArray(this.config.skills)||this.config.skills.length>16||!Array.isArray(this.config.documents)||this.config.documents.length>32)fail('skill_mount_bound');
  const packages=this.config.packages===undefined?[]:this.config.packages;
  if(!Array.isArray(packages)||packages.length+this.config.skills.length>16)fail('skill_mount_bound');
  this.packages=new Map();
  for(const grant of packages){
   const item=portableGrant(grant);
   if(this.packages.has(item.id))fail('skill_package_duplicate');
   this.packages.set(item.id,{item,grant});
  }
  const docs=new Set();for(const d of this.config.documents){exact(d,['id','owner','path','sha256','max_bytes']);identifier(d.id);identifier(d.owner);
   if(docs.has(d.id)||!isAbsolute(d.path)||realpathSync(d.path)!==d.path||!Number.isSafeInteger(d.max_bytes)||d.max_bytes<1||d.max_bytes>131072||!/^[a-f0-9]{64}$/.test(d.sha256))fail('skill_document_binding');docs.add(d.id);}
  const skills=new Set();for(const s of this.config.skills){exact(s,['id','entrypoint','document_ids','purpose']);identifier(s.id);text(s.purpose,'skill_purpose',2000);
   if(skills.has(s.id)||!Array.isArray(s.document_ids)||s.document_ids.length>32||new Set(s.document_ids).size!==s.document_ids.length||!s.document_ids.includes(s.entrypoint)||s.document_ids.some(id=>!docs.has(id)))fail('skill_binding');skills.add(s.id);}
 }
 refresh(){
  // Only an explicit owner rewrite of the private hash-pinned manifest can
  // admit changed text. A source edit alone still refuses. Each mount takes
  // one fully validated snapshot; active task contexts remain immutable.
  const raw=bounded(this.configPath,32768,true);if(hash(raw)===this.bindingDigest)return;
  const next=new SkillMount(this.configPath);
  if(next.config.avatar_id!==this.config.avatar_id)fail('skill_avatar_binding_changed');
  this.config=next.config;this.packages=next.packages;this.bindingDigest=next.bindingDigest;
 }
 projectSelection(id){
  return [...this.packages.values()].some(({item})=>item.name===id)?'project/'+id:id;
 }
 inventory(){
  this.refresh();
  const local=this.config.skills.map(s=>({id:s.id,purpose:s.purpose,status:'available_text; not an execution grant',document_ids:s.document_ids,
   ...(this.projectSelection(s.id)!==s.id?{prepare_id:this.projectSelection(s.id)}:{})}));
  return [...local,...Array.from(this.packages.values(),({item})=>({...item,status:'local pin; verified on selection'}))];
 }
 mount(avatarId,ids,{prepare=false}={}){
  this.refresh();
  if(avatarId!==this.config.avatar_id)fail('skill_avatar_mismatch');
  if(!Array.isArray(ids)||ids.length>4||new Set(ids).size!==ids.length)fail('skill_selection_bound');
  const imported=[];
  const selected=[];
  for(const id of ids){
   const pkg=this.packages.get(id);
   if(pkg&&prepare){imported.push(pkg.grant);continue;}
   const skill=this.config.skills.find(s=>(prepare?this.projectSelection(s.id):s.id)===id);
   if(!skill)fail('skill_not_granted');
   selected.push(skill);
  }
  const wanted=new Set(selected.flatMap(s=>s.document_ids));let bytes=0;
  const documents=this.config.documents.filter(d=>wanted.has(d.id)).map(d=>{
   const body=bounded(d.path,d.max_bytes);if(hash(body)!==d.sha256)fail('skill_source_changed','Requalify the changed procedure before mounting it.',409);
   bytes+=Buffer.byteLength(body);if(bytes>262144)fail('skill_aggregate_bound');
   return {id:d.id,owner:d.owner,revision:'sha256:'+d.sha256,body,bytes:Buffer.byteLength(body)};
  });
  const metadata=selected.map(s=>({id:s.id,purpose:s.purpose,entrypoint:s.entrypoint,documents:documents.filter(d=>s.document_ids.includes(d.id)).map(({body,...d})=>d),status:'complete_pinned_text_presented; model_acknowledgment_unproven',execution_grants:[]}));
  const referenceDocuments=[];
  for(const grant of imported){
   const pack=readPortableSkill(grant,262144-bytes);
   if(documents.length+referenceDocuments.length+pack.documents.length>32)fail('skill_mount_bound');
   metadata.push(pack.metadata);
   referenceDocuments.push(...pack.documents);
   bytes+=pack.bytes;
  }
  const payload={metadata,documents,...(referenceDocuments.length?{referenceDocuments}:{})};
  return {...payload,digest:hash(payload),bytes,authority:'procedure text within explicit host grants; no shell, network, plugin or source authority added'};
 }
}
