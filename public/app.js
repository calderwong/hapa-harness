const $=s=>document.querySelector(s);let mount,conversation,cursor=0,busy=false,timer,failures=0;const shown=new Set();let renderedTasks=null,steeringTask=null,ownerMount=null,redConversation=null,redTurn=null,redSignature=null,workerTurn=null;
let gameReviewRef=null,gameMemoryJob=null,redDraft=false,workerTurns=[],selectedWorkerId=null,workerOptionsSignature=null;
let namespaceCursor=null,memoryCursor=null,memoryReadNamespace=null,modelStatusSignature=null;
let skillInventorySignature;
function showSkillDetail(){
 const detail=$('#context-skill-detail');
 detail.textContent=$('#context-skill').selectedOptions[0]?.dataset.detail??'';
 detail.hidden=!detail.textContent;
}
$('#context-skill').onchange=showSkillDetail;
function renderContextSkills(skills){
 const signature=JSON.stringify(skills);
 if(signature===skillInventorySignature)return;
 skillInventorySignature=signature;
 const select=$('#context-skill'),previous=select.value;
 const options=skills.map(s=>{
  const label=s.owner?`${s.owner}/${s.name} · ${s.revision.slice(7,19)}`:`${s.id} · local project`;
  const option=new Option(label,s.prepare_id??s.id);
  option.dataset.detail=s.owner?`Declared author ${s.owner} · ${s.scope} · ${s.revision}`:s.purpose;
  return option;
 });
 select.replaceChildren(new Option('No skill',''),...options);
 if(previous&&!options.some(o=>o.value===previous))select.add(new Option('Previous selection unavailable · choose again',previous));
 select.value=previous;
 showSkillDetail();
}
function sharedNamespaces(){const values=[...$('#shared-namespaces').selectedOptions].map(o=>o.value);if(values.length>2)throw Error('Select at most two shared sources.');return values.length?{shared_namespace_ids:values}:{};}
async function session(){const r=await fetch('/session',{method:'POST',headers:{'X-Hapa-Intent':'first-party'}});if(!r.ok)throw Error('Local session could not be established.');}
async function api(path,body,retried=false){const r=await fetch(path,{method:body?'POST':'GET',headers:body?{'Content-Type':'application/json','X-Hapa-Intent':'first-party'}:{},...(body?{body:JSON.stringify(body)}:{})});const d=await r.json();if(r.status===401&&d.pre_dispatch&&!retried){await session();return api(path,body,true);}if(!r.ok)throw Error(d.message||d.error);return d;}
function message(who,body){const el=document.createElement('div');el.className=`message ${who==='You'?'human':''}`;const label=document.createElement('small');label.textContent=who;el.append(label,document.createTextNode(body));$('#messages .empty')?.remove();$('#messages').append(el);el.scrollIntoView({block:'nearest'});}
function button(label,fn,disabled=false){const b=document.createElement('button');b.textContent=label;b.disabled=disabled;b.onclick=()=>fn().catch(showError);return b;}
function showError(e){$('#error').textContent=e.message;}
const timelineDialog=$('#timeline-dialog'),timelinePage=$('#timeline-page'),timelineNext=$('#timeline-next');
let timelineRequest=0;
function observedTime(ms){
 return Number.isFinite(ms)&&Math.abs(ms)<=8640000000000000?new Date(ms).toISOString():'unknown';
}
async function readTimeline(runId,after=0){
 const request=++timelineRequest;
 timelinePage.textContent='Reading journal events…';
 timelineNext.hidden=true;
 $('#timeline-run').textContent='Run '+runId;
 if(!timelineDialog.open)timelineDialog.showModal();
 try{
  const page=await api('/v1/harness/events?'+new URLSearchParams({run_id:runId,after}));
  if(request!==timelineRequest||!timelineDialog.open)return;
  const lines=page.events.map(e=>[
   `#${e.sequence} · ${e.type} · ${e.id}`,
   `Harness observed: ${observedTime(e.recorded_at)} · Producer message time: ${observedTime(e.producer_message_at)}`,
   `Turn: ${e.turn_id??'unknown'} · Worker: ${e.worker??'unreported'} · Parents: ${e.causal_parents.join(', ')||'none recorded'}`
  ].join('\n'));
  timelinePage.textContent=(lines.join('\n\n')||'No matching events on this page.')+'\n\nProducer run-end time: unknown';
  if(page.next_after!==null){
   timelineNext.onclick=()=>readTimeline(runId,page.next_after);
   timelineNext.hidden=false;
  }
 }catch(error){if(request===timelineRequest)timelinePage.textContent=error.message;}
}
$('#timeline-close').onclick=()=>timelineDialog.close();
$('#worker-timeline').onclick=()=>readTimeline(workerTurn.run_id);
function addTaskTimeline(details,task){
 if(!task.runs.length)return;
 const select=document.createElement('select');
 select.setAttribute('aria-label','Timeline run');
 for(const run of task.runs)select.add(new Option(run.id,run.id));
 select.value=task.active_run_id??task.runs.at(-1).id;
 if(select.selectedIndex<0)select.selectedIndex=select.options.length-1;
 if(task.runs.length>1)details.append(select);
 details.append(button('View run timeline',()=>readTimeline(select.value)));
}
function renderWorker(){
 const prior=workerTurn?.id;
 workerTurn=workerTurns.find(t=>t.id===selectedWorkerId)??workerTurns.at(-1)??null;
 selectedWorkerId=workerTurn?.id??null;
 if(prior!==selectedWorkerId)$('#worker-artifact-body').textContent='';
 const signature=JSON.stringify(workerTurns.map(t=>[t.id,t.state,t.input]));
 if(signature!==workerOptionsSignature){
  const options=workerTurns.toReversed().map(t=>{const option=document.createElement('option');option.value=t.id;option.textContent=`${t.state} · ${t.input.slice(0,140)} · ${t.id.slice(-8)}`;return option;});
  $('#worker-history').replaceChildren(...options);workerOptionsSignature=signature;
 }
 $('#worker-history').disabled=!workerTurns.length;$('#worker-history').value=selectedWorkerId??'';
 $('#worker-status').textContent=workerTurn?JSON.stringify({state:workerTurn.state,generation:workerTurn.generation,guidance:workerTurn.guidance,response:workerTurn.response,reason:workerTurn.reason,verification:workerTurn.verification,capture_completeness:workerTurn.capture_completeness??null,backend_quiescence:workerTurn.backend_quiescence,source_capture:workerTurn.canonical_sync,run_id:workerTurn.run_id,recovery_receipt_id:workerTurn.recovery_receipt_id,native_session_id:workerTurn.native_session_id},null,2):'No native file task yet.';
 $('#worker-resume').disabled=!workerTurn?.resume_binding||Boolean(workerTurn?.resume_successor)||!['stopped','failed'].includes(workerTurn?.state);
 $('#worker-steer').disabled=workerTurn?.state!=='running';
 $('#worker-reconcile').disabled=!['stopped','failed','held','outcome-unknown'].includes(workerTurn?.state);
 const observed=workerTurn?.effect_reconciliation?.effects;
 $('#worker-recover').disabled=!observed||observed.length!==1||observed[0].state!=='published_receipt_missing'||Boolean(workerTurn.resume_successor||workerTurn.recovery_receipt_id);
 $('#worker-artifact').textContent=workerTurn?.recovery_receipt_id?'Read recovered artifact':'Read verified artifact';
 $('#worker-artifact').disabled=workerTurn?.state!=='worker-finished'&&!workerTurn?.recovery_receipt_id;
 $('#worker-timeline').disabled=!workerTurn?.run_id;
 $('#worker-stop').disabled=!workerTurn||['worker-finished','stopped','failed','held','outcome-unknown'].includes(workerTurn.state);
}
$('#worker-history').onchange=()=>{selectedWorkerId=$('#worker-history').value;renderWorker();};
function applyTaskStatus(current,taskId,inspected){
 if(!current||inspected?.id!==taskId||!Number.isSafeInteger(inspected.generation)
    ||inspected.generation<Number(current.dataset.generation))return false;
 const badge=current.parentElement.querySelector('.state');
 badge.className=`state ${inspected.state}`;
 badge.textContent=`${inspected.state} · generation ${inspected.generation} · sync ${inspected.canonical_sync.status}`;
 current.querySelector('pre').textContent=JSON.stringify(inspected,null,2);
 current.dataset.generation=String(inspected.generation);
 current.open=true;
 return true;
}
async function refresh(){if(busy)return;busy=true;try{
 const snapshot=await api('/v1/harness/snapshot');mount=snapshot.mounts.find(m=>m.fixture)??mount;conversation=snapshot.conversations.find(c=>c.mount_id===mount?.id)?.id??conversation;
 if(!redDraft)redConversation=snapshot.red_conversations?.filter(c=>(c.kind??'chat')==='chat').at(-1)??redConversation;
 const chatTurns=(snapshot.chat_turns??[]).filter(t=>t.conversation_id===redConversation?.id);redTurn=chatTurns.at(-1)??(redDraft?null:redTurn);
 const signature=JSON.stringify(chatTurns);
 if(signature!==redSignature){$('#red-messages').replaceChildren();for(const turn of chatTurns){const item=document.createElement('div');item.className='message';const label=document.createElement('small');label.textContent=`You · ${turn.profile_id}${turn.route?' · '+turn.route.mode:''}`;const question=document.createElement('p');question.textContent=turn.input;const answer=document.createElement('p');answer.textContent=turn.response??`${turn.state}${turn.reason?' · '+turn.reason:''}`;item.append(label,question,answer);if(turn.route){const details=document.createElement('details'),summary=document.createElement('summary'),pre=document.createElement('pre');summary.textContent='Inspect routing decision';pre.textContent=JSON.stringify(turn.route,null,2);details.append(summary,pre);item.append(details);}if(turn.capture_completeness){const details=document.createElement('details'),summary=document.createElement('summary'),pre=document.createElement('pre');summary.textContent='Inspect capture coverage';pre.textContent=JSON.stringify(turn.capture_completeness,null,2);details.append(summary,pre);item.append(details);}$('#red-messages').append(item);}redSignature=signature;}
 const active=redTurn&&!['answered','failed','stopped','held','outcome-unknown'].includes(redTurn.state);$('#red-stop').disabled=!active;$('#red-status').textContent=redDraft?'A new conversation about the saved review is prepared. Review the prompt, then send it.':redTurn?`${redTurn.state} · source capture ${redTurn.canonical_sync?.status??'unknown'}${redTurn.canonical_sync?.pending_events?' ('+redTurn.canonical_sync.pending_events+' pending)':''}${redTurn.native_capture?.status==='held'?' · native capture held':''} · experimental profile`:'Ready for a local conversation when configured.';
 workerTurns=(snapshot.chat_turns??[]).filter(t=>t.kind==='worker');renderWorker();
 const taskSignature=JSON.stringify(snapshot.tasks);
 if(taskSignature!==renderedTasks){
 const opened=new Set([...document.querySelectorAll('#tasks details[open]')].map(d=>d.dataset.task));
 $('#tasks').replaceChildren();
 for(const task of snapshot.tasks.toReversed()){
  const el=document.createElement('article');el.className='task';const title=document.createElement('h3');title.textContent=task.objective;const state=document.createElement('span');state.className=`state ${task.state}`;state.textContent=`${task.state} · generation ${task.generation} · sync ${task.canonical_sync.status}`;el.append(title,state);
  const actions=document.createElement('div');actions.className='actions';const done=['succeeded','failed','cancelled','outcome-unknown'].includes(task.state);
  actions.append(button('Status',async()=>{
   const inspected=await api(`/v1/harness/tasks/${encodeURIComponent(task.id)}`);
   const current=document.querySelector(`#tasks details[data-task="${CSS.escape(task.id)}"]`);
   if(current&&!applyTaskStatus(current,task.id,inspected))throw Error('Status response was stale or for another task. Showing the latest snapshot.');
  }));
  actions.append(button('Steer',async()=>{steeringTask=task;$('#steer-text').value=task.objective;$('#steer-error').textContent='';$('#steer-dialog').showModal();$('#steer-text').focus();},done));
  const stop=button('Stop',async()=>{await api(`/v1/harness/tasks/${task.id}/stop`,{request_id:crypto.randomUUID()});await refresh();},done);stop.className='stop';actions.append(stop);el.append(actions);
  const details=document.createElement('details'),summary=document.createElement('summary'),pre=document.createElement('pre');details.dataset.task=task.id;details.dataset.generation=String(task.generation);details.open=opened.has(task.id);summary.textContent='Inspect provenance, runs & receipts';pre.textContent=JSON.stringify(task,null,2);details.append(summary,pre);addTaskTimeline(details,task);el.append(details);$('#tasks').append(el);
 }
 renderedTasks=taskSignature;
 }
 const stream=await api(`/v1/harness/events?after=${cursor}`);for(const e of stream.events){cursor=e.sequence;if(shown.has(e.id))continue;shown.add(e.id);if(e.type==='admitted'&&e.payload.kind==='new_task')message('You',e.payload.input);if(e.type==='presentation_committed')message(`Red · ${e.payload.kind}`,e.payload.body);if(e.type==='worker_progress')message('Fixture progress',e.payload.text);if(e.type==='verification_completed'&&!e.payload.ok)message('Verification failed',e.payload.reason??'The artifact differs from the expected result.');}
 $('#connection').textContent=`Connected · ${snapshot.tasks.length} tasks · replay cursor ${cursor}`;$('#storage-status').textContent=snapshot.storage?`${(snapshot.storage.used_bytes/1048576).toFixed(1)} MiB stored · ${(snapshot.storage.reserved.bytes/1048576).toFixed(1)} MiB reserved · ${(snapshot.storage.max_bytes/1048576).toFixed(0)} MiB limit`:'Storage status unavailable';const capabilities=await api('/capabilities');$('#capabilities').textContent=JSON.stringify(capabilities,null,2);renderContextSkills(capabilities.model_context?.skills??[]);if(capabilities.model_status)renderModelStatus(capabilities.model_status);failures=0;
 }catch(e){failures++;$('#connection').textContent='Connection interrupted. Durable work remains available; use Refresh to reconnect.';showError(e);}finally{busy=false;}
}
async function poll(){await refresh();if(failures<3&&!document.hidden)timer=setTimeout(poll,1500);}
$('#refresh').onclick=()=>{clearTimeout(timer);poll();};document.addEventListener('visibilitychange',()=>{clearTimeout(timer);if(!document.hidden)poll();});window.addEventListener('pagehide',()=>clearTimeout(timer));
$('#compose').onsubmit=async e=>{e.preventDefault();const submit=e.submitter;submit.disabled=true;$('#error').textContent='';try{mount??=await api('/v1/harness/mounts',{avatar_id:'fixture-avatar-red'});const result=await api('/v1/harness/turns',{request_id:crypto.randomUUID(),mount_id:mount.id,...(conversation?{conversation_id:conversation}:{}),text:$('#prompt').value,fixture_mode:$('#mode').value});conversation=result.conversation_id;$('#prompt').value='';await refresh();}catch(error){showError(error);}finally{submit.disabled=false;}};
$('#steer-dismiss').onclick=()=>$('#steer-dialog').close();
$('#steer-form').onsubmit=async e=>{e.preventDefault();const b=e.submitter;b.disabled=true;try{await api(`/v1/harness/tasks/${steeringTask.id}/steer`,{request_id:crypto.randomUUID(),expected_generation:steeringTask.generation,text:$('#steer-text').value});$('#steer-dialog').close();await refresh();}catch(error){$('#steer-error').textContent=error.message;}finally{b.disabled=false;}};
$('#owner-memory').onclick=async()=>{const b=$('#owner-memory');b.disabled=true;$('#owner-result').textContent='Reading the owner…';try{$('#owner-result').textContent=JSON.stringify(await api('/v1/harness/owner-memory',{avatar_id:'red-reaper'}),null,2);}catch(e){$('#owner-result').textContent=e.message;}finally{b.disabled=false;}};
$('#sync-one').onclick=async()=>{const b=$('#sync-one');b.disabled=true;try{$('#sync-result').textContent=JSON.stringify(await api('/v1/harness/sync',{}),null,2);await refresh();}catch(e){$('#sync-result').textContent=e.message;}finally{b.disabled=false;}};
$('#mount-owner').onclick=async()=>{const b=$('#mount-owner');b.disabled=true;try{const previous=ownerMount;ownerMount=await api('/v1/harness/mounts',{avatar_id:'red-reaper'});
 if(previous&&previous.policy_revision!==ownerMount.policy_revision){
  clearContextComparison();
  namespaceCursor=memoryCursor=memoryReadNamespace=null;
  for(const id of ['#shared-namespaces','#memory-namespace'])$(id).replaceChildren();
  for(const id of ['#memory-more','#memory-read','#memory-next'])$(id).disabled=true;
  $('#shared-memory-result').textContent='Access changed. Discover namespaces again.';
  $('#context-result').textContent='';
 }
 $('#mount-result').textContent=JSON.stringify(ownerMount,null,2);}catch(e){$('#mount-result').textContent=e.message;}finally{b.disabled=false;}};
let previewRevision=0;
const previewResult=$('#red-preview-result');
function clearRoutePreview(){
 previewRevision++;
 previewResult.hidden=true;
 previewResult.textContent='';
}
function redDraftInput(){return {profile_id:$('#red-profile').value,text:$('#red-prompt').value};}
function previewText({route,model_id,observation}){
 const {age_ms,stale,residency,reason,memory,context_compatible}=observation;
 const age=age_ms==null?'Unavailable':`${age_ms / 1000} s old at preview (${stale?'stale':'fresh'})`;
 const lines=[
  `Profile: ${route.profile_id} · ${model_id}`,
  `Reason: ${route.reason}`,
  `Cached check: ${age}`,
  `Observed residency: ${residency.replaceAll('_',' ')}${reason?' · '+reason:''}`
 ];
 let reported=false;
 for(const [key,label] of [
  ['peak_device_allocated_bytes','Backend process peak'],
  ['model_allocation_bytes','Model allocation'],
  ['backend_model_allocation_bytes','Backend model allocations'],
  ['backend_ceiling_bytes','Backend allocation ceiling']
 ]){
  if(memory?.[key]!=null){lines.push(`${label}: ${memory[key]} bytes`);reported=true;}
 }
 if(!reported)lines.push('Memory observation: unavailable');
 const fit=context_compatible==null?'unknown':context_compatible?'meets configured window':'below configured window';
 lines.push(`Observed context limit: ${fit}`, 'Additional memory for this draft: unknown', 'Response time: unknown');
 return lines.join('\n');
}
$('#red-prompt').addEventListener('input',clearRoutePreview);
$('#red-profile').addEventListener('change',clearRoutePreview);
$('#red-preview').onclick=async()=>{
 const revision=++previewRevision;
 previewResult.hidden=false;
 const draft=redDraftInput();
 if(!draft.text.trim()){previewResult.textContent='Enter a message to preview its route.';return;}
 previewResult.textContent='Reading the cached route information…';
 try{
  const preview=await api('/v1/harness/route-preview',draft);
  if(revision===previewRevision)previewResult.textContent=previewText(preview);
 }catch(error){if(revision===previewRevision)previewResult.textContent=error.message;}
};
$('#red-compose').onsubmit=async e=>{e.preventDefault();const b=e.submitter;b.disabled=true;try{let selected=redConversation?{id:redConversation.mount_id}:ownerMount;if(!selected)selected=await api('/v1/harness/mounts',{avatar_id:'red-reaper'});const r=await api('/v1/harness/chat',{request_id:crypto.randomUUID(),mount_id:selected.id,...(redConversation?{conversation_id:redConversation.id}:{}),...sharedNamespaces(),...redDraftInput()});redConversation={id:r.conversation_id,mount_id:selected.id};redDraft=false;clearRoutePreview();$('#red-prompt').value='';await refresh();}catch(e){$('#red-status').textContent=e.message;}finally{b.disabled=false;}};
$('#red-stop').onclick=async()=>{try{if(redTurn)await api('/v1/harness/chat-stop',{request_id:crypto.randomUUID(),turn_id:redTurn.id});await refresh();}catch(e){$('#red-status').textContent=e.message;}};
let receiptMount=null,comparisonVisible=false,comparisonRevision=0;
function clearContextComparison(){
 comparisonRevision++;
 if(comparisonVisible)$('#context-result').textContent='';
 comparisonVisible=false;
}
for(const selector of ['#context-request','#shared-namespaces']){
 $(selector).addEventListener('input',clearContextComparison);
}
$('#mount-owner').addEventListener('click',clearContextComparison);
const contextOutput=$('#context-result'),compareButton=$('#context-compare');
compareButton.onclick=async()=>{
 const revision=++comparisonRevision;
 comparisonVisible=true;
 contextOutput.textContent='Checking current owner access…';
 if(!receiptMount||!ownerMount){contextOutput.textContent='Comparison unavailable.';return;}
 const prepareButton=$('#context-form button[type=submit]');
 prepareButton.disabled=compareButton.disabled=true;
 try{
  const r=await api('/v1/harness/compare-context',{mount_id:receiptMount,authority_mount_id:ownerMount.id,
   request:$('#context-request').value,...sharedNamespaces()});
  if(revision!==comparisonRevision)return;
  contextOutput.textContent=r.status==='compared'?JSON.stringify(r,null,2):'Comparison unavailable.';
 }catch{if(revision===comparisonRevision)contextOutput.textContent='Comparison unavailable.';}
 finally{prepareButton.disabled=compareButton.disabled=false;}
};
$('#context-form').onsubmit=async e=>{e.preventDefault();clearContextComparison();const b=e.submitter;b.disabled=true;compareButton.disabled=true;$('#context-result').textContent='Preparing current memory…';try{ownerMount??=await api('/v1/harness/mounts',{avatar_id:'red-reaper'});const keep=$('#context-retain').checked,mountId=ownerMount.id,policy=ownerMount.policy_revision;const r=await api('/v1/harness/compile-context',{mount_id:mountId,retain_manifest:keep,...sharedNamespaces(),skill_ids:$('#context-skill').value?[$('#context-skill').value]:[],profile_id:$('#context-profile').value,request:$('#context-request').value});if(keep)receiptMount=mountId;if(policy!==ownerMount.policy_revision)return;const {messages,...receipt}=r;$('#context-result').textContent=JSON.stringify(receipt,null,2);}catch(e){$('#context-result').textContent=e.message;}finally{b.disabled=false;compareButton.disabled=false;}};
await poll();

$('#worker-form').onsubmit=async e=>{e.preventDefault();const b=e.submitter;b.disabled=true;$('#worker-status').textContent='Admitting task…';try{ownerMount??=await api('/v1/harness/mounts',{avatar_id:'red-reaper'});const admitted=await api('/v1/harness/native-task',{request_id:crypto.randomUUID(),mount_id:ownerMount.id,...sharedNamespaces(),text:$('#worker-prompt').value});selectedWorkerId=admitted.turn_id;await refresh();}catch(e){$('#worker-status').textContent=e.message;}finally{b.disabled=false;}};
$('#worker-stop').onclick=async()=>{try{if(workerTurn)await api('/v1/harness/chat-stop',{request_id:crypto.randomUUID(),turn_id:workerTurn.id});await refresh();}catch(e){$('#worker-status').textContent=e.message;}};

$('#worker-artifact').onclick=async()=>{
 const turnId=workerTurn.id,receiptId=workerTurn.recovery_receipt_id,output=$('#worker-artifact-body');
 $('#worker-artifact').disabled=true;
 try{
  const r=await api('/v1/harness/native-artifact',receiptId?{recovery_receipt_id:receiptId}:{turn_id:turnId});
  if(workerTurn?.id===turnId)output.textContent=receiptId?JSON.stringify(r,null,2):r.body;
 }catch(e){if(workerTurn?.id===turnId)output.textContent=e.message;}finally{renderWorker();}
};
$('#worker-recover').onclick=async()=>{
 const turnId=workerTurn.id,observation=workerTurn.effect_reconciliation,output=$('#worker-artifact-body');
 $('#worker-recover').disabled=true;
 try{
  const r=await api('/v1/harness/native-recover',{turn_id:turnId,request_id:crypto.randomUUID(),
   operation_id:observation.effects[0].operation_id,observation_digest:observation.observation_digest});
  if(workerTurn?.id===turnId)output.textContent=JSON.stringify(r,null,2);
  await refresh();
 }catch(e){if(workerTurn?.id===turnId)output.textContent=e.message;}finally{renderWorker();}
};

$('#worker-steer-form').onsubmit=async e=>{e.preventDefault();const b=e.submitter;b.disabled=true;try{await api('/v1/harness/native-steer',{request_id:crypto.randomUUID(),turn_id:workerTurn.id,expected_generation:workerTurn.generation??1,text:$('#worker-guidance').value});$('#worker-guidance').value='';await refresh();}catch(e){$('#worker-status').textContent=e.message;}finally{b.disabled=workerTurn?.state!=='running';}};

$('#worker-resume-form').onsubmit=async e=>{e.preventDefault();const b=e.submitter;b.disabled=true;try{const admitted=await api('/v1/harness/native-resume',{request_id:crypto.randomUUID(),turn_id:workerTurn.id,text:$('#worker-resume-text').value});selectedWorkerId=admitted.turn_id;await refresh();}catch(e){$('#worker-status').textContent=e.message;}};

async function discoverNamespaces(more=false){const b=more?$('#memory-more'):$('#memory-discover');b.disabled=true;$('#shared-memory-result').textContent='Reading permitted namespaces…';try{ownerMount??=await api('/v1/harness/mounts',{avatar_id:'red-reaper'});const policy=ownerMount.policy_revision;const r=await api('/v1/harness/memory-namespaces',{mount_id:ownerMount.id,after:more?namespaceCursor:'',limit:20});if(policy!==ownerMount.policy_revision)return;if(!more){$('#memory-namespace').replaceChildren();$('#shared-namespaces').replaceChildren();}for(const ns of r.namespaces){const option=document.createElement('option');option.value=ns.namespace_id;option.textContent=ns.owner_avatar_id+' · '+ns.namespace_id;$('#memory-namespace').append(option);if(ns.namespace_id!==ownerMount.namespace_id)$('#shared-namespaces').append(option.cloneNode(true));}namespaceCursor=r.next_after;$('#memory-more').disabled=!namespaceCursor;$('#memory-read').disabled=!$('#memory-namespace').options.length;$('#shared-memory-result').textContent=namespaceCursor?'More namespaces are available.':$('#shared-namespaces').options.length?'Selected shared sources will be checked again for each request.':'Only Red’s namespace is available under the current binding. No other Avatar namespace is assumed.';}catch(e){$('#shared-memory-result').textContent=e.message;}finally{b.disabled=more?!namespaceCursor:false;}}
async function readSharedMemory(next=false){const b=next?$('#memory-next'):$('#memory-read');b.disabled=true;$('#shared-memory-result').textContent='Reading permitted records…';try{const namespace=next?memoryReadNamespace:$('#memory-namespace').value;const policy=ownerMount.policy_revision;const r=await api('/v1/harness/shared-memory',{mount_id:ownerMount.id,namespace_id:namespace,after_sequence:next?memoryCursor:0,limit:20});if(policy!==ownerMount.policy_revision)return;memoryReadNamespace=namespace;memoryCursor=r.next_after_sequence;$('#shared-memory-result').textContent=JSON.stringify(r,null,2);$('#memory-next').disabled=memoryCursor===null;}catch(e){$('#shared-memory-result').textContent=e.message;}finally{b.disabled=next?memoryCursor===null:false;}}
$('#memory-discover').onclick=()=>discoverNamespaces();$('#memory-more').onclick=()=>discoverNamespaces(true);$('#memory-read').onclick=()=>readSharedMemory();$('#memory-next').onclick=()=>readSharedMemory(true);

async function optimizerStatus(){
 const b=$('#optimizer-refresh');b.disabled=true;$('#optimizer-status').textContent='Reading review jobs…';
 try{const s=await api('/v1/harness/optimizer-status',{});$('#optimizer-start').disabled=!s.configured||Boolean(s.busy);$('#optimizer-linked-start').disabled=!s.targets?.['optimizer-selection']?.admission||Boolean(s.busy);$('#optimizer-status').textContent=s.configured?`${s.integration} · ${s.jobs.length} jobs · ${s.automatic_reviews}${s.controller?` · Controller: ${s.controller.reason??s.controller.state} · ${s.controller.accounting.units} call units, ${s.controller.accounting.unknown_usage_units} with unknown usage`:''}`:'No qualified optimizer host is configured. Automatic reviews and promotion are disabled.';
  $('#optimizer-jobs').replaceChildren();
  for(const job of s.jobs){const card=document.createElement('div'),pre=document.createElement('pre');pre.textContent=JSON.stringify(job,null,2);card.append(pre);
   if(['queued','offline','shadow','acceptance'].includes(job.state)||(job.state==='canary'&&job.native_traffic))card.append(button(job.state==='canary'?'Run next canary case':'Run next review unit',async()=>{pre.textContent='Running one bounded review unit…';await api('/v1/harness/optimizer-step',{job_id:job.id});await optimizerStatus();}));
   if(['queued','reviewing','offline','shadow','acceptance','canary'].includes(job.state))card.append(button('Stop review',async()=>{await api('/v1/harness/optimizer-stop',{request_id:crypto.randomUUID(),job_id:job.id});await optimizerStatus();}));
   if(job.state==='promoted')card.append(button('Restore prior configuration',async()=>{await api('/v1/harness/optimizer-rollback',{request_id:crypto.randomUUID(),job_id:job.id,reason:'Operator requested rollback'});await optimizerStatus();}));
   $('#optimizer-jobs').append(card);
  }
 }catch(e){$('#optimizer-status').textContent=e.message;}finally{b.disabled=false;}
}
$('#optimizer-refresh').onclick=optimizerStatus;

for(const [selector,target] of [['#optimizer-start','context-selection'],['#optimizer-linked-start','optimizer-selection']])$(selector).onclick=async()=>{const b=$(selector);b.disabled=true;$('#optimizer-status').textContent='Admitting review…';try{const status=await api('/v1/harness/optimizer-status',{}),admission=target==='context-selection'?status.admission:status.targets?.[target]?.admission;if(!status.configured||!admission)throw Error('The configured reviewer is not ready to admit this review.');await api('/v1/harness/optimizer-start',{request_id:crypto.randomUUID(),...admission});await optimizerStatus();}catch(e){$('#optimizer-status').textContent=e.message;}};

function renderModelStatus(status){
 const pressure=status.system_memory_pressure;$('#system-memory-pressure').textContent=pressure?.observed_at!==null&&pressure?.observed_at!==undefined?`Host memory pressure: ${pressure.level}${pressure.stale?' (stale)':''} · ${Math.round(pressure.age_ms/1000)}s ago · macOS kernel${pressure.reason?' · '+pressure.reason:''}`:`Host memory pressure: unknown · ${pressure?.reason??'not_observed'}`;
 $('#model-status-age').textContent=status.observed_at?`${status.stale?'Last observation (stale)':'Observed'} ${new Date(status.observed_at).toLocaleTimeString()} · ${Math.round(status.age_ms/1000)}s ago`:'Not checked. Use Check local models for a current observation.';
 const signature=JSON.stringify([status.configured,status.profiles]);if(signature===modelStatusSignature)return;modelStatusSignature=signature;
 $('#model-status-rows').replaceChildren();
 if(!status.configured){$('#model-status-rows').textContent='No local inference profiles configured.';return;}
 for(const row of status.profiles){const card=document.createElement('div'),title=document.createElement('p');title.textContent=`${row.profile_id}: ${row.residency.replaceAll('_',' ')}${row.reason?' · '+row.reason:''}`;card.append(title);if(row.context_compatible===false){const warning=document.createElement('p');warning.textContent='Loaded context is smaller than this profile requires.';card.append(warning);}const details=document.createElement('details'),summary=document.createElement('summary'),pre=document.createElement('pre');summary.textContent='Inspect memory, queue and context';pre.textContent=JSON.stringify(row,null,2);details.append(summary,pre);card.append(details);$('#model-status-rows').append(card);}
}
$('#model-refresh').onclick=async()=>{const b=$('#model-refresh');b.disabled=true;$('#model-status-age').textContent='Reading local model owners and host memory pressure…';try{renderModelStatus(await api('/v1/harness/model-status',{refresh:true}));clearRoutePreview();}catch(e){$('#model-status-age').textContent=e.message;}finally{b.disabled=false;}};

$('#worker-reconcile').onclick=async()=>{const b=$('#worker-reconcile'),turnId=workerTurn.id;b.disabled=true;$('#worker-artifact-body').textContent='Inspecting retained work…';try{const r=await api('/v1/harness/native-reconcile',{turn_id:turnId,request_id:crypto.randomUUID()});if(workerTurn?.id===turnId)$('#worker-artifact-body').textContent=JSON.stringify(r,null,2);await refresh();}catch(e){if(workerTurn?.id===turnId)$('#worker-artifact-body').textContent=e.message;}finally{b.disabled=!['stopped','failed','held','outcome-unknown'].includes(workerTurn?.state);}};

$('#game-result-form').onsubmit=async e=>{e.preventDefault();const b=e.submitter;b.disabled=true;gameReviewRef=null;$('#game-memory-save').disabled=true;$('#game-result-body').textContent='Reading saved game result…';try{const r=await api('/v1/harness/game-result',{kind:$('#game-result-kind').value,request_id:$('#game-result-id').value,request_digest:$('#game-result-digest').value});$('#game-result-body').textContent=JSON.stringify(r,null,2);if($('#game-result-kind').value==='review'&&r.state==='completed'&&r.result?.receipt.participant_id==='red-reaper'&&r.result?.receipt.outcome==='review'){gameReviewRef={review_id:$('#game-result-id').value,request_digest:$('#game-result-digest').value};$('#game-memory-save').disabled=false;}}catch(e){$('#game-result-body').textContent=e.message;}finally{b.disabled=false;}};

$('#game-memory-save').onclick=async()=>{const b=$('#game-memory-save');b.disabled=true;$('#game-memory-status').textContent='Preparing attributed review retention…';try{ownerMount??=await api('/v1/harness/mounts',{avatar_id:'red-reaper'});gameMemoryJob=await api('/v1/harness/game-memory',{request_id:crypto.randomUUID(),mount_id:ownerMount.id,...gameReviewRef});$('#game-memory-status').textContent=JSON.stringify(gameMemoryJob,null,2);$('#game-memory-step').disabled=gameMemoryJob.state==='committed';}catch(e){$('#game-memory-status').textContent=e.message;}finally{b.disabled=!gameReviewRef;}};
$('#game-memory-step').onclick=async()=>{const b=$('#game-memory-step');b.disabled=true;$('#game-memory-status').textContent='Reconciling one source or memory commitment…';try{const r=await api('/v1/harness/game-memory-step',{job_id:gameMemoryJob.id});gameMemoryJob=r;$('#game-memory-status').textContent=JSON.stringify(r,null,2);}catch(e){$('#game-memory-status').textContent=e.message;}finally{b.disabled=gameMemoryJob?.state==='committed';}};

$('#game-context-form').onsubmit=async e=>{e.preventDefault();const b=e.submitter;b.disabled=true;$('#game-context-result').textContent='Reading current role permissions and preparing fresh memory…';try{ownerMount??=await api('/v1/harness/mounts',{avatar_id:'red-reaper'});const r=await api('/v1/harness/game-context',{mount_id:ownerMount.id,...sharedNamespaces(),profile_id:$('#context-profile').value,request:$('#context-request').value,view:{mode:'participant',project_id:$('#game-context-project').value,match_id:$('#game-context-match').value,role:$('#game-context-role').value}});const {messages,...receipt}=r;$('#game-context-result').textContent=JSON.stringify(receipt,null,2);}catch(e){$('#game-context-result').textContent=e.message;}finally{b.disabled=false;}};

// The same committed owner records can begin a fresh author conversation.
// This action prepares a prompt; only the existing Send form dispatches inference.
$('#game-memory-list').onclick=async()=>{
 const b=$('#game-memory-list'),box=$('#game-memory-records');b.disabled=true;box.textContent='Reading saved review memories…';
 try{const status=await api('/v1/harness/game-memory-status',{});box.replaceChildren();const jobs=status.jobs.filter(j=>j.state==='committed'&&j.avatar_id==='red-reaper'&&j.namespace_id==='avatar:red-reaper'&&j.memory_record?.record_id);
  if(!jobs.length){box.textContent='No committed Red review memories are available.';return;}
  for(const job of jobs){const card=document.createElement('section'),title=document.createElement('p'),note=document.createElement('p');title.textContent=`Saved review: ${job.match_id}`;note.textContent='Generated proposal with linked evidence; not established fact.';
   const discuss=button('Discuss this review with Red',async()=>{discuss.disabled=true;note.textContent='Checking Red’s current memory access…';try{ownerMount=await api('/v1/harness/mounts',{avatar_id:'red-reaper'});redConversation=null;redTurn=null;redDraft=true;clearRoutePreview();$('#red-prompt').value=`From saved post-match record ${job.memory_record.record_id} for match ${job.match_id}, tell me the recorded result and what remains uncertain. Distinguish heuristic actions from the model that wrote the review. Cite the saved record and do not invent tactics.`;$('#red-status').textContent='A new conversation about the saved review is prepared. Review the prompt, then send it.';note.textContent='Prompt prepared in Talk with Red. Sending is a separate action.';$('#red-prompt').scrollIntoView({block:'center'});$('#red-prompt').focus();}catch(e){note.textContent=e.message;}finally{discuss.disabled=false;}});
   card.append(title,note,discuss);box.append(card);
  }
 }catch(e){box.textContent=e.message;}finally{b.disabled=false;}
};

let diagnosticURL=null;
$('#diagnostics-prepare').onclick=async()=>{
 const button=$('#diagnostics-prepare'),status=$('#diagnostics-status'),link=$('#diagnostics-download');button.disabled=true;link.hidden=true;status.textContent='Preparing diagnostics…';
 if(diagnosticURL){URL.revokeObjectURL(diagnosticURL);diagnosticURL=null;}
 try{const report=await api('/v1/harness/diagnostics'),p=report.payload;diagnosticURL=URL.createObjectURL(new Blob([JSON.stringify(report,null,2)+'\n'],{type:'application/json'}));link.href=diagnosticURL;link.hidden=false;status.textContent=`Ready · ${p.state.tasks.total} tasks · ${p.state.turns.total} turns\nPending sync: ${p.state.sync.pending+p.state.sync.held+p.state.sync.other}\nBuild: ${p.build.digest}\nReport: ${report.digest}\nRecent metadata is bounded; omissions are listed in the file.`;
 }catch{status.textContent='Diagnostics could not be prepared. Existing work is unchanged; try again after checking the connection.';}finally{button.disabled=false;}
};
window.addEventListener('pagehide',()=>{if(diagnosticURL)URL.revokeObjectURL(diagnosticURL);});
