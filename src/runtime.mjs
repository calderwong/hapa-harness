import {assertStateWritable,recoveryState} from './state-guard.mjs';
import { hostname, userInfo } from 'node:os';
import {BUILD_REFERENCE,SOURCE_BUILD} from './build-provenance.mjs';
import {assertSecretFree} from './secret-boundary.mjs';
import { Journal } from './journal.mjs';
import { FixtureWorker } from './fixture.mjs';
import { taskTimeline } from './task-timeline.mjs';
import { CAPABILITIES, VERSION, id, hash, identifier, text, exact, fail, terminal, fixtureModes } from './contract.mjs';
export class Runtime {
 constructor(root,options={}) {
  this.recoveryOnly=options.recoveryOnly===true;if(this.recoveryOnly){if(recoveryState(root)?.state!=='reconciliation_required')fail('recovery_mode_binding');}else assertStateWritable(root);
  this.j=new Journal(root,options);this.worker=new FixtureWorker(root);this.clock=options.clock||Date.now;
  this.principal=`os-user:${userInfo().uid}`;this.executor=`host:${hostname()}`;
  this.fault=options.fault||(()=>{});this.instance=id('supervisor');
  this.j.transaction(()=>{if(!this.j.get('registry','fixture-red'))this.j.put('registry',{id:'fixture-red',avatar_id:'fixture-avatar-red',display_name:'Red',namespace_id:'fixture-namespace-red',identity_status:'fixture-unbound',source:'explicit fixture; not a Builder identity'});});
 }
 // capture=false keeps an event in the local journal only (no Second Brain outbox row).
 // ownerNamespace names the capture namespace for host events that have no task or mount.
 event(type,payload,{task,run,turn,causes=[],mount=null,native=null,authority='local-operator:fixture-only/v1',capture=true,ownerNamespace=null}={}) {
  const ns=ownerNamespace??task?.namespace_id??mount?.namespace_id??null;
  const eventId=id('event'),buildKey=hash({build:SOURCE_BUILD.digest,namespace:ns});
  const declaration=this.j.get('build-declaration',buildKey);
  const event={id:eventId,type,payload,recorded_at:this.clock(),occurred_at:this.clock(),causal_parents:causes,
   provenance:{recorded_by:this.principal,authority,acting_avatar:task?.avatar_id??mount?.avatar_id??null,actor_instance:task?.actor_instance??mount?.actor_instance??null,owner_namespace:ns,authored_by:native?.author_kind==='model'?`model:${native.profile}`:run?'fixture-worker:v1':this.principal,for_principals:[this.principal],about_entities:task?[task.id]:[],producer_model:native?.author_kind==='model'?{value:native.profile,revision:native.profile_digest,worker_session:native.session_id??null}:{value:null,reason:run?'not applicable: deterministic fixture':'not applicable: host operation'},harness:'hapa-harness:0.2.0-prototype.1',harness_build:{...BUILD_REFERENCE,declaration_event_id:declaration?.event_id??eventId},...(!declaration?{harness_source_manifest:SOURCE_BUILD}:{}),worker:native?(native.worker??'pi:0.80.2'):run?'fixture:v1':null,executor:this.executor,task_id:task?.id??null,run_id:run?.id??turn?.run_id??null,turn_id:turn?.id??task?.turn_id??null,operation_id:run?.operation_id??null,source_revisions:mount?.identity?[mount.identity]:[],policy_revision:mount?.policy_revision??'fixture-policy:1'}};
  const sequence=this.j.append(event,{capture});
  if(!declaration)this.j.put('build-declaration',{id:buildKey,event_id:eventId,build:BUILD_REFERENCE,manifest:SOURCE_BUILD});
  return sequence;
 }
 dispatch(operation,input={}) {
  if(this.recoveryOnly&&!['health','capabilities','events','inspect','task-timeline','memory','context'].includes(operation))fail('recovery_mutation_fenced',undefined,409);
  assertSecretFree(input);
  if(operation==='task-timeline')return taskTimeline(this.j,input);
  exact(input, {mount:['avatar_id'],turn:['request_id','conversation_id','mount_id','text','kind','task_id','fixture_mode'],inspect:['task_id'],steer:['request_id','task_id','expected_generation','text'],stop:['request_id','task_id'],events:['after'],context:['mount_id','request','correction'],memory:['mount_id','query'],capabilities:[],health:[]}[operation]||[]);
  if(operation==='health')return {ok:true,contract_version:VERSION};
  if(operation==='capabilities')return {...CAPABILITIES,source_build:{...BUILD_REFERENCE,manifest:SOURCE_BUILD},storage:{pending_sync:this.j.pending(),bytes:this.j.bytes(),max_bytes:this.j.maxBytes},tasks:this.j.all('task').length};
  if(operation==='events')return {contract_version:VERSION,events:this.j.events(input.after??0),replay_gap:false,snapshot_available:true};
  if(operation==='inspect')return this.inspect(input.task_id);
  if(operation==='memory') {this.mount(input.mount_id);return {status:'unavailable',owner:'second-brain',records:null,reason:'Harness owner binding not configured; an unavailable owner is not empty memory.'};}
  if(operation==='context'){const mount=this.mount(input.mount_id);return {status:'unavailable',mount,request:text(input.request,'request'),correction:input.correction??null,reason:'Canonical persona/memory binding unavailable; no production context compiled.'};}
  return this.j.transaction(()=> {
   if(operation==='mount'){if(input.avatar_id!=='fixture-avatar-red')fail('exact_avatar_unavailable','Only fixture-avatar-red is configured. No fuzzy lookup.',503);this.j.capacity();const mount={id:id('mount'),avatar_id:input.avatar_id,actor_instance:id('actor'),namespace_id:'fixture-namespace-red',fixture:true,policy_revision:'fixture-policy:1',memory_status:'unavailable',owner_revision:null};this.j.put('mount',mount);this.event('mounted',{mount},{mount});return mount;}
   if(operation==='turn')return this.admit(input);
   if(operation==='steer'||operation==='stop')return this.control(operation,input);
   fail('unknown_operation');
  });
 }
 mount(mountId){identifier(mountId);const m=this.j.get('mount',mountId);if(!m)fail('mount_not_found',undefined,404);return m;}
 task(taskId){identifier(taskId);const t=this.j.get('task',taskId);if(!t)fail('task_not_found',undefined,404);return t;}
 inspect(taskId){const t=this.task(taskId);return {...t,runs:this.j.all('run').filter(r=>r.task_id===t.id),effects:this.j.all('effect').filter(e=>e.task_id===t.id),presentations:this.j.all('presentation').filter(p=>p.task_id===t.id),canonical_sync:this.j.syncStatus(taskId)};}
 snapshotTasks(){
  const tasks=this.j.all('task');
  if(!tasks.length)return tasks;
  // Journal.all supplies rowid order. Group only for this read, retaining
  // that order within each task and the live per-task sync calculation.
  const group=kind=>Map.groupBy(this.j.all(kind),row=>row.task_id);
  const runs=group('run'),effects=group('effect'),presentations=group('presentation');
  return tasks.map(t=>({...t,runs:runs.get(t.id)??[],effects:effects.get(t.id)??[],
   presentations:presentations.get(t.id)??[],canonical_sync:this.j.syncStatus(identifier(t.id))}));
 }
 admit(input){identifier(input.request_id);const digest=hash(input);return this.j.once(input.request_id,digest,()=>{
  const m=this.mount(input.mount_id);if(!m.fixture)fail('real_execution_unqualified','This exact Avatar mount is read-only until a real conversation/worker profile is qualified.',503);text(input.text,'text');const kind=input.kind??'new_task';if(!['new_task','status'].includes(kind))fail('invalid_intent');
  const cid=input.conversation_id??id('conversation');identifier(cid);let c=this.j.get('conversation',cid);if(c&&c.mount_id!==m.id)fail('conversation_mount_conflict',undefined,409);c??={id:cid,mount_id:m.id,generation:0};
  if(input.fixture_mode&&!fixtureModes.includes(input.fixture_mode))fail('invalid_fixture_mode');
  const target=kind==='status'?this.task(input.task_id):null;if(target&&target.conversation_id!==cid)fail('task_conversation_mismatch',undefined,409);
  this.j.capacity();c.generation++;this.j.put('conversation',c);
  const turn={id:id('turn'),conversation_id:cid,conversation_generation:c.generation,kind,input:input.text,mount_id:m.id,lease_epoch:1,task_id:target?.id??null};
  let task=target;
  if(kind==='new_task') {task={id:id('task'),turn_id:turn.id,conversation_id:cid,mount_id:m.id,avatar_id:m.avatar_id,actor_instance:m.actor_instance,namespace_id:m.namespace_id,objective:input.text,generation:1,state:'queued',stop_requested:false,created_at:this.clock(),fixture_mode:input.fixture_mode??'normal',policy_revision:m.policy_revision,context_revision:'fixture-context:1'};turn.task_id=task.id;this.j.put('task',task);this.newRun(task);}
  this.j.put('turn',turn);const sequence=this.event('admitted',{input:input.text,kind,durable:true,canonical_sync:'pending'},{task,turn});
  if(kind==='status')this.present(task,null,turn,`Task is ${task.state}.`,{status:true});
  const response={contract_version:VERSION,turn_id:turn.id,task_id:task.id,conversation_id:cid,mount_id:m.id,admission_sequence:sequence,canonical_sync:'pending',fixture:true};this.fault('before_admission_commit');return response;
 });}
 newRun(task){const run={id:id('run'),task_id:task.id,turn_id:task.turn_id,objective:task.objective,generation:task.generation,conversation_generation:this.j.get('conversation',task.conversation_id).generation,context_revision:task.context_revision,policy_revision:task.policy_revision,operation_id:id('effect'),mode:task.fixture_mode,state:'queued',seen:[],dispatch_attempts:0};this.j.put('run',run);task.active_run_id=run.id;this.j.put('task',task);return run;}
 control(kind,input){identifier(input.request_id);return this.j.once(input.request_id,hash({kind,...input}),()=>{
  const task=this.task(input.task_id);if(terminal.has(task.state))fail('task_terminal','Task has already settled.',409);this.j.capacity({control:true});
  if(kind==='steer'){
   if(input.expected_generation!==task.generation)fail('generation_conflict','Inspect current generation before steering.',409);text(input.text,'text');
   const old=this.j.get('run',task.active_run_id);old.fenced=true;this.j.put('run',old);
   task.generation++;task.objective=input.text;task.state='queued';task.guidance={received:true,applied:false,text:input.text};this.j.put('task',task);this.newRun(task);
  }else {task.stop_requested=true;task.state='stopping';this.j.put('task',task);}
  this.event(kind==='steer'?'guidance_received':'stop_fence_installed',{generation:task.generation},{task});return {task_id:task.id,generation:task.generation,state:task.state,dispatch_fenced:kind==='stop',guidance_applied:false};
 });}
 present(task,run,turn,body,{status=false}={}) {
  const key=status?turn.id:`${task.id}:${task.generation}`;
  if(this.j.get('presentation',key))return false;
  if(!status&&(task.stop_requested||run.generation!==task.generation||run.context_revision!==task.context_revision||run.policy_revision!==task.policy_revision||task.state!=='succeeded'))return false;
  const c=this.j.get('conversation',task.conversation_id);const linked=!status&&(run.conversation_generation!==c.generation);
  const p={id:key,task_id:task.id,turn_id:turn.id,task_generation:task.generation,conversation_generation:turn.conversation_generation,lease_epoch:turn.lease_epoch,kind:status?'status':linked?'linked-completion':'final',body,digest:hash(body),committed_at:this.clock(),fixture:true};
  this.j.put('presentation',p);this.event('presentation_committed',p,{task,run,turn});return true;
 }
 ingest(task,run,job){
  for(const e of job.events){if(run.seen.includes(e.id))continue;
   run.seen.push(e.id);this.event(`worker_${e.type}`,{native_event_id:e.id,...e.payload,source_observed_at:e.observed_at??null},{task,run});
   if(e.type==='effect'){
    const prior=this.j.get('effect',run.operation_id);this.j.put('effect',{...prior,id:run.operation_id,task_id:task.id,run_id:run.id,state:'receipt',receipt:e.payload});
   }
  }
  this.j.put('run',run);
 }
 tick(){
  if(this.recoveryOnly)return {idle:true,recovery_only:true};
  // One bounded unit, one supervisor timer. No nested dispatch/retries/children.
  const run=this.j.all('run').find(r=>!terminal.has(r.state)&&r.state!=='superseded');if(!run)return {idle:true};
  let task=this.task(run.task_id);
  // The fixture receiver has durable admission and receipt inspection. Other
  // adapters must not inherit this replay permission by default.
  if(run.state==='queued'&&!task.stop_requested&&!run.fenced){
   this.j.transaction(()=>{this.j.capacity({control:true});run.state='dispatching';run.dispatch_attempts++;this.j.put('run',run);this.j.put('effect',{id:run.operation_id,task_id:task.id,run_id:run.id,state:'intent',digest:hash({objective:run.objective,generation:run.generation}),replay_policy:'fixture-receiver-idempotent'});this.event('effect_intent',{operation_id:run.operation_id},{task,run});});this.fault('after_intent');
  }
  let job=this.worker.inspect(run.id);
  if(task.stop_requested||run.fenced)job=this.worker.cancel(run.id);
  else if(run.state==='dispatching') {job=job??this.worker.start(run,this.clock());this.fault('after_dispatch');}
  else if(run.state==='running') {this.j.capacity({control:true});job=this.worker.advance(run.id,this.clock());this.fault('after_worker_advance');}
  return this.j.transaction(()=>{
   task=this.task(run.task_id);this.j.capacity({control:true});
   if(job)this.ingest(task,run,job);
   if(task.stop_requested||run.fenced){
    run.state=job?.state==='outcome-unknown'?'outcome-unknown':run.fenced?'superseded':'cancelled';this.j.put('run',run);
    if(task.stop_requested){const unsettled=this.j.all('run').some(r=>r.task_id===task.id&&!terminal.has(r.state)&&r.state!=='superseded');if(!unsettled){task.state=this.j.all('run').some(r=>r.task_id===task.id&&r.state==='outcome-unknown')?'outcome-unknown':'cancelled';this.j.put('task',task);this.event('stop_observed',{state:task.state,quiescent:task.state==='cancelled'},{task,run});}}return this.inspect(task.id);
   }
   if(!job){run.state='outcome-unknown';task.state='outcome-unknown';this.event('outcome_unknown',{reason:'Worker admission cannot be found; no blind redispatch.'},{task,run});}
   else if(job.state==='outcome-unknown'){run.state=task.state='outcome-unknown';}
   else if(run.state==='worker-finished'){run.state=task.state='verifying';this.event('verification_started',{}, {task,run});}
   else if(run.state==='verifying'){
    const effect=this.j.get('effect',run.operation_id);const v=this.worker.verify(run,effect?.receipt);
    run.verification=v;run.state=task.state=v.ok?'succeeded':'failed';this.event('verification_completed',v,{task,run});
    this.j.put('task',task);this.present(task,run,this.j.get('turn',task.turn_id),v.ok?`Fixture result verified: ${task.objective}`:'Fixture verification failed.');
   }else if(job.state==='worker-finished'){run.state=task.state='worker-finished';this.event('worker_finished_observed',{}, {task,run});}
   else {run.state=task.state='running';if(task.guidance&&!task.guidance.applied){task.guidance.applied=true;this.event('guidance_applied',{generation:task.generation},{task,run});}}
   this.j.put('run',run);this.j.put('task',task);this.fault('before_tick_commit');return this.inspect(task.id);
  });
 }
 close(){this.worker.close();this.j.close();}
}
