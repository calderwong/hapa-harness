const $=s=>document.querySelector(s);let mount,conversation,cursor=0,busy=false,timer,failures=0;const shown=new Set();let renderedTasks=null,steeringTask=null,ownerMount=null,redConversation=null,redTurn=null,redSignature=null,workerTurn=null;
let gameReviewRef=null,gameMemoryJob=null,redDraft=false,workerTurns=[],selectedWorkerId=null,workerOptionsSignature=null;
let namespaceCursor=null,memoryCursor=null,memoryReadNamespace=null,modelStatusSignature=null;
function sharedNamespaces(){const values=[...$('#shared-namespaces').selectedOptions].map(o=>o.value);if(values.length>2)throw Error('Select at most two shared sources.');return values.length?{shared_namespace_ids:values}:{};}
async function session(){const r=await fetch('/session',{method:'POST',headers:{'X-Hapa-Intent':'first-party'}});if(!r.ok)throw Error('Local session could not be established.');}
async function api(path,body,retried=false){const r=await fetch(path,{method:body?'POST':'GET',headers:body?{'Content-Type':'application/json','X-Hapa-Intent':'first-party'}:{},...(body?{body:JSON.stringify(body)}:{})});const d=await r.json();if(r.status===401&&d.pre_dispatch&&!retried){await session();return api(path,body,true);}if(!r.ok)throw Error(d.message||d.error);return d;}
function message(who,body){const el=document.createElement('div');el.className=`message ${who==='You'?'human':''}`;const label=document.createElement('small');label.textContent=who;el.append(label,document.createTextNode(body));$('#messages .empty')?.remove();$('#messages').append(el);el.scrollIntoView({block:'nearest'});}
function button(label,fn,disabled=false){const b=document.createElement('button');b.textContent=label;b.disabled=disabled;b.onclick=()=>fn().catch(showError);return b;}
function showError(e){$('#error').textContent=e.message;}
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
 $('#worker-status').textContent=workerTurn?JSON.stringify({state:workerTurn.state,generation:workerTurn.generation,guidance:workerTurn.guidance,response:workerTurn.response,reason:workerTurn.reason,verification:workerTurn.verification,capture_completeness:workerTurn.capture_completeness??null,backend_quiescence:workerTurn.backend_quiescence,source_capture:workerTurn.canonical_sync,run_id:workerTurn.run_id,native_session_id:workerTurn.native_session_id},null,2):'No native file task yet.';
 $('#worker-resume').disabled=!workerTurn?.resume_binding||Boolean(workerTurn?.resume_successor)||!['stopped','failed'].includes(workerTurn?.state);
 $('#worker-steer').disabled=workerTurn?.state!=='running';
 $('#worker-reconcile').disabled=!['stopped','failed','held','outcome-unknown'].includes(workerTurn?.state);
 $('#worker-artifact').disabled=workerTurn?.state!=='worker-finished';
 $('#worker-stop').disabled=!workerTurn||['worker-finished','stopped','failed','held','outcome-unknown'].includes(workerTurn.state);
}
$('#worker-history').onchange=()=>{selectedWorkerId=$('#worker-history').value;renderWorker();};
function bindNpcProposals(){
 const panel=$('#npc-proposals'),field=name=>$('#npc-proposal-'+name);
 const record=field('record'),kind=field('kind'),text=field('text'),id=field('id');
 const notice=field('notice'),details=field('details'),body=field('body');
 const proposalId=value=>typeof value==='string'&&/^npc:[a-f0-9]{64}$/.test(value);
 const identifier=value=>typeof value==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9:._-]{0,159}$/.test(value);
 const digest=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
 const unknown=state=>state==='outcome_unknown'||state==='revocation_unknown';
 const draft=()=>({record_id:record.value,kind:kind.value,...(kind.value==='observation'?{}:{text:text.value})});
 let revision=0,inFlight=false,current=null;
 function controls(){
  const locked=inFlight||panel.hidden;
  record.disabled=kind.disabled=id.disabled=locked;
  field('draft').hidden=kind.value==='observation';
  text.disabled=locked||field('draft').hidden;
  field('preview').disabled=locked||!identifier(record.value)||(!text.disabled&&!text.value.trim());
  field('status').disabled=locked||!proposalId(id.value);
  const match=!locked&&current&&current.proposal_id===id.value;
  field('approve').disabled=field('reject').disabled=!match||current.draft!==JSON.stringify(draft());
  field('reconcile').disabled=!match||!unknown(current.state);
  field('revoke').disabled=!match||current.state!=='committed';
 }
 function clear(message){
  revision++;current=null;
  details.textContent=body.textContent='';
  details.hidden=body.hidden=true;
  notice.textContent=message;
  controls();
 }
 function showPreview(r,input){
  const s=r.scope,pin=r.source,source=pin?.source;
  if(r.state!=='pending'||pin?.record_id!==input.record_id||r.kind!==input.kind||
     typeof r.text!=='string'||!r.text.trim()||('text' in input&&input.text!==r.text)||
     !Number.isSafeInteger(pin.sequence)||pin.sequence<1||!digest(pin.digest)||
     !Array.isArray(s?.listener_ids)||!s.listener_ids.length||
     ![s.player_id,s.speaker_id,s.role,s.project_id,s.match_id,...s.listener_ids,
       source?.owner,source?.id,source?.revision,r.purpose,r.retention,r.classification].every(identifier))throw Error();
  details.textContent=[
   'Avatar  '+s.speaker_id+' · '+s.role,'Subject  '+s.player_id,'Audience  '+s.listener_ids.join(', '),
   'Encounter  '+s.project_id+' / '+s.match_id,'Source  '+source.owner+' / '+source.id+' @ '+source.revision,
   'Record  '+pin.record_id+' #'+pin.sequence,'Digest  '+pin.digest,'Purpose  '+r.purpose,
   'Retention  '+r.retention,'Classification  '+r.classification,'Exact proposed text'
  ].join('\n');
  body.textContent=r.text;
  details.hidden=body.hidden=false;
 }
 async function run(action){
  controls();
  if(field(action).disabled)return;
  const preview=action==='preview',status=action==='status',previous=current;
  const original=preview?draft():null;
  const input=preview?{request_id:crypto.randomUUID(),...original}:
   status?{proposal_id:id.value}:{request_id:crypto.randomUUID(),proposal_id:id.value,
    preview_digest:previous.preview_digest,action};
  if(preview)id.value='';else text.value='';
  inFlight=true;
  clear(preview?'Preparing a private preview…':status?'Checking status…':'Checking the decision with the owner…');
  const ticket=revision;
  try{
   const operation=preview?'preview':status?'status':'decide';
   const r=await api('/v1/harness/npc-proposal-'+operation,input);
   if(revision!==ticket||panel.hidden)return;
   if(!proposalId(r.proposal_id)||!digest(r.preview_digest)||
      (!preview&&r.proposal_id!==input.proposal_id)||(input.preview_digest&&r.preview_digest!==input.preview_digest)||
      !['pending','committed','rejected','revoked','outcome_unknown','revocation_unknown'].includes(r.state))throw Error();
   if(preview){
    if(JSON.stringify(original)!==JSON.stringify(draft()))throw Error();
    showPreview(r,input);
   }else if([r.kind,r.classification,r.purpose,r.retention].every(identifier)){
    details.textContent=[r.kind+' · '+r.classification,r.purpose+' · '+r.retention,'Preview digest  '+r.preview_digest].join('\n');
    details.hidden=false;
   }
   id.value=r.proposal_id;
   // Only a reviewed preview can authorize a decision. A status receipt can
   // enable reconciliation or withdrawal, never approval of an unseen draft.
   current={proposal_id:r.proposal_id,preview_digest:r.preview_digest,state:r.state,
    draft:preview?JSON.stringify(original):null};
   notice.textContent=preview?'Review the source, audience and exact text before deciding.':
    unknown(r.state)?'Outcome unconfirmed. Reconcile before taking further action.':
    r.state==='pending'?'Pending. Preview the original draft again to review it.':'Proposal '+r.state+'.';
  }catch{
   if(revision===ticket)clear(preview?'No preview confirmed. Check the source and draft.':
    'Result unconfirmed. Check status before another decision.');
  }finally{inFlight=false;controls();}
 }
 for(const action of ['preview','approve','reject','status','reconcile','revoke'])field(action).onclick=()=>run(action);
 record.oninput=text.oninput=()=>clear('');
 id.oninput=()=>{text.value='';clear('');};
 kind.onchange=()=>{text.value='';clear('');};
 return capabilities=>{
  const allowed=capabilities?.npc_proposals?.configured===true;
  if(allowed===!panel.hidden)return;
  panel.hidden=!allowed;
  record.value=id.value=text.value='';
  kind.value='observation';
  clear('');
 };
}
const showNpcProposals=bindNpcProposals();
window.addEventListener('pagehide',()=>showNpcProposals(null));

function taskCard(task,opened){
 const el=document.createElement('article'),title=document.createElement('h3'),state=document.createElement('span');
 const actions=document.createElement('div'),details=document.createElement('details');
 const summary=document.createElement('summary'),pre=document.createElement('pre'),notice=document.createElement('div');
 el.className='task';
 actions.className='actions';
 details.dataset.task=task.id;
 details.open=opened;
 summary.textContent='Inspect provenance, runs & receipts';
 notice.setAttribute('role','status');
 details.append(summary,pre);
 function display(current){
  title.textContent=current.objective;
  state.className='state '+current.state;
  state.textContent=current.state+' · generation '+current.generation+' · sync '+current.canonical_sync.status;
  pre.textContent=JSON.stringify(current,null,2);
  const done=['succeeded','failed','cancelled','outcome-unknown'].includes(current.state);
  steer.disabled=stop.disabled=done;
  task=current;
 }
 const inspect=button('Status',async()=>{
  if(inspect.disabled)return;
  inspect.disabled=true;
  notice.textContent='Reading task…';
  try{
   const current=await api('/v1/harness/tasks/'+encodeURIComponent(task.id));
   if(current.id!==task.id||current.generation<task.generation)throw Error('Unexpected task revision.');
   display(current);
   details.open=true;
   notice.textContent='Inspected '+current.runs.length+' run(s) · '+current.presentations.length+' presentation(s)';
  }catch{
   notice.textContent='Status unavailable. Showing the last recorded snapshot.';
  }finally{inspect.disabled=false;}
 });
 const steer=button('Steer',async()=>{
  steeringTask=task;
  $('#steer-text').value=task.objective;
  $('#steer-error').textContent='';
  $('#steer-dialog').showModal();
  $('#steer-text').focus();
 });
 const stop=button('Stop',async()=>{
  await api('/v1/harness/tasks/'+encodeURIComponent(task.id)+'/stop',{request_id:crypto.randomUUID()});
  await refresh();
 });
 stop.className='stop';
 display(task);
 actions.append(inspect,steer,stop);
 el.append(title,state,actions,notice,details);
 return el;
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
 for(const task of snapshot.tasks.toReversed())$('#tasks').append(taskCard(task,opened.has(task.id)));
 renderedTasks=taskSignature;
 }
 const stream=await api(`/v1/harness/events?after=${cursor}`);for(const e of stream.events){cursor=e.sequence;if(shown.has(e.id))continue;shown.add(e.id);if(e.type==='admitted'&&e.payload.kind==='new_task')message('You',e.payload.input);if(e.type==='presentation_committed')message(`Red · ${e.payload.kind}`,e.payload.body);if(e.type==='worker_progress')message('Fixture progress',e.payload.text);if(e.type==='verification_completed'&&!e.payload.ok)message('Verification failed',e.payload.reason??'The artifact differs from the expected result.');}
 $('#connection').textContent=`Connected · ${snapshot.tasks.length} tasks · replay cursor ${cursor}`;$('#storage-status').textContent=snapshot.storage?`${(snapshot.storage.used_bytes/1048576).toFixed(1)} MiB stored · ${(snapshot.storage.reserved.bytes/1048576).toFixed(1)} MiB reserved · ${(snapshot.storage.max_bytes/1048576).toFixed(0)} MiB limit`:'Storage status unavailable';const capabilities=await api('/capabilities');$('#capabilities').textContent=JSON.stringify(capabilities,null,2);if(capabilities.model_status)renderModelStatus(capabilities.model_status);failures=0;
 showNpcProposals(capabilities);
 }catch(e){showNpcProposals(null);failures++;$('#connection').textContent='Connection interrupted. Durable work remains available; use Refresh to reconnect.';showError(e);}finally{busy=false;}
}
async function poll(){await refresh();if(failures<3&&!document.hidden)timer=setTimeout(poll,1500);}
$('#refresh').onclick=()=>{clearTimeout(timer);poll();};document.addEventListener('visibilitychange',()=>{clearTimeout(timer);if(!document.hidden)poll();});window.addEventListener('pagehide',()=>clearTimeout(timer));
$('#compose').onsubmit=async e=>{e.preventDefault();const submit=e.submitter;submit.disabled=true;$('#error').textContent='';try{mount??=await api('/v1/harness/mounts',{avatar_id:'fixture-avatar-red'});const result=await api('/v1/harness/turns',{request_id:crypto.randomUUID(),mount_id:mount.id,...(conversation?{conversation_id:conversation}:{}),text:$('#prompt').value,fixture_mode:$('#mode').value});conversation=result.conversation_id;$('#prompt').value='';await refresh();}catch(error){showError(error);}finally{submit.disabled=false;}};
$('#steer-dismiss').onclick=()=>$('#steer-dialog').close();
$('#steer-form').onsubmit=async e=>{e.preventDefault();const b=e.submitter;b.disabled=true;try{await api(`/v1/harness/tasks/${steeringTask.id}/steer`,{request_id:crypto.randomUUID(),expected_generation:steeringTask.generation,text:$('#steer-text').value});$('#steer-dialog').close();await refresh();}catch(error){$('#steer-error').textContent=error.message;}finally{b.disabled=false;}};
$('#owner-memory').onclick=async()=>{const b=$('#owner-memory');b.disabled=true;$('#owner-result').textContent='Reading the owner…';try{$('#owner-result').textContent=JSON.stringify(await api('/v1/harness/owner-memory',{avatar_id:'red-reaper'}),null,2);}catch(e){$('#owner-result').textContent=e.message;}finally{b.disabled=false;}};
$('#sync-one').onclick=async()=>{const b=$('#sync-one');b.disabled=true;try{$('#sync-result').textContent=JSON.stringify(await api('/v1/harness/sync',{}),null,2);await refresh();}catch(e){$('#sync-result').textContent=e.message;}finally{b.disabled=false;}};
$('#mount-owner').onclick=async()=>{const b=$('#mount-owner');b.disabled=true;try{ownerMount=await api('/v1/harness/mounts',{avatar_id:'red-reaper'});$('#mount-result').textContent=JSON.stringify(ownerMount,null,2);}catch(e){$('#mount-result').textContent=e.message;}finally{b.disabled=false;}};
$('#red-compose').onsubmit=async e=>{e.preventDefault();const b=e.submitter;b.disabled=true;try{let selected=redConversation?{id:redConversation.mount_id}:ownerMount;if(!selected)selected=await api('/v1/harness/mounts',{avatar_id:'red-reaper'});const r=await api('/v1/harness/chat',{request_id:crypto.randomUUID(),mount_id:selected.id,...(redConversation?{conversation_id:redConversation.id}:{}),...sharedNamespaces(),profile_id:$('#red-profile').value,text:$('#red-prompt').value});redConversation={id:r.conversation_id,mount_id:selected.id};redDraft=false;$('#red-prompt').value='';await refresh();}catch(e){$('#red-status').textContent=e.message;}finally{b.disabled=false;}};
$('#red-stop').onclick=async()=>{try{if(redTurn)await api('/v1/harness/chat-stop',{request_id:crypto.randomUUID(),turn_id:redTurn.id});await refresh();}catch(e){$('#red-status').textContent=e.message;}};
$('#context-form').onsubmit=async e=>{e.preventDefault();const b=e.submitter;b.disabled=true;$('#context-result').textContent='Preparing current memory…';try{ownerMount??=await api('/v1/harness/mounts',{avatar_id:'red-reaper'});const r=await api('/v1/harness/compile-context',{mount_id:ownerMount.id,...sharedNamespaces(),profile_id:$('#context-profile').value,request:$('#context-request').value});const {messages,...receipt}=r;$('#context-result').textContent=JSON.stringify(receipt,null,2);}catch(e){$('#context-result').textContent=e.message;}finally{b.disabled=false;}};
await poll();

$('#worker-form').onsubmit=async e=>{e.preventDefault();const b=e.submitter;b.disabled=true;$('#worker-status').textContent='Admitting task…';try{ownerMount??=await api('/v1/harness/mounts',{avatar_id:'red-reaper'});const admitted=await api('/v1/harness/native-task',{request_id:crypto.randomUUID(),mount_id:ownerMount.id,...sharedNamespaces(),text:$('#worker-prompt').value});selectedWorkerId=admitted.turn_id;await refresh();}catch(e){$('#worker-status').textContent=e.message;}finally{b.disabled=false;}};
$('#worker-stop').onclick=async()=>{try{if(workerTurn)await api('/v1/harness/chat-stop',{request_id:crypto.randomUUID(),turn_id:workerTurn.id});await refresh();}catch(e){$('#worker-status').textContent=e.message;}};

$('#worker-artifact').onclick=async()=>{const b=$('#worker-artifact'),turnId=workerTurn.id;b.disabled=true;$('#worker-artifact-body').textContent='Reading verified artifact…';try{const r=await api('/v1/harness/native-artifact',{turn_id:turnId});if(workerTurn?.id===turnId)$('#worker-artifact-body').textContent=r.body;}catch(e){if(workerTurn?.id===turnId)$('#worker-artifact-body').textContent=e.message;}finally{b.disabled=workerTurn?.state!=='worker-finished';}};

$('#worker-steer-form').onsubmit=async e=>{e.preventDefault();const b=e.submitter;b.disabled=true;try{await api('/v1/harness/native-steer',{request_id:crypto.randomUUID(),turn_id:workerTurn.id,expected_generation:workerTurn.generation??1,text:$('#worker-guidance').value});$('#worker-guidance').value='';await refresh();}catch(e){$('#worker-status').textContent=e.message;}finally{b.disabled=workerTurn?.state!=='running';}};

$('#worker-resume-form').onsubmit=async e=>{e.preventDefault();const b=e.submitter;b.disabled=true;try{const admitted=await api('/v1/harness/native-resume',{request_id:crypto.randomUUID(),turn_id:workerTurn.id,text:$('#worker-resume-text').value});selectedWorkerId=admitted.turn_id;await refresh();}catch(e){$('#worker-status').textContent=e.message;}};

async function discoverNamespaces(more=false){const b=more?$('#memory-more'):$('#memory-discover');b.disabled=true;$('#shared-memory-result').textContent='Reading permitted namespaces…';try{ownerMount??=await api('/v1/harness/mounts',{avatar_id:'red-reaper'});const r=await api('/v1/harness/memory-namespaces',{mount_id:ownerMount.id,after:more?namespaceCursor:'',limit:20});if(!more){$('#memory-namespace').replaceChildren();$('#shared-namespaces').replaceChildren();}for(const ns of r.namespaces){const option=document.createElement('option');option.value=ns.namespace_id;option.textContent=ns.owner_avatar_id+' · '+ns.namespace_id;$('#memory-namespace').append(option);if(ns.namespace_id!==ownerMount.namespace_id)$('#shared-namespaces').append(option.cloneNode(true));}namespaceCursor=r.next_after;$('#memory-more').disabled=!namespaceCursor;$('#memory-read').disabled=!$('#memory-namespace').options.length;$('#shared-memory-result').textContent=namespaceCursor?'More namespaces are available.':$('#shared-namespaces').options.length?'Selected shared sources will be checked again for each request.':'Only Red’s namespace is available under the current binding. No other Avatar namespace is assumed.';}catch(e){$('#shared-memory-result').textContent=e.message;}finally{b.disabled=more?!namespaceCursor:false;}}
async function readSharedMemory(next=false){const b=next?$('#memory-next'):$('#memory-read');b.disabled=true;$('#shared-memory-result').textContent='Reading permitted records…';try{const namespace=next?memoryReadNamespace:$('#memory-namespace').value;const r=await api('/v1/harness/shared-memory',{mount_id:ownerMount.id,namespace_id:namespace,after_sequence:next?memoryCursor:0,limit:20});memoryReadNamespace=namespace;memoryCursor=r.next_after_sequence;$('#shared-memory-result').textContent=JSON.stringify(r,null,2);$('#memory-next').disabled=memoryCursor===null;}catch(e){$('#shared-memory-result').textContent=e.message;}finally{b.disabled=next?memoryCursor===null:false;}}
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

async function checkNpcRoster(swap){
 const check=$('#npc-roster-check'),preview=$('#npc-roster-swap'),status=$('#npc-roster-status');
 if(check.disabled)return;
 check.disabled=preview.disabled=true;
 status.textContent='Checking the private roster…';
 try{
  const roster=await api('/v1/harness/npc-roster',swap?{swap:true}:{});
  if(roster?.schema!=='hapa.npc-roster/v1'||!Array.isArray(roster.seats)||roster.seats.length!==2)throw Error();
  const seats=['A','B'].map(seat=>roster.seats.find(row=>row?.seat===seat));
  const validId=id=>typeof id==='string'&&/^[A-Za-z0-9][A-Za-z0-9:._-]{0,159}$/.test(id);
  for(const row of seats){
   if(!validId(row?.participant_id)||!validId(row.avatar_id)||!validId(row.identity_revision))throw Error();
  }
  if(seats[0].participant_id===seats[1].participant_id||seats[0].avatar_id===seats[1].avatar_id)throw Error();
  const heading=swap?'Swapped preview only':'Configured seats';
  const rows=seats.map(row=>`Seat ${row.seat}\nParticipant  ${row.participant_id}\nAvatar       ${row.avatar_id}\nRevision     ${row.identity_revision}`);
  status.textContent=[heading,...rows].join('\n\n');
 }catch{
  status.textContent='Roster unavailable. Check the private roster binding and connection, then try again.';
 }finally{check.disabled=preview.disabled=false;}
}
$('#npc-roster-check').onclick=()=>checkNpcRoster(false);
$('#npc-roster-swap').onclick=()=>checkNpcRoster(true);

function renderModelStatus(status){
 const pressure=status.system_memory_pressure;$('#system-memory-pressure').textContent=pressure?.observed_at!==null&&pressure?.observed_at!==undefined?`Host memory pressure: ${pressure.level}${pressure.stale?' (stale)':''} · ${Math.round(pressure.age_ms/1000)}s ago · macOS kernel${pressure.reason?' · '+pressure.reason:''}`:`Host memory pressure: unknown · ${pressure?.reason??'not_observed'}`;
 $('#model-status-age').textContent=status.observed_at?`${status.stale?'Last observation (stale)':'Observed'} ${new Date(status.observed_at).toLocaleTimeString()} · ${Math.round(status.age_ms/1000)}s ago`:'Not checked. Use Check local models for a current observation.';
 const signature=JSON.stringify([status.configured,status.profiles]);if(signature===modelStatusSignature)return;modelStatusSignature=signature;
 $('#model-status-rows').replaceChildren();
 if(!status.configured){$('#model-status-rows').textContent='No local inference profiles configured.';return;}
 for(const row of status.profiles){const card=document.createElement('div'),title=document.createElement('p');title.textContent=`${row.profile_id}: ${row.residency.replaceAll('_',' ')}${row.reason?' · '+row.reason:''}`;card.append(title);if(row.context_compatible===false){const warning=document.createElement('p');warning.textContent='Loaded context is smaller than this profile requires.';card.append(warning);}const details=document.createElement('details'),summary=document.createElement('summary'),pre=document.createElement('pre');summary.textContent='Inspect memory, queue and context';pre.textContent=JSON.stringify(row,null,2);details.append(summary,pre);card.append(details);$('#model-status-rows').append(card);}
}
$('#model-refresh').onclick=async()=>{const b=$('#model-refresh');b.disabled=true;$('#model-status-age').textContent='Reading local model owners and host memory pressure…';try{renderModelStatus(await api('/v1/harness/model-status',{refresh:true}));}catch(e){$('#model-status-age').textContent=e.message;}finally{b.disabled=false;}};

$('#worker-reconcile').onclick=async()=>{const b=$('#worker-reconcile'),turnId=workerTurn.id;b.disabled=true;$('#worker-artifact-body').textContent='Inspecting retained work…';try{const r=await api('/v1/harness/native-reconcile',{turn_id:turnId,request_id:crypto.randomUUID()});if(workerTurn?.id===turnId)$('#worker-artifact-body').textContent=JSON.stringify(r,null,2);}catch(e){if(workerTurn?.id===turnId)$('#worker-artifact-body').textContent=e.message;}finally{b.disabled=!['stopped','failed','held','outcome-unknown'].includes(workerTurn?.state);}};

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
   const discuss=button('Discuss this review with Red',async()=>{discuss.disabled=true;note.textContent='Checking Red’s current memory access…';try{ownerMount=await api('/v1/harness/mounts',{avatar_id:'red-reaper'});redConversation=null;redTurn=null;redDraft=true;$('#red-prompt').value=`From saved post-match record ${job.memory_record.record_id} for match ${job.match_id}, tell me the recorded result and what remains uncertain. Distinguish heuristic actions from the model that wrote the review. Cite the saved record and do not invent tactics.`;$('#red-status').textContent='A new conversation about the saved review is prepared. Review the prompt, then send it.';note.textContent='Prompt prepared in Talk with Red. Sending is a separate action.';$('#red-prompt').scrollIntoView({block:'center'});$('#red-prompt').focus();}catch(e){note.textContent=e.message;}finally{discuss.disabled=false;}});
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
