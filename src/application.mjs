import {exact,identifier,fail,CAPABILITIES} from './contract.mjs';
export class Application {
 constructor(runtime,owner=null){this.runtime=runtime;this.owner=owner;}
 async execute(operation,input={}){
  if(operation==='owner-memory'){
   exact(input,['avatar_id']);identifier(input.avatar_id);
   if(input.avatar_id!=='red-reaper')fail('owner_subject_not_configured','Only the discovered exact Red subject is enabled.',403);
   if(!this.owner)fail('owner_unavailable','Configure the existing owner service file before reading.',503);
   this.runtime.j.transaction(()=>{this.runtime.j.capacity();this.runtime.event('owner_read_intent',{subject_avatar_id:input.avatar_id,owner:'second-brain',read_only:true});});
   try{const result=await this.owner.read(input.avatar_id);this.runtime.j.transaction(()=>this.runtime.event('owner_read_receipt',{subject_avatar_id:input.avatar_id,owner:'second-brain',revision:result.character.revision,digest:result.character.digest,content_copied:false}));return result;}catch(error){this.runtime.j.transaction(()=>this.runtime.event('owner_read_failed',{subject_avatar_id:input.avatar_id,error:error.code??'owner_unavailable'}));throw error;}
  }
  if(operation==='capabilities')return {...this.runtime.dispatch(operation,input),character_owner:{status:this.owner?'configured-read-only':'unavailable',avatar_id:'red-reaper',full_avatar_namespace_contract:'unimplemented'},operations:[...CAPABILITIES.operations,'owner-memory'],optimizer:{infrastructure:'fixture-tested',qualified_reviewer:null,automatic_reviews:'disabled-no-qualified-profile',measured_improvements:null}};
  return this.runtime.dispatch(operation,input);
 }
}
