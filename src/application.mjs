import {exact,identifier,fail,CAPABILITIES} from './contract.mjs';
export class Application {
 constructor(runtime,owner=null,capture=null){this.runtime=runtime;this.owner=owner;this.capture=capture;}
 async execute(operation,input={}){
  if(operation==='sync'){
   exact(input,[]);if(!this.capture)fail('capture_owner_unavailable','No Harness capture binding configured.',503);
   if(this.owner?.active)fail('owner_busy',undefined,503);
   return this.capture.step();
  }
  if(operation==='sync-status'){exact(input,[]);return {...this.runtime.j.syncStatus(),configured:Boolean(this.capture),integration:this.capture?.owner.config.integration??null};}
  if(operation==='owner-memory'){
   if(this.capture?.busy)fail('owner_busy',undefined,503);
   exact(input,['avatar_id']);identifier(input.avatar_id);
   if(input.avatar_id!=='red-reaper')fail('owner_subject_not_configured','Only the discovered exact Red subject is enabled.',403);
   if(!this.owner)fail('owner_unavailable','Configure the existing owner service file before reading.',503);
   this.runtime.j.transaction(()=>{this.runtime.j.capacity();this.runtime.event('owner_read_intent',{subject_avatar_id:input.avatar_id,owner:'second-brain',read_only:true});});
   try{const result=await this.owner.read(input.avatar_id);this.runtime.j.transaction(()=>this.runtime.event('owner_read_receipt',{subject_avatar_id:input.avatar_id,owner:'second-brain',revision:result.character.revision,digest:result.character.digest,content_copied:false}));return result;}catch(error){this.runtime.j.transaction(()=>this.runtime.event('owner_read_failed',{subject_avatar_id:input.avatar_id,error:error.code??'owner_unavailable'}));throw error;}
  }
  if(operation==='capabilities')return {...this.runtime.dispatch(operation,input),character_owner:{status:this.owner?'configured-read-only':'unavailable',avatar_id:'red-reaper',full_avatar_namespace_contract:'unimplemented'},capture_owner:{configured:Boolean(this.capture),integration:this.capture?.owner.config.integration??null,contract:'hapa.harness-capture/v1',dispatch:'explicit-one-event-sync',subscriber_delivery:false},operations:[...CAPABILITIES.operations,'owner-memory','sync','sync-status'],optimizer:{infrastructure:'fixture-tested',qualified_reviewer:null,automatic_reviews:'disabled-no-qualified-profile',measured_improvements:null}};
  return this.runtime.dispatch(operation,input);
 }
}
