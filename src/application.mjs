import {memoryScope,namespaceHead,verifyPreparedAccess} from './avatar-owner.mjs';
import {encounterTrace,encounterWindow} from './encounter-trace.mjs';
import {ContextChanges} from './context-changes.mjs';
import {diagnosticBundle} from './diagnostics.mjs';
import {NATIVE_CAPTURE_PROFILE,NATIVE_CAPTURE_PROFILE_DIGEST} from './capture-profile.mjs';
import {exact,identifier,fail,CAPABILITIES,id,hash} from './contract.mjs';
import {providerAllowance} from './model-status.mjs';
import {ROUTING_POLICY,previewRoute} from './routing.mjs';
import {assertSecretFree} from './secret-boundary.mjs';
import {participantViewCheck} from './model-context.mjs';
import {GameSummaries} from './game-summary.mjs';
export class Application {
 contextChanges=new ContextChanges();
 constructor(runtime,owner=null,capture=null,avatarOwner=null,modelContext=null){this.runtime=runtime;this.owner=owner;this.capture=capture;this.avatarOwner=avatarOwner;this.modelContext=modelContext;this.ownerBusy=false;}
 async execute(operation,input={},options={}){
  assertSecretFree(input);
  if(operation==='diagnostics'){exact(input,[]);return diagnosticBundle(this);}
  if(operation==='npc-history'||operation==='npc-position-check'){
   const history=operation==='npc-history';
   if(this.runtime.recoveryOnly||!(history?this.npcHistory:this.npcPerspective))fail('npc_inspection_unavailable',undefined,503);
   if(this.ownerBusy||this.capture?.busy||this.owner?.active||this.conversation?.active)fail('owner_busy',undefined,503);
   this.ownerBusy=true;
   try{return await (history?this.npcHistory.inspect(input):this.npcPerspective.position(input));}
   finally{this.ownerBusy=false;}
  }
  if(['npc-relationship-inspect', 'npc-relationship-preview', 'npc-relationship-decide', 'npc-relationship-status'].includes(operation)){
   if(!this.npcRelationships||this.runtime.recoveryOnly)fail('npc_relationships_unavailable',undefined,503);
   if(this.ownerBusy||this.capture?.busy||this.owner?.active||this.conversation?.active)fail('owner_busy',undefined,503);
   this.ownerBusy=true;
   try{return await this.npcRelationships[operation.slice('npc-relationship-'.length)](input);}
   finally{this.ownerBusy=false;}
  }
  if(operation==='npc-dialogue'||operation==='npc-dialogue-stop'){
   if(!this.npcDialogue||this.runtime.recoveryOnly)fail('npc_dialogue_unavailable',undefined,503);
   if(operation==='npc-dialogue-stop')return this.npcDialogue.stop(input);
   if(this.ownerBusy||this.capture?.busy||this.owner?.active||this.conversation?.active||this.game.active.size)fail('owner_busy',undefined,503);
   this.ownerBusy=true;
   try{return await this.npcDialogue.run(input,options);}finally{this.ownerBusy=false;}
  }
  if(['npc-proposal-preview','npc-proposal-decide','npc-proposal-status'].includes(operation)){
   if(!this.npcProposals||this.runtime.recoveryOnly)fail('npc_proposals_unavailable',undefined,503);
   if(this.ownerBusy||this.capture?.busy||this.owner?.active||this.conversation?.active)fail('owner_busy',undefined,503);
   this.ownerBusy=true;
   try{
    if(operation==='npc-proposal-preview')return await this.npcProposals.preview(input);
    if(operation==='npc-proposal-decide')return await this.npcProposals.decide(input);
    return await this.npcProposals.status(input);
   }finally{this.ownerBusy=false;}
  }
  if(['npc-roster','npc-recall-check','npc-perspective-check'].includes(operation)){
   if(!this.npcRoster||!this.game)fail('npc_roster_unavailable',undefined,503);
   if(operation!=='npc-roster'&&!this.npcRecall)fail('npc_audience_unavailable',undefined,503);
   if(this.ownerBusy||this.capture?.busy||this.owner?.active||this.conversation?.active)fail('owner_busy',undefined,503);
   this.ownerBusy=true;
   try{
    if(operation==='npc-roster')return await this.npcRoster.preview(this.game,input);
    if(operation==='npc-perspective-check')return await this.npcPerspective.check(input);
    return await this.npcRecall.check(input);
   }
   finally{this.ownerBusy=false;}
  }
  if(operation==='game-role-open'||operation==='game-role-close'){
   if(!this.gameSession?.configured()||!this.roleDecision?.configured())fail('game_role_session_unavailable',undefined,503);
   // Close is a local fence and must work during setup, inference or owner outage.
   if(operation==='game-role-close')return this.gameSession.close(input);
   if(this.ownerBusy||this.capture?.busy||this.owner?.active||this.conversation?.active)fail('owner_busy',undefined,503);
   this.ownerBusy=true;try{return await this.gameSession.open(input);}finally{this.ownerBusy=false;}
  }
  if(['game-role-review','game-role-review-result','game-role-review-cancel','game-role-memory','game-role-memory-step'].includes(operation)){
   if(!this.gameRoleReview)fail('game_review_unconfigured',undefined,503);
   if(operation==='game-role-review-cancel')return this.gameRoleReview.cancel(input);
   if(operation==='game-role-review-result')return this.gameRoleReview.result(input);
   if(this.ownerBusy||this.capture?.busy||this.owner?.active||this.conversation?.active)fail('owner_busy',undefined,503);
   this.ownerBusy=true;try{return await (operation==='game-role-review'?this.gameRoleReview.review(input):operation==='game-role-memory'?this.gameRoleReview.retain(input):this.gameRoleReview.step(input));}finally{this.ownerBusy=false;}
  }
  if(operation==='game-role-bind'){
   if(!this.gameRole||!this.game)fail('game_role_unconfigured',undefined,503);
   if(this.conversation?.active||this.capture?.busy||this.owner?.active||(this.ownerBusy&&!this.roleDecision?.active.size))fail('owner_busy',undefined,503);
   const mount=this.runtime.mount(input.mount_id);if(!this.game.admitted(mount.avatar_id))fail('participant_avatar_not_admitted',undefined,403);
   const prior=this.ownerBusy;this.ownerBusy=true;try{return await this.gameRole.bind(input);}finally{this.ownerBusy=prior&&Boolean(this.roleDecision?.active.size);}
  }
  if(operation==='game-role-decision'||operation==='game-role-result'){
   if(!this.roleDecision)fail('game_role_decision_unconfigured',undefined,503);
   if(this.ownerBusy||this.capture?.busy||this.owner?.active||this.conversation?.active)fail('owner_busy',undefined,503);
   this.ownerBusy=true;try{return await (operation==='game-role-decision'?this.roleDecision.decide(input):this.roleDecision.result(input));}finally{this.ownerBusy=false;}
  }
  if(operation.startsWith('game-memory')){
   if(!this.gameMemory)fail('game_memory_unconfigured',undefined,503);
   if(operation==='game-memory-status'){exact(input,[]);return this.gameMemory.status();}
   if(!['game-memory','game-memory-step'].includes(operation))fail('game_memory_operation_unknown');
   if(this.ownerBusy||this.capture?.busy||this.owner?.active||this.conversation?.active)fail('owner_busy',undefined,503);
   this.ownerBusy=true;try{return await (operation==='game-memory'?this.gameMemory.admit(input):this.gameMemory.step(input));}finally{this.ownerBusy=false;}
  }
  // participant-game view: a host-supplied game packet only; no memory read boundary is touched
  // One Second Brain capture event per finished game; raw game events stay local.
  if(operation==='game-summary'||operation==='game-summary-status'){
   this.gameSummary??=new GameSummaries(this.runtime,{capture:this.capture,
    admitted:id=>this.game?.admitted(id)??false,providerFor:id=>this.game?.providerFor?.(id)});
   return operation==='game-summary'?this.gameSummary.record(input):this.gameSummary.status(input);
  }
  if(operation==='game-status'){exact(input,[]);return this.game?{...this.game.status(),provider_health:await this.game.health(),role_memory:{configured:this.roleDecision?.configured()??false,operations:['game-role-open','game-role-close','game-role-bind','game-role-decision','game-role-result'],admission:'game host validates current role, epoch, state and legal actions'}}:{configured:false};}
  if(operation==='game-chat'||operation==='game-decision'||operation==='game-decision-cancel'||operation==='game-review'||operation==='game-result'){if(!this.game)fail('game_participant_unconfigured',undefined,503);return operation==='game-chat'?this.game.chat(input):operation==='game-decision'?this.game.decide(input):operation==='game-review'?this.game.review(input):operation==='game-result'?this.game.result(input):this.game.cancel(input);}
  if(operation==='vision-models')return this.vision.inventory();
  if(operation==='vision-analyze')return this.vision.analyze(input);
  if(operation==='encounter-window')return encounterWindow(this.runtime,input);
  if(operation==='encounter-trace'||operation==='encounter-mark')return encounterTrace(this.runtime,input,operation==='encounter-mark');
  if(operation==='route-preview')return previewRoute(input,this.conversation?.config,this.modelStatus);
  if(operation==='provider-allowance')return providerAllowance(input);
  if(operation==='model-status'){exact(input,['refresh']);if(input.refresh!==undefined&&typeof input.refresh!=='boolean')fail('model_status_refresh_invalid');if(!this.modelStatus)fail('model_status_unavailable',undefined,503);return input.refresh?this.modelStatus.refresh():this.modelStatus.snapshot();}
  if(operation.startsWith('optimizer-')){
   if(!this.optimizer)fail('optimizer_workflow_unavailable',undefined,503);
   if(operation==='optimizer-status'){exact(input,[]);return this.optimizer.status();}
   if(['optimizer-start','optimizer-step'].includes(operation)&&(this.conversation?.active||this.runtime.j.all('chat-turn').some(t=>t.state==='queued')))fail('foreground_waiting',undefined,409);
   if(operation==='optimizer-start'||operation==='optimizer-step'){
    if(this.ownerBusy||this.capture?.busy||this.owner?.active||this.game?.active.size)fail('owner_busy',undefined,503);
    this.ownerBusy=true;this.optimizerOwnerBusy=true;
    try{if(operation==='optimizer-start'){await this.optimizer.refresh(input.target);return this.optimizer.admit(input);}return await this.optimizer.step(input);}
    finally{this.optimizerOwnerBusy=false;this.ownerBusy=false;}
   }
   if(operation==='optimizer-stop')return this.optimizer.stop(input);
   if(operation==='optimizer-rollback')return this.optimizer.rollback(input);
   fail('optimizer_operation_unknown');
  }
  if(operation==='native-artifact'||operation==='native-reconcile'){if(!this.conversation)fail('native_conversation_unavailable',undefined,503);if(this.ownerBusy||this.capture?.busy||this.owner?.active)fail('owner_busy',undefined,503);this.ownerBusy=true;try{return await (operation==='native-reconcile'?this.conversation.reconcileEffects(input):this.conversation.readArtifact(input));}finally{this.ownerBusy=false;}}
  if(operation==='chat'||operation==='chat-stop'||operation==='native-task'||operation==='native-steer'||operation==='native-resume'){
   if(!this.conversation)fail('native_conversation_unavailable',undefined,503);
   if(['chat','native-task','native-resume'].includes(operation))this.optimizer?.foreground();
   return operation==='native-resume'?this.conversation.resume(input):operation==='native-steer'?this.conversation.steer(input):operation==='chat-stop'?this.conversation.stop(input):this.conversation.admit(input,operation==='native-task'?'worker':'chat');
  }
  if(this.conversation?.active&&['memory-scope','game-context','compile-context','mount','avatar-memory','owner-memory','memory-namespaces','shared-memory','sync'].includes(operation))fail('owner_busy','The current conversation owns the memory read boundary.',503);
  if(operation==='memory-scope'){
   exact(input,['namespace_id','avatar_id']);identifier(input.namespace_id);identifier(input.avatar_id);
   if(!this.avatarOwner)fail('avatar_owner_unavailable',undefined,503);
   if(this.ownerBusy||this.owner?.active||this.capture?.busy)fail('owner_busy',undefined,503);
   this.ownerBusy=true;
   try{return await memoryScope(this.avatarOwner,input);}finally{this.ownerBusy=false;}
  }
  if(operation==='memory-namespaces'||operation==='shared-memory'){
   exact(input,operation==='memory-namespaces'?['mount_id','after','limit']:['mount_id','namespace_id','after_sequence','limit']);
   if(!this.avatarOwner)fail('avatar_owner_unavailable',undefined,503);
   if(this.ownerBusy||this.owner?.active||this.capture?.busy)fail('owner_busy',undefined,503);
   const mount=this.runtime.mount(input.mount_id);if(mount.fixture||mount.avatar_id!==this.avatarOwner.config.avatarId)fail('owner_mount_mismatch');
   this.ownerBusy=true;try{
    const current=await namespaceHead(this.avatarOwner,mount.namespace_id,mount.avatar_id);if(current.policy.digest!==mount.policy_revision)fail('policy_changed','Remount against the current owner policy.',409);
    const result=operation==='memory-namespaces'?await this.avatarOwner.discover(input.after??'',input.limit??20):await this.avatarOwner.sharedPage(input.namespace_id,input.after_sequence??0,input.limit??20);
    if(operation==='shared-memory'&&result.access_policy.digest!==mount.policy_revision)fail('policy_changed',undefined,409);
    this.runtime.j.transaction(()=>{this.runtime.j.capacity();this.runtime.event('shared_memory_read',{operation,namespace_id:input.namespace_id??null,owner_revision:result.owner_revision??null,records:result.records?.map(r=>({id:r.record_id,digest:r.digest,owner_avatar_id:r.owner_avatar_id}))??null,bodies_copied:false},{mount,authority:`owner-policy:${mount.policy_revision}`});});
    return {...result,acting_avatar_id:mount.avatar_id,write_authority_granted:false};
   }finally{this.ownerBusy=false;}
  }
  if(operation==='compile-context'||operation==='game-context'){
   const participantView=operation==='game-context'?participantViewCheck(input.view):null;
   exact(input,participantView?['mount_id','profile_id','request','view','shared_namespace_ids']:['mount_id','profile_id','request','correction','skill_ids','shared_namespace_ids']);
   if(!this.avatarOwner||!this.modelContext)fail('model_context_unavailable',undefined,503);
   if(this.ownerBusy||this.owner?.active||this.capture?.busy)fail('owner_busy',undefined,503);
   const mount=this.runtime.mount(input.mount_id);
   if(mount.fixture||mount.avatar_id!==this.avatarOwner.config.avatarId)fail('owner_mount_mismatch');
   this.ownerBusy=true;
   try{
    const selection=participantView?null:this.optimizer?.selection(mount.id)??null;
    const owner=await this.avatarOwner.context(input.request,selection?.settings.retrieval_limit??50,input.shared_namespace_ids??[],participantView);
    const tasks=participantView?[]:this.runtime.j.all('task').filter(t=>t.mount_id===mount.id&&!['succeeded','failed','cancelled'].includes(t.state)).map(t=>({id:t.id,state:t.state,generation:t.generation}));
    const context=await this.modelContext.compile({mount,owner,request:input.request,profileId:input.profile_id,correction:input.correction??null,tasks,selection,skillIds:input.skill_ids??[],participantView});
    await verifyPreparedAccess(this.avatarOwner,owner,participantView);
    // Only metadata is journaled; canonical bodies remain with the owner.
    this.runtime.j.transaction(()=>{this.runtime.j.capacity();this.runtime.event(participantView?'game_context_compiled':'context_compiled',{mount_id:mount.id,profile_id:context.profile_id,context_digest:context.messages_digest,cache_fingerprint:context.cache_fingerprint,input_tokens:context.input_tokens,owner_revision:context.owner_revision,...(participantView?{participant_view:participantView,effective_policy_digest:context.policy_digest}:{}),source_bodies_copied:false},{mount,authority:`owner-policy:${mount.policy_revision}`});});
    if(!participantView)context.changes=this.contextChanges.compare(input,mount,owner,context);
    return context;
   }catch(error){
    if(!participantView)this.contextChanges.clear();
    throw error;
   }finally{this.ownerBusy=false;}
  }
  if((operation==='mount'&&input.avatar_id!=='fixture-avatar-red')||operation==='avatar-memory'){
   if(!this.avatarOwner)fail('avatar_owner_unavailable','An owned Avatar namespace binding is required.',503);
   if(this.ownerBusy||this.owner?.active||this.capture?.busy)fail('owner_busy',undefined,503);
   this.ownerBusy=true;
   try{
    if(operation==='avatar-memory'){
     exact(input,['mount_id','after_sequence']);const mount=this.runtime.mount(input.mount_id);
     if(mount.fixture||mount.avatar_id!==this.avatarOwner.config.avatarId)fail('owner_mount_mismatch');
     return this.avatarOwner.page(input.after_sequence??0);
    }
    exact(input,['avatar_id']);identifier(input.avatar_id);const {identity,memory}=await this.avatarOwner.mount(input.avatar_id);
    const pack={schema:'hapa.avatar.mount.v0_2',avatar_id:input.avatar_id,identity,namespace_id:memory.namespace.namespace_id,
     owner_revision:memory.owner_revision,source_watermark:memory.source_watermark,access_policy:memory.access_policy,
     freshness:memory.freshness,source_records:memory.records,omissions:{filtered_candidates:memory.omitted_candidates,next_after_sequence:memory.next_after_sequence},
     packing:{profile:'owner-source-page/v1',max_records:20,transport_bytes:524288,model_token_budget:null},
     skill_revisions:[],tool_capabilities:[],overwind:{status:'unavailable',watermark:null},memory_owner:'hapa-second-brain',
     production_context:'unqualified; select a qualified tokenizer/model profile before inference'};
    const mount={id:id('mount'),avatar_id:input.avatar_id,actor_instance:id('actor'),namespace_id:memory.namespace.namespace_id,
     fixture:false,identity_status:'exact-owner-index',policy_revision:memory.access_policy.digest,memory_status:'available',
     owner_revision:memory.owner_revision,source_watermark:memory.source_watermark,identity,pack_digest:hash(pack),
     source_dependencies:memory.records.map(r=>({id:r.record_id,sequence:r.sequence,digest:r.digest})),integration:this.avatarOwner.config.integration};
    this.runtime.j.transaction(()=>{this.runtime.j.capacity();this.runtime.j.put('mount',mount);this.runtime.event('owner_mounted',{mount,source_bodies_copied:false},{mount,authority:`owner-policy:${mount.policy_revision}`});});
    this.contextChanges.clear();
    return {...mount,pack};
   }finally{this.ownerBusy=false;}
  }
  if(operation==='sync'){
   exact(input,[]);if(!this.capture)fail('capture_owner_unavailable','No Harness capture binding configured.',503);
   if(this.ownerBusy||this.owner?.active)fail('owner_busy',undefined,503);
   return this.capture.step();
  }
  if(operation==='sync-status'){exact(input,[]);return {...this.runtime.j.syncStatus(),configured:Boolean(this.capture),integration:this.capture?.owner.config.integration??null};}
  if(operation==='owner-memory'){
   if(this.ownerBusy||this.capture?.busy)fail('owner_busy',undefined,503);
   exact(input,['avatar_id']);identifier(input.avatar_id);
   if(input.avatar_id!=='red-reaper')fail('owner_subject_not_configured','Only the discovered exact Red subject is enabled.',403);
   if(!this.owner)fail('owner_unavailable','Configure the existing owner service file before reading.',503);
   this.runtime.j.transaction(()=>{this.runtime.j.capacity();this.runtime.event('owner_read_intent',{subject_avatar_id:input.avatar_id,owner:'second-brain',read_only:true});});
   try{const result=await this.owner.read(input.avatar_id);this.runtime.j.transaction(()=>this.runtime.event('owner_read_receipt',{subject_avatar_id:input.avatar_id,owner:'second-brain',revision:result.character.revision,digest:result.character.digest,content_copied:false}));return result;}catch(error){this.runtime.j.transaction(()=>this.runtime.event('owner_read_failed',{subject_avatar_id:input.avatar_id,error:error.code??'owner_unavailable'}));throw error;}
  }
  if(operation==='capabilities')return {...this.runtime.dispatch(operation,input),character_owner:{status:this.owner?'configured-read-only':'unavailable',avatar_id:'red-reaper',full_avatar_namespace_contract:'separate avatar_namespace_owner route'},capture_owner:{configured:Boolean(this.capture),integration:this.capture?.owner.config.integration??null,contract:'hapa.harness-capture/v1',dispatch:'explicit-one-event-sync',subscriber_delivery:false},avatar_namespace_owner:{configured:Boolean(this.avatarOwner),contract:'hapa.avatar-memory/v1',integration:this.avatarOwner?.config.integration??null,shared_reads:'owner-filtered discovery and paginated reads; up to two explicit context sources',shared_authorship:'retained; no write or personal-experience transfer',execution:'read-only until profile qualification'},routing:{...ROUTING_POLICY,configured:Boolean(this.conversation?.config.routing),bindings:this.conversation?.config.routing??null},native_conversation:{configured:Boolean(this.conversation),worker:'pi:0.80.2',content_acceptance:'experimental; not independently evaluated',tools:[]},native_worker:{configured:Boolean(this.conversation?.config.worker),profile:this.conversation?.config.worker?.profile_id??null,capabilities:{start:'experimental',observe:'supported',cancel:'cooperative',reconcile:'inspect effects or explicitly recover an exact verified file receipt, unknown lifecycle remains held',steer:'experimental native queue with generation fence',resume:'partial: explicit settled checkpoints; unchanged bindings; no unknown effects'},tools:['read_source','write_result','read_result'],semantic_acceptance:'unqualified',capture:{profile:NATIVE_CAPTURE_PROFILE,profile_digest:NATIVE_CAPTURE_PROFILE_DIGEST,mode:'limited',content:'complete bounded responses checked before native persistence',token_deltas:'not forwarded',credential_patterns:'refused with exclusion metadata',arbitrary_unlabelled_secrets:'unqualified',provider_hidden_reasoning:'not reconstructed'}},model_context:{configured:Boolean(this.modelContext),preparation:this.modelContext?.status?.()??{state:'unavailable'},profiles:this.modelContext?.profiles()??[],skills:this.modelContext?.skills?.inventory()??[],inference:false},model_status:this.modelStatus?.snapshot()??null,npc_history:{configured:Boolean(this.npcHistory)},npc_relationships:{configured:Boolean(this.npcRelationships),scope:'disposable-owner only'},npc_dialogue:{configured:Boolean(this.npcDialogue),max_turns:4,max_ms:60000},npc_proposals:{configured:Boolean(this.npcProposals),scope:'disposable-owner only'},npc_roster:{recall_check:Boolean(this.npcRecall),configured:Boolean(this.npcRoster&&this.game),schema:'hapa.npc-roster/v1',authority:'operator metadata preview only'},operations:[...CAPABILITIES.operations,'memory-scope','route-preview','provider-allowance','task-timeline','encounter-window','encounter-trace','encounter-mark','npc-history','npc-position-check','npc-relationship-inspect', 'npc-relationship-preview', 'npc-relationship-decide', 'npc-relationship-status','npc-dialogue','npc-dialogue-stop','npc-proposal-preview','npc-proposal-decide','npc-proposal-status','npc-perspective-check','npc-roster','npc-recall-check','diagnostics','vision-models','vision-analyze','model-status','optimizer-status','optimizer-start','optimizer-step','optimizer-stop','optimizer-rollback','chat','chat-stop','native-task','native-steer','native-resume','native-artifact','native-reconcile','compile-context','owner-memory','avatar-memory','memory-namespaces','shared-memory','sync','sync-status','game-role-open','game-role-close','game-role-bind','game-role-decision','game-role-result','game-context','game-status','game-summary','game-summary-status','game-chat','game-decision','game-decision-cancel','game-review','game-result','game-memory','game-memory-step','game-memory-status'],game_role:{configured:this.roleDecision?.configured()??false,preparation:'fresh current owner view',history_carryover:false},game_participant:this.game?this.game.status():{configured:false},optimizer:this.optimizer?.status()??{configured:false,automatic_reviews:'disabled-no-qualified-host',measured_improvements:null}};
  return this.runtime.dispatch(operation,input);
 }
}
