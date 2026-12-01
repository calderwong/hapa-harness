import {openSync,closeSync,fstatSync,readFileSync,constants} from 'node:fs';
import {isAbsolute} from 'node:path';
import {exact,hash,identifier,fail} from './contract.mjs';
import {createNativeOptimizerHost} from './optimizer-native-host.mjs';

// An operator-owned binding, never an HTTP request, model proposal or schedule.
// Refer to the existing corpus and qualification; do not copy their payloads.
function document(path,maxBytes,{privateFile=false,digest=null}={}){
 if(typeof path!=='string'||!isAbsolute(path))fail('optimizer_binding_path_invalid');
 const fd=openSync(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
 try{
  const st=fstatSync(fd);if(!st.isFile()||st.uid!==process.getuid()||st.size>maxBytes||(privateFile&&(st.mode&0o077)))fail('optimizer_binding_file_invalid');
  const bytes=readFileSync(fd);if(bytes.length!==st.size||digest&&hash(bytes)!==digest)fail('optimizer_binding_digest_mismatch');
  try{return JSON.parse(bytes.toString('utf8'));}catch{fail('optimizer_binding_json_invalid');}
 }finally{closeSync(fd);}
}
export async function createConfiguredOptimizerHost({path,runtime,owner,compiler,profiles,foreground,hostFactory=createNativeOptimizerHost}){
 if(!owner||!compiler||!profiles)fail('optimizer_binding_dependencies_required');
 const config=document(path,8192,{privateFile:true});
 exact(config,['schema','mount_id','reviewer_profile_id','reviewer_tier','evaluation_profile_id','corpus_path','corpus_digest','qualification_path','qualification_digest','evidence_ids']);
 if(config.schema!=='hapa.optimizer-native-binding/v1')fail('optimizer_binding_schema_invalid');
 for(const key of ['mount_id','reviewer_profile_id','evaluation_profile_id'])identifier(config[key]);
 for(const key of ['corpus_digest','qualification_digest'])if(!/^[a-f0-9]{64}$/.test(config[key]??''))fail('optimizer_binding_digest_invalid');
 if(!['ordinary','stronger'].includes(config.reviewer_tier)||!isAbsolute(config.corpus_path??''))fail('optimizer_binding_target_invalid');
 const reviewerProfile=profiles[config.reviewer_profile_id],evaluationProfile=profiles[config.evaluation_profile_id];
 if(!reviewerProfile||!evaluationProfile)fail('optimizer_binding_profile_unavailable');
 const proof=document(config.qualification_path,262144,{digest:config.qualification_digest});
 const currentReviewer=hash(readFileSync(new URL('./optimizer-reviewer.mjs',import.meta.url)));
 if(proof.passed!==true||proof.profile_id!==reviewerProfile.id||proof.reviewer_source_digest!==currentReviewer||proof.native_host?.reviewer_tier!==config.reviewer_tier||proof.canonical_capture?.pending!==0)fail('optimizer_binding_qualification_invalid');
 const mount=runtime.mount(config.mount_id);
 return hostFactory({runtime,owner,compiler,mount,reviewerProfile,evaluationProfile,reviewerTier:config.reviewer_tier,
  corpusPath:config.corpus_path,corpusDigest:config.corpus_digest,
  qualification:{profile_digest:proof.profile_digest,evidence_digest:config.qualification_digest,passed:true},
  evidenceIds:config.evidence_ids,foreground});
}
