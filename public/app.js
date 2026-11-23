const $=s=>document.querySelector(s);let mount,conversation,cursor=0,busy=false,timer,failures=0;const shown=new Set();let renderedTasks=null,steeringTask=null,ownerMount=null;
async function session(){const r=await fetch('/session',{method:'POST',headers:{'X-Hapa-Intent':'first-party'}});if(!r.ok)throw Error('Local session could not be established.');}
async function api(path,body,retried=false){const r=await fetch(path,{method:body?'POST':'GET',headers:body?{'Content-Type':'application/json','X-Hapa-Intent':'first-party'}:{},...(body?{body:JSON.stringify(body)}:{})});const d=await r.json();if(r.status===401&&d.pre_dispatch&&!retried){await session();return api(path,body,true);}if(!r.ok)throw Error(d.message||d.error);return d;}
function message(who,body){const el=document.createElement('div');el.className=`message ${who==='You'?'human':''}`;const label=document.createElement('small');label.textContent=who;el.append(label,document.createTextNode(body));$('#messages .empty')?.remove();$('#messages').append(el);el.scrollIntoView({block:'nearest'});}
function button(label,fn,disabled=false){const b=document.createElement('button');b.textContent=label;b.disabled=disabled;b.onclick=()=>fn().catch(showError);return b;}
function showError(e){$('#error').textContent=e.message;}
async function refresh(){if(busy)return;busy=true;try{
 const snapshot=await api('/v1/harness/snapshot');mount=snapshot.mounts.find(m=>m.fixture)??mount;conversation=snapshot.conversations.find(c=>c.mount_id===mount?.id)?.id??conversation;
 const taskSignature=JSON.stringify(snapshot.tasks);
 if(taskSignature!==renderedTasks){
 const opened=new Set([...document.querySelectorAll('#tasks details[open]')].map(d=>d.dataset.task));
 $('#tasks').replaceChildren();
 for(const task of snapshot.tasks.toReversed()){
  const el=document.createElement('article');el.className='task';const title=document.createElement('h3');title.textContent=task.objective;const state=document.createElement('span');state.className=`state ${task.state}`;state.textContent=`${task.state} · generation ${task.generation} · sync ${task.canonical_sync.status}`;el.append(title,state);
  const actions=document.createElement('div');actions.className='actions';const done=['succeeded','failed','cancelled','outcome-unknown'].includes(task.state);
  actions.append(button('Status',async()=>{await api('/v1/harness/turns',{request_id:crypto.randomUUID(),mount_id:task.mount_id,conversation_id:task.conversation_id,text:'How is the task going?',kind:'status',task_id:task.id});await refresh();}));
  actions.append(button('Steer',async()=>{steeringTask=task;$('#steer-text').value=task.objective;$('#steer-error').textContent='';$('#steer-dialog').showModal();$('#steer-text').focus();},done));
  const stop=button('Stop',async()=>{await api(`/v1/harness/tasks/${task.id}/stop`,{request_id:crypto.randomUUID()});await refresh();},done);stop.className='stop';actions.append(stop);el.append(actions);
  const details=document.createElement('details'),summary=document.createElement('summary'),pre=document.createElement('pre');details.dataset.task=task.id;details.open=opened.has(task.id);summary.textContent='Inspect provenance, runs & receipts';pre.textContent=JSON.stringify(task,null,2);details.append(summary,pre);el.append(details);$('#tasks').append(el);
 }
 renderedTasks=taskSignature;
 }
 const stream=await api(`/v1/harness/events?after=${cursor}`);for(const e of stream.events){cursor=e.sequence;if(shown.has(e.id))continue;shown.add(e.id);if(e.type==='admitted'&&e.payload.kind==='new_task')message('You',e.payload.input);if(e.type==='presentation_committed')message(`Red · ${e.payload.kind}`,e.payload.body);if(e.type==='worker_progress')message('Fixture progress',e.payload.text);if(e.type==='verification_completed'&&!e.payload.ok)message('Verification failed',e.payload.reason??'The artifact differs from the expected result.');}
 $('#connection').textContent=`Connected · ${snapshot.tasks.length} tasks · replay cursor ${cursor}`;$('#capabilities').textContent=JSON.stringify(await api('/capabilities'),null,2);failures=0;
 }catch(e){failures++;$('#connection').textContent='Connection interrupted. Durable work remains available; use Refresh to reconnect.';showError(e);}finally{busy=false;}
}
async function poll(){await refresh();if(failures<3&&!document.hidden)timer=setTimeout(poll,1500);}
$('#refresh').onclick=()=>{clearTimeout(timer);poll();};document.addEventListener('visibilitychange',()=>{clearTimeout(timer);if(!document.hidden)poll();});window.addEventListener('pagehide',()=>clearTimeout(timer));
$('#compose').onsubmit=async e=>{e.preventDefault();const submit=e.submitter;submit.disabled=true;$('#error').textContent='';try{mount??=await api('/v1/harness/mounts',{avatar_id:'fixture-avatar-red'});const result=await api('/v1/harness/turns',{request_id:crypto.randomUUID(),mount_id:mount.id,...(conversation?{conversation_id:conversation}:{}),text:$('#prompt').value,fixture_mode:$('#mode').value});conversation=result.conversation_id;$('#prompt').value='';await refresh();}catch(error){showError(error);}finally{submit.disabled=false;}};
$('#steer-dismiss').onclick=()=>$('#steer-dialog').close();
$('#steer-form').onsubmit=async e=>{e.preventDefault();const b=e.submitter;b.disabled=true;try{await api(`/v1/harness/tasks/${steeringTask.id}/steer`,{request_id:crypto.randomUUID(),expected_generation:steeringTask.generation,text:$('#steer-text').value});$('#steer-dialog').close();await refresh();}catch(error){$('#steer-error').textContent=error.message;}finally{b.disabled=false;}};
$('#owner-memory').onclick=async()=>{const b=$('#owner-memory');b.disabled=true;$('#owner-result').textContent='Reading the owner…';try{$('#owner-result').textContent=JSON.stringify(await api('/v1/harness/owner-memory',{avatar_id:'red-reaper'}),null,2);}catch(e){$('#owner-result').textContent=e.message;}finally{b.disabled=false;}};
$('#sync-one').onclick=async()=>{const b=$('#sync-one');b.disabled=true;try{$('#sync-result').textContent=JSON.stringify(await api('/v1/harness/sync',{}),null,2);await refresh();}catch(e){$('#sync-result').textContent=e.message;}finally{b.disabled=false;}};
$('#mount-owner').onclick=async()=>{const b=$('#mount-owner');b.disabled=true;try{ownerMount=await api('/v1/harness/mounts',{avatar_id:'red-reaper'});$('#mount-result').textContent=JSON.stringify(ownerMount,null,2);}catch(e){$('#mount-result').textContent=e.message;}finally{b.disabled=false;}};
$('#context-form').onsubmit=async e=>{e.preventDefault();const b=e.submitter;b.disabled=true;$('#context-result').textContent='Preparing current memory…';try{ownerMount??=await api('/v1/harness/mounts',{avatar_id:'red-reaper'});const r=await api('/v1/harness/compile-context',{mount_id:ownerMount.id,profile_id:$('#context-profile').value,request:$('#context-request').value});const {messages,...receipt}=r;$('#context-result').textContent=JSON.stringify(receipt,null,2);}catch(e){$('#context-result').textContent=e.message;}finally{b.disabled=false;}};
await poll();
