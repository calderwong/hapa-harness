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
 if(prior!==selectedWorkerId)nativeReview.clear();
 const signature=JSON.stringify(workerTurns.map(t=>[t.id,t.state,t.input]));
 if(signature!==workerOptionsSignature){
  const options=workerTurns.toReversed().map(t=>{const option=document.createElement('option');option.value=t.id;option.textContent=`${t.state} · ${t.input.slice(0,140)} · ${t.id.slice(-8)}`;return option;});
  $('#worker-history').replaceChildren(...options);workerOptionsSignature=signature;
 }
 $('#worker-history').disabled=!workerTurns.length;$('#worker-history').value=selectedWorkerId??'';
 $('#worker-status').textContent=workerTurn?JSON.stringify({state:workerTurn.state,generation:workerTurn.generation,guidance:workerTurn.guidance,response:workerTurn.response,reason:workerTurn.reason,verification:workerTurn.verification,capture_completeness:workerTurn.capture_completeness??null,backend_quiescence:workerTurn.backend_quiescence,source_capture:workerTurn.canonical_sync,run_id:workerTurn.run_id,native_session_id:workerTurn.native_session_id},null,2):'No native file task yet.';
 $('#worker-resume').disabled=!workerTurn?.resume_binding||Boolean(workerTurn?.resume_successor)||!['stopped','failed'].includes(workerTurn?.state);
 $('#worker-steer').disabled=workerTurn?.state!=='running';
 nativeReview.update();
 $('#worker-artifact').disabled=workerTurn?.state!=='worker-finished';
 $('#worker-stop').disabled=!workerTurn||['worker-finished','stopped','failed','held','outcome-unknown'].includes(workerTurn.state);
}
const nativeReview=bindNativeReview();
$('#worker-history').onchange=()=>{selectedWorkerId=$('#worker-history').value;renderWorker();};
function bindNpcDialogue(){
 const panel=$('#npc-dialogue'),field=name=>$('#npc-dialogue-'+name);
 const epoch=field('epoch'),grants=field('grants'),text=field('text');
 const status=field('status'),lines=field('lines'),encoder=new TextEncoder();
 const validId=id=>typeof id==='string'&&/^[A-Za-z0-9][A-Za-z0-9:._-]{0,159}$/.test(id);
 let active=null;
 function display(message,body=''){
  status.textContent=message;
  lines.textContent=body;
  lines.hidden=!body;
 }
 function input(){
  const session_epoch=Number(epoch.value),grant_ids=grants.value.split(',').map(s=>s.trim());
  if(!/^\d+$/.test(epoch.value)||!Number.isSafeInteger(session_epoch)||
     grant_ids.length>4||!grant_ids.every(validId)||encoder.encode(text.value).length>2000)return null;
  return {session_epoch,grant_ids,...(text.value.trim()?{text:text.value}:{})};
 }
 function controls(){
  const running=Boolean(active);
  epoch.disabled=grants.disabled=field('clear').disabled=running;
  field('start').disabled=panel.hidden||running||!input();
  field('start').textContent=text.value.trim()?'Send and start dialogue':'Start dialogue';
  field('stop').disabled=field('interrupt').disabled=panel.hidden||!running||active.cancelling;
 }
 function reset(){
  active=null;
  epoch.value=grants.value=text.value='';
  display('Enter the session epoch and one to four grant IDs.');
  controls();
 }
 function finish(outcome){
  if(outcome==='interrupted'){
   display('Interrupted. Edit your message and send it when ready.');
   text.focus();
  }else{
   text.value='';
   display(outcome==='stopped'?'Dialogue stopped.':outcome==='deadline'?'The 30-second deadline expired.':'Dialogue held. Check the current grants.');
  }
 }
 field('start').onclick=async()=>{
  const request=input();
  if(panel.hidden||active||!request)return;
  const run=active={request_id:crypto.randomUUID()};
  controls();
  display('Dialogue in progress. Interrupt to join or stop to end it.');
  try{
   const r=await api('/v1/harness/npc-dialogue',{...request,request_id:run.request_id,deadline_ms:30000});
   if(active!==run||run.cancelling)return;
   if(r.outcome!=='completed'){finish(r.outcome);return;}
   if(!Number.isSafeInteger(r.completed_turns)||r.completed_turns!==request.grant_ids.length||
      !Array.isArray(r.lines)||r.lines.length>r.completed_turns)throw Error();
   const visible=r.lines.map(line=>{
    const {speaker_id,listener_ids,text}=line;
    if(!validId(speaker_id)||!Array.isArray(listener_ids)||!listener_ids.length||listener_ids.length>2||
       !listener_ids.every(validId)||listener_ids.includes(speaker_id)||typeof text!=='string'||
       !text.trim()||encoder.encode(text).length>1200)throw Error();
    return speaker_id+' → '+listener_ids.join(', ')+'\n'+text;
   });
   if(text.value===request.text)text.value='';
   display(r.completed_turns+' turns completed. '+(visible.length?'':'No player-addressed lines.'),visible.join('\n\n'));
  }catch{
   if(active===run&&!run.cancelling)display('Dialogue result unavailable. No message was retried.');
  }finally{
   run.finished=true;
   if(active===run&&(!run.cancelling||run.unconfirmed)){active=null;controls();}
  }
 };
 async function stop(reason){
  const run=active;
  if(!run||run.cancelling||panel.hidden)return;
  // Invalidate output before awaiting acknowledgement. A late completion
  // must never replace a new request, even on an ambiguous stop response.
  run.cancelling=true;
  controls();
  display(reason==='interrupted'?'Interrupt requested…':'Stop requested…');
  try{
   const r=await api('/v1/harness/npc-dialogue-stop',{request_id:run.request_id,reason});
   if(active!==run)return;
   if(r.outcome!==reason)throw Error();
   active=null;
   finish(reason);
  }catch{
   if(active!==run)return;
   run.unconfirmed=true;
   if(run.finished)active=null;
   display('Cancellation unconfirmed. Any late lines will be withheld.');
  }finally{controls();}
 }
 field('interrupt').onclick=()=>stop('interrupted');
 field('stop').onclick=()=>stop('stopped');
 field('clear').onclick=()=>{if(!active)reset();};
 epoch.oninput=grants.oninput=()=>{display('');controls();};
 text.oninput=()=>{
  if(!active)display(encoder.encode(text.value).length>2000?'Shorten the message to 2,000 bytes.':'');
  controls();
 };
 return capabilities=>{
  const allowed=capabilities?.npc_dialogue?.configured===true;
  if(panel.hidden===!allowed)return;
  panel.hidden=!allowed;
  reset();
 };
}
const showNpcDialogue=bindNpcDialogue();
window.addEventListener('pagehide',()=>showNpcDialogue(null));

function bindNpcHistory(){
 const panel=$('#npc-history'),field=name=>$('#npc-history-'+name);
 const epoch=field('epoch'),grants=field('grants'),status=field('status'),read=field('read');
 const views=[field('a'),field('b')];
 let revision=0,busy=false;
 function request(){
  const session_epoch=Number(epoch.value),grant_ids=grants.value.split(',').map(s=>s.trim());
  if(!/^\d+$/.test(epoch.value)||!Number.isSafeInteger(session_epoch)||grant_ids.length!==2||
     grant_ids[0]===grant_ids[1]||!grant_ids.every(s=>/^[a-zA-Z0-9][a-zA-Z0-9:._-]{0,159}$/.test(s)))return null;
  return {session_epoch,grant_ids};
 }
 function controls(){read.disabled=busy||panel.hidden||!request();}
 function clear(message=''){
  revision++;
  for(const view of views){view.hidden=true;view.textContent='';}
  status.textContent=message;
  controls();
 }
 function reset(){epoch.value=grants.value='';clear();}
 // Render only finite metrics, revision numbers and known labels. Never echo
 // server messages, record bodies, grant IDs or participant names.
 function label(value,options){
  if(!options.includes(value))throw Error();
  return value.replaceAll('_',' ');
 }
 function number(value){
  if(!Number.isSafeInteger(value)||value<1)throw Error();
  return '#'+value;
 }
 function scores(m){
  if(m===null)return 'unavailable';
  return ['trust','tension','loyalty'].map(key=>{
   if(!Number.isInteger(m[key])||Math.abs(m[key])>10)throw Error();
   return key+' '+m[key];
  }).join(' · ');
 }
 function format(row,from,to){
  if(row.from!==from||row.to!==to)throw Error();
  const c=row.current,access=label(row.access,['owner-review','perspective-only']);
  const state=label(c.status,['perspective','disputed','unknown','withheld','superseded']);
  const audience=label(c.visibility,['owner-only','granted-perspective','withheld']);
  const hidden=state==='withheld'||audience==='withheld';
  if(access==='perspective-only'&&audience==='owner-only')throw Error();
  const lines=[from+' → '+to+' · '+access,'Audience  '+audience,
   'Current  '+state+(hidden||c.revision===null?'':' · revision '+number(c.revision)),
   hidden?'Scores withheld':scores(c.metrics)];
  if(access==='perspective-only')return [...lines,'History and outstanding proposals are owner-only.'].join('\n');
  if(!Array.isArray(row.history)||row.history.length>12||!Array.isArray(row.outstanding)||
     row.outstanding.length>12||typeof row.truncated!=='boolean')throw Error();
  lines.push('','Visible changes · '+row.history.length+' (newest first)');
  for(const h of row.history){
   if(h.visibility!=='owner-only')throw Error();
   lines.push(number(h.revision)+' · '+label(h.change,['apply','correct','dispute']),
    'Before  '+scores(h.before),'After   '+scores(h.after),
    'Source '+number(h.evidence.source_revision)+' · proposal '+number(h.evidence.proposal_revision));
  }
  lines.push('','Visible outstanding proposals · '+row.outstanding.length);
  for(const p of row.outstanding){
   if(p.visibility!=='owner-only')throw Error();
   const type=label(p.type,['memory','relationship']);
   const kind=label(p.kind,type==='memory'?['observation','interpretation','preference']:['apply','correct','dispute']);
   lines.push(type+' · '+kind+' · '+label(p.state,['pending','stale','outcome_unknown'])+' · source '+number(p.source_revision));
  }
  if(row.truncated)lines.push('Additional entries omitted. Up to 12 per list.');
  return lines.join('\n');
 }
 read.onclick=async()=>{
  const input=request();
  if(panel.hidden||busy||!input)return;
  busy=true;clear('Checking both directions…');
  const ticket=revision;
  try{
   const r=await api('/v1/harness/npc-history',input);
   if(ticket!==revision||panel.hidden)return;
   if(r.schema!=='hapa.npc-history/v1'||r.limit!==12||!Array.isArray(r.directions)||r.directions.length!==2||
      JSON.stringify(input)!==JSON.stringify(request()))throw Error();
   const pair=[format(r.directions[0],'A','B'),format(r.directions[1],'B','A')];
   views.forEach((v,i)=>{v.textContent=pair[i];v.hidden=false;});
   status.textContent='Private snapshot. Counts cover visible entries only.';
  }catch{
   if(ticket===revision)clear('History unavailable. Check the session and both grants.');
  }finally{busy=false;controls();}
 };
 epoch.oninput=grants.oninput=()=>clear();
 field('clear').onclick=reset;
 const configure=capabilities=>{
  const allowed=capabilities?.npc_history?.configured===true;
  if(panel.hidden===!allowed)return;
  panel.hidden=!allowed;reset();
 };
 configure.clear=reset;
 return configure;
}
const showNpcHistory=bindNpcHistory();
window.addEventListener('pagehide',()=>showNpcHistory(null));

function bindNpcProposals(clearHistory=()=>{}){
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
  clearHistory();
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
  }finally{clearHistory();inFlight=false;controls();}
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
const showNpcProposals=bindNpcProposals(showNpcHistory.clear);
window.addEventListener('pagehide',()=>showNpcProposals(null));

function bindNpcRelationships(clearHistory=()=>{}){
 const panel=$('#npc-relationships'),field=name=>$('#npc-relationship-'+name);
 const proposal=field('proposal'),review=field('review'),change=field('change');
 const notice=field('notice'),details=field('details'),keys=['trust','tension','loyalty'];
 const digest=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
 const proposalId=s=>typeof s==='string'&&/^npc:[a-f0-9]{64}$/.test(s);
 const reviewId=s=>typeof s==='string'&&/^relation:[a-f0-9]{64}$/.test(s);
 const valid=v=>v&&['perspective','disputed'].includes(v.classification)&&
  keys.every(k=>Number.isInteger(v[k])&&Math.abs(v[k])<=10);
 const same=(a,b)=>a.classification===b.classification&&keys.every(k=>a[k]===b[k]);
 const direction=r=>r.speaker_id+' → '+r.target_avatar_id+' · '+r.relationship_id;
 const scores=v=>v.classification+'\nTrust '+v.trust+' · Tension '+v.tension+' · Loyalty '+v.loyalty;
 let base=null,decision=null,busy=false,revision=0;
 function allowed(action){
  if(!base||base.id!==proposal.value)return false;
  if(!base.applied)return action==='apply'&&base.current.classification==='perspective';
  return action==='correct'||(action==='dispute'&&base.current.classification!=='disputed');
 }
 function draft(){
  if(!allowed(change.value))return null;
  const request={proposal_id:base.id,version_digest:base.version_digest,change:change.value};
  if(change.value==='dispute')return request;
  const metrics=Object.fromEntries(keys.map(k=>[k,field(k).value===''?NaN:Number(field(k).value)]));
  const after={...metrics,classification:'perspective'};
  return valid(after)&&!same(base.current,after)?{...request,metrics}:null;
 }
 function controls(){
  const locked=busy||panel.hidden;
  proposal.disabled=review.disabled=locked;
  field('inspect').disabled=locked||!proposalId(proposal.value);
  field('status').disabled=locked||!reviewId(review.value);
  change.disabled=locked||!base;
  for(const choice of change.options??[])choice.disabled=!allowed(choice.value);
  for(const key of keys)field(key).disabled=locked||!base||change.value==='dispute';
  const request=draft(),match=!locked&&decision&&review.value===decision.review_id;
  field('preview').disabled=locked||!request;
  field('approve').disabled=field('reject').disabled=!match||!request||decision.preview!==JSON.stringify(request);
  field('reconcile').disabled=!match||decision.state!=='outcome_unknown';
 }
 function reset(message=''){
  revision++;base=decision=null;
  change.value='apply';
  for(const key of keys)field(key).value='';
  details.hidden=true;details.textContent='';notice.textContent=message;
  controls();
 }
 function edit(){
  revision++;decision=null;review.value='';
  if(base){
   details.hidden=false;
   details.textContent=direction(base)+'\nCurrent · revision '+base.revision.sequence+'\n'+scores(base.current);
   notice.textContent=allowed(change.value)?'Preview a change before deciding.':'This change is unavailable for this source.';
  }
  controls();
 }
 function render(r,action,input,request){
  if(![r.speaker_id,r.target_avatar_id,r.relationship_id].every(
    s=>typeof s==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9:._-]{0,159}$/.test(s))||r.speaker_id===r.target_avatar_id)throw Error();
  if(action==='inspect'){
   if(!digest(r.version_digest)||!valid(r.current)||typeof r.applied!=='boolean'||
      !Number.isSafeInteger(r.revision?.sequence)||r.revision.sequence<1||proposal.value!==input.proposal_id)throw Error();
   base={...r,id:input.proposal_id};
   change.value=base.applied?'correct':'apply';
   for(const key of keys)field(key).value=String(base.current[key]);
   edit();return;
  }
  const preview=action==='preview';
  if(!proposalId(r.proposal_id)||!digest(r.preview_digest)||r.review_id!=='relation:'+r.preview_digest||
     !['pending','committed','rejected','outcome_unknown','stale'].includes(r.state)||
     !['apply','correct','dispute'].includes(r.change)||!valid(r.before)||!valid(r.after)||
     (!preview&&r.review_id!==input.review_id))throw Error();
  if(preview){
   const after=request.metrics?{...request.metrics,classification:'perspective'}:{...base.current,classification:'disputed'};
   if(r.state!=='pending'||r.proposal_id!==request.proposal_id||r.change!==request.change||
      direction(r)!==direction(base)||!same(r.before,base.current)||!same(r.after,after)||
      JSON.stringify(request)!==JSON.stringify(draft()))throw Error();
  }
  proposal.value=r.proposal_id;review.value=r.review_id;
  decision={review_id:r.review_id,preview_digest:r.preview_digest,state:r.state,preview:preview?JSON.stringify(request):null};
  details.textContent=[direction(r),r.change+' · '+r.state,'Before',scores(r.before),'After',scores(r.after)].join('\n');
  details.hidden=false;
  notice.textContent=preview?'Review both sets of scores and the direction before deciding.':
   r.state==='stale'?'The owner revision changed. Inspect again before preparing another change.':
   r.state==='outcome_unknown'?'Decision unconfirmed. Reconcile this review.':
   r.state==='pending'?'Pending. Inspect and preview again before deciding.':'Review '+r.state+'. Inspect again for current scores.';
 }
 async function run(action){
  controls();
  if(field(action).disabled)return;
  const request=draft(),preview=action==='preview',inspect=action==='inspect',status=action==='status';
  const input=inspect?{proposal_id:proposal.value}:status?{review_id:review.value}:
   preview?{request_id:crypto.randomUUID(),...request}:
   {request_id:crypto.randomUUID(),review_id:review.value,preview_digest:decision.preview_digest,action};
  busy=true;
  if(inspect||preview)review.value='';
  clearHistory();
  if(!preview)reset();
  decision=null;details.textContent='';details.hidden=true;
  notice.textContent='Checking the disposable owner…';controls();
  const ticket=revision;
  try{
   const operation=inspect||preview||status?action:'decide';
   const result=await api('/v1/harness/npc-relationship-'+operation,input);
   if(ticket===revision&&!panel.hidden)render(result,action,input,request);
  }catch{
   if(ticket===revision)reset(inspect||preview?'No verified preview. Inspect the accepted proposal again.':
    'Result unconfirmed. Check this review ID before another decision.');
  }finally{clearHistory();busy=false;controls();}
 }
 proposal.oninput=()=>{review.value='';reset();};
 review.oninput=()=>{proposal.value='';reset();};
 change.onchange=()=>{if(base)for(const key of keys)field(key).value=String(base.current[key]);edit();};
 for(const key of keys)field(key).oninput=edit;
 for(const action of ['inspect','preview','approve','reject','status','reconcile'])field(action).onclick=()=>run(action);
 return capabilities=>{
  const allowed=capabilities?.npc_relationships?.configured===true;
  if(panel.hidden===!allowed)return;
  panel.hidden=!allowed;
  proposal.value=review.value='';
  reset();
 };
}
const showNpcRelationships=bindNpcRelationships(showNpcHistory.clear);
window.addEventListener('pagehide',()=>showNpcRelationships(null));

function bindEncounterTrace(){
 const node=name=>$('#encounter-'+name);
 const turn=node('turn'),inspect=node('inspect'),mark=node('mark');
 const status=node('status'),summary=node('summary'),events=node('events');
 const pending=new Map(),full=new Set();
 let signature,selected='',epoch=0,waiting=false,ids=new Set();
 const label=value=>typeof value==='string'&&value.length?value:'unknown';
 const count=n=>Number.isSafeInteger(n)&&n>=0?n:'unknown';
 const time=n=>Number.isSafeInteger(n)&&Math.abs(n)<=8640000000000000?new Date(n).toISOString():'unknown';
 function controls(){
  inspect.disabled=waiting||!ids.has(selected);
  mark.disabled=inspect.disabled||full.has(selected);
  mark.textContent=full.has(selected)?'Marker limit reached':pending.has(selected)?'Retry same marker':'Mark moment';
 }
 function clear(message){
  summary.hidden=events.hidden=true;
  summary.textContent=events.textContent='';
  status.textContent=message;
 }
 turn.onchange=()=>{
  epoch++;
  selected=ids.has(turn.value)?turn.value:'';
  clear(!selected?'No saved turn selected.':pending.has(selected)?
   'Marker delivery uncertain. Retry uses the same request.':
   'Inspect a snapshot or add a timestamped marker to this turn. No prompt text is recorded by the marker.');
  controls();
 };
 async function read(write){
  if(waiting||!ids.has(selected)||selected!==turn.value||(write&&full.has(selected)))return;
  const turn_id=selected,current=epoch;
  waiting=true;
  clear(write?'Recording marker…':'Reading trace…');
  controls();
  try{
   if(write&&!pending.has(turn_id))pending.set(turn_id,crypto.randomUUID());
   const result=await api('/v1/harness/encounter-'+(write?'mark':'trace'),
    write?{turn_id,request_id:pending.get(turn_id)}:{turn_id});
   if(result?.schema!=='hapa.encounter-trace/v1'||result.turn_id!==turn_id||
      !Array.isArray(result.events)||result.events.length>128)throw Error();
   if(write)pending.delete(turn_id);
   if(current!==epoch)return;
   const origin=result.source==='fixture'?'Fixture':result.source==='journal'?'Host journal observation':'Source unknown';
   status.textContent=(write?'Marker recorded. ':'')+origin+' · snapshot only. Inspect again to refresh.';
   const elapsed=count(result.elapsed_ms);
   summary.textContent=[
    label(result.state)+' · '+(elapsed==='unknown'?'elapsed time unknown':elapsed+' ms elapsed'),
    'Admitted '+time(result.admitted_at),
    'Turn '+turn_id,
    'Profile '+label(result.profile_id)+' · model '+label(result.model_id),
    'Prepared input tokens '+count(result.input_tokens)+' · out '+count(result.output_tokens)+' · dispatches '+count(result.model_requests),
    'Context digest '+label(result.context_digest),
    result.audio?.reason==='audio_not_attached'?'Audio unavailable · no audio attached. Deadline misses and dropouts unknown.':'Audio measurements unknown.',
    result.truncated===true?'Partial trace · some stages omitted.':result.truncated===false?'Recorded stages':'Trace coverage unknown'
   ].join('\n');
   const spans=new Map((result.spans??[]).map(span=>[span.dispatch_sequence,span]));
   events.textContent=result.events.map(event=>{
    const stage=event.type==='encounter_marker'?'★ Human marker':label(event.type).replaceAll('_',' ');
    const when=time(event.observed_at);
    const offset=when!=='unknown'&&time(result.admitted_at)!=='unknown'?event.observed_at-result.admitted_at:null;
    const span=spans.get(event.sequence);
    const detail=span?(count(span.elapsed_ms)==='unknown'?' · duration unknown':' · '+span.elapsed_ms+' ms duration'):'';
    return '#'+count(event.sequence)+'  '+(offset===null?when:(offset>=0?'+':'')+offset+' ms')+'  '+stage+detail;
   }).join('\n')||'No stages returned.';
   summary.hidden=events.hidden=false;
  }catch(error){
   if(write&&error.message==='encounter_marker_limit'){
    pending.delete(turn_id);
    full.add(turn_id);
    if(current===epoch)clear('This turn has eight markers. Inspect the trace to review them.');
    return;
   }
   if(current===epoch)clear(write?'Marker delivery uncertain. Retry uses the same request.':'Trace unavailable. Inspect again to retry.');
  }finally{waiting=false;controls();}
 }
 inspect.onclick=()=>read(false);
 mark.onclick=()=>read(true);
 return rows=>{
  // Reuse the existing turn list. No trace reads or writes during refresh.
  const choices=(rows??[]).filter(t=>t.id&&(t.kind==='chat'||t.kind==='worker')).map(t=>
   [t.id,(t.kind==='worker'?'File task':'Chat')+' · '+label(t.state)+' · '+label(t.profile_id)+' · '+t.id]).reverse();
  const next=JSON.stringify(choices);
  if(next===signature)return;
  signature=next;
  ids=new Set(choices.map(([id])=>id));
  turn.replaceChildren(...choices.map(([id,title])=>{
   const option=document.createElement('option');option.value=id;option.textContent=title;return option;
  }));
  turn.disabled=!choices.length;
  turn.value=ids.has(selected)?selected:choices[0]?.[0]??'';
  if(turn.value!==selected||!selected)turn.onchange();
 };
}
const setEncounterTurns=bindEncounterTrace();

function bindEncounterWindow(){
 const field=id=>$('#window-'+id);
 const panel=field('panel'),jump=field('latest'),pause=field('pause'),save=field('export'),follow=field('follow');
 const status=field('status'),list=field('rows'),marked=field('marked');
 const filters=[[field('host'),'host_ref'],[field('avatar'),'avatar_ref'],[field('profile'),'profile_id']];
 let snapshot=null,paused=false,epoch=0,loading=false,message='',remaining=0;
 const keys=(o,names)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).every(k=>names.split(' ').includes(k));
 const safe=v=>v===null||typeof v==='boolean'||Number.isSafeInteger(v)||
  (typeof v==='string'&&v.length<=240&&!/[\/\\\r\n]/.test(v));
 const metadata=(o,names)=>keys(o,names)&&Object.values(o).every(safe);
 function valid(data){
  // Refuse to export an expanded server contract without reviewing its fields.
  const fields='schema turn_id source host_ref avatar_ref run_ref profile_id model_id admitted_at elapsed_ms input_tokens output_tokens cache_read_tokens context_limit model_requests context_digest source_revision_digest marked state profile_digest input_basis clock context_sequence request_basis truncated resource_attribution gpu_percent ane_percent';
  return keys(data,'schema through after partial clock rows')&&data.schema==='hapa.encounter-window/v1'&&
   data.clock==='host journal UTC milliseconds'&&Number.isSafeInteger(data.through)&&Number.isSafeInteger(data.after)&&
   typeof data.partial==='boolean'&&Array.isArray(data.rows)&&data.rows.length<=32&&
   data.rows.every(({events,spans,audio,schema,model_id,...row})=>
    (!schema||schema==='hapa.encounter-trace/v1')&&metadata(row,fields)&&
    (model_id==null||typeof model_id==='string'&&/^[\w.-]+(?:\/[\w.-]+)?$/.test(model_id))&&
    (!audio||metadata(audio,'state reason deadline_misses dropouts'))&&
    Array.isArray(events)&&events.length<=128&&events.every(e=>metadata(e,'sequence type observed_at'))&&
    Array.isArray(spans)&&spans.length<=128&&spans.every(s=>metadata(s,'dispatch_sequence end_sequence request elapsed_ms outcome')));
 }
 const show=v=>v??'unknown';
 function element(tag,text){
  const item=document.createElement(tag);
  item.textContent=text;
  return item;
 }
 function render(){
  pause.disabled=(!snapshot&&!remaining)||paused;
  follow.disabled=loading||remaining>0;
  save.disabled=marked.disabled=!snapshot;
  jump.disabled=loading;
  const rows=snapshot?.rows??[];
  const visible=rows.filter(r=>(!marked.checked||r.marked===true)&&
   filters.every(([select,key])=>!select.value||select.value===show(r[key])));
  const max=Math.max(1,...rows.map(r=>r.elapsed_ms??0));
  status.textContent=[message,snapshot&&(paused?'Paused':remaining?'Following · '+remaining+' reads left':'Snapshot')+' through #'+snapshot.through+
   ' · after #'+snapshot.after+(snapshot.partial?' · partial':'')+' · '+visible.length+' of '+rows.length+' turns'+
   (visible.length?'':rows.length?' · no filter matches':' · empty window')].filter(Boolean).join(' ');
  list.replaceChildren();
  for(const r of visible){
   const article=document.createElement('article');
   const source=r.source==='fixture'?'Fixture':r.source==='journal'?'Host observation':'Source unknown';
   const elapsed=r.elapsed_ms==null?'Duration unknown':r.elapsed_ms+' ms';
   article.append(element('strong',(r.marked?'★ Marked · ':'')+show(r.profile_id)+' · '+show(r.state)),
    element('p',source+' · '+elapsed));
   if(r.elapsed_ms!=null){
    const bar=document.createElement('meter');
    bar.max=max;bar.value=r.elapsed_ms;bar.setAttribute('aria-label','Turn elapsed milliseconds on this window’s scale');
    article.append(bar);
   }
   article.append(element('p','Prepared '+show(r.input_tokens)+' · cache read '+show(r.cache_read_tokens)+
    ' · output '+show(r.output_tokens)+' tokens\nContext limit '+show(r.context_limit)+' · dispatches '+show(r.model_requests)));
   const refs=document.createElement('details');
   refs.append(element('summary','Turn and context references'),element('p',[
    'Turn '+show(r.turn_id),'Host '+show(r.host_ref),'Avatar '+show(r.avatar_ref),'Model '+show(r.model_id),
    'Context '+show(r.context_digest),'Source revision '+show(r.source_revision_digest),
    'GPU and Neural Engine attribution unmeasured.'
   ].join('\n')));
   article.append(refs);
   const stages=document.createElement('details');
   stages.append(element('summary','Stages and markers · '+r.events.length));
   let prior=null;
   for(const entry of r.events){
    const mark=entry.type==='encounter_marker';
    const delta=prior!=null&&entry.observed_at!=null&&entry.observed_at>=prior?
     ' · +'+(entry.observed_at-prior)+' ms':'';
    stages.append(element(mark?'strong':'p','#'+entry.sequence+' '+
     (mark?'★ Human marker':entry.type.replaceAll('_',' '))+delta));
    prior=entry.observed_at;
   }
   article.append(stages);list.append(article);
  }
 }
 function freeze(){
  epoch++;remaining=0;paused=Boolean(snapshot);message='';render();
 }
 pause.onclick=freeze;
 panel.ontoggle=()=>{if(!panel.open)freeze();};
 for(const [filter] of filters)filter.onchange=render;
 marked.onchange=render;
 async function load(){
  if(loading||!panel.open)return;
  const token=++epoch;
  loading=true;message='Reading latest window…';render();
  try{
   const data=await api('/v1/harness/encounter-window',{});
   if(token!==epoch||!panel.open)return;
   if(!valid(data))throw Error();
   snapshot=data;paused=false;message='';
   for(const [select,key] of filters){
    const previous=select.value,values=[...new Set(data.rows.map(r=>show(r[key])))];
    const options=['',...values].map(value=>{
     const option=element('option',value||'All');option.value=value;return option;
    });
    select.replaceChildren(...options);select.disabled=false;select.value=values.includes(previous)?previous:'';
   }
  }catch{
   if(token===epoch){remaining=0;message=snapshot?'Update unavailable. Keeping prior snapshot.':'Window unavailable.';}
  }finally{loading=false;render();}
 }
 jump.onclick=()=>{remaining=0;return load();};
 follow.onclick=()=>{
  if(!panel.open||loading||remaining)return;
  remaining=20;paused=false;return load();
 };
 save.onclick=()=>{
  if(!snapshot||!panel.open)return;
  const link=document.createElement('a');
  link.download='private-encounter-'+snapshot.through+'.json';
  link.href=URL.createObjectURL(new Blob([JSON.stringify(snapshot)],{type:'application/json'}));
  try{link.click();}finally{URL.revokeObjectURL(link.href);}
 };
 // Reuse the existing snapshot loop. A changed cursor permits one read.
 // Never run a timer, queue work behind a request or retry a failed read.
 return sequence=>{
  if(!remaining||!panel.open||paused||loading||!snapshot||sequence<=snapshot.through)return;
  remaining--;return load();
 };
}
const encounterWindow=bindEncounterWindow();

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
  details.timeline?.close();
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
 actions.append(inspect,button('Timeline',async()=>showTaskTimeline(task,details,pre)),steer,stop);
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
 setEncounterTurns(snapshot.chat_turns);
 const taskSignature=JSON.stringify(snapshot.tasks);
 if(taskSignature!==renderedTasks){
 const opened=new Set([...document.querySelectorAll('#tasks details[open]')].map(d=>d.dataset.task));
 $('#tasks').replaceChildren();
 for(const task of snapshot.tasks.toReversed())$('#tasks').append(taskCard(task,opened.has(task.id)));
 renderedTasks=taskSignature;
 }
 const stream=await api(`/v1/harness/events?after=${cursor}`);for(const e of stream.events){cursor=e.sequence;if(shown.has(e.id))continue;shown.add(e.id);if(e.type==='admitted'&&e.payload.kind==='new_task')message('You',e.payload.input);if(e.type==='presentation_committed')message(`Red · ${e.payload.kind}`,e.payload.body);if(e.type==='worker_progress')message('Fixture progress',e.payload.text);if(e.type==='verification_completed'&&!e.payload.ok)message('Verification failed',e.payload.reason??'The artifact differs from the expected result.');}
 $('#connection').textContent=`Connected · ${snapshot.tasks.length} tasks · replay cursor ${cursor}`;$('#storage-status').textContent=snapshot.storage?`${(snapshot.storage.used_bytes/1048576).toFixed(1)} MiB stored · ${(snapshot.storage.reserved.bytes/1048576).toFixed(1)} MiB reserved · ${(snapshot.storage.max_bytes/1048576).toFixed(0)} MiB limit`:'Storage status unavailable';const capabilities=await api('/capabilities');$('#capabilities').textContent=JSON.stringify(capabilities,null,2);if(capabilities.model_status)renderModelStatus(capabilities.model_status);failures=0;
 void encounterWindow(cursor);
 showManualProfiles(capabilities);
 showContextSkills(capabilities.model_context?.skills);
 showNpcDialogue(capabilities);
 showNpcProposals(capabilities);
 showNpcRelationships(capabilities);
 showNpcHistory(capabilities);
 }catch(e){setEncounterTurns(null);showManualProfiles(null);showContextSkills(null);clearPrepared();showNpcDialogue(null);showNpcProposals(null);showNpcRelationships(null);showNpcHistory(null);failures++;$('#connection').textContent='Connection interrupted. Durable work remains available; use Refresh to reconnect.';showError(e);}finally{busy=false;}
}
async function poll(){await refresh();if(failures<3&&!document.hidden)timer=setTimeout(poll,1500);}
$('#refresh').onclick=()=>{clearTimeout(timer);poll();};document.addEventListener('visibilitychange',()=>{clearTimeout(timer);if(!document.hidden)poll();});window.addEventListener('pagehide',()=>clearTimeout(timer));
$('#compose').onsubmit=async e=>{e.preventDefault();const submit=e.submitter;submit.disabled=true;$('#error').textContent='';try{mount??=await api('/v1/harness/mounts',{avatar_id:'fixture-avatar-red'});const result=await api('/v1/harness/turns',{request_id:crypto.randomUUID(),mount_id:mount.id,...(conversation?{conversation_id:conversation}:{}),text:$('#prompt').value,fixture_mode:$('#mode').value});conversation=result.conversation_id;$('#prompt').value='';await refresh();}catch(error){showError(error);}finally{submit.disabled=false;}};
$('#steer-dismiss').onclick=()=>$('#steer-dialog').close();
$('#steer-form').onsubmit=async e=>{e.preventDefault();const b=e.submitter;b.disabled=true;try{await api(`/v1/harness/tasks/${steeringTask.id}/steer`,{request_id:crypto.randomUUID(),expected_generation:steeringTask.generation,text:$('#steer-text').value});$('#steer-dialog').close();await refresh();}catch(error){$('#steer-error').textContent=error.message;}finally{b.disabled=false;}};
$('#owner-memory').onclick=async()=>{const b=$('#owner-memory');b.disabled=true;$('#owner-result').textContent='Reading the owner…';try{$('#owner-result').textContent=JSON.stringify(await api('/v1/harness/owner-memory',{avatar_id:'red-reaper'}),null,2);}catch(e){$('#owner-result').textContent=e.message;}finally{b.disabled=false;}};
async function checkGameSummary(){
 const button=$('#game-summary-check'),status=$('#game-summary-status');
 if(button.disabled)return;
 button.disabled=true;
 status.textContent='Checking the local capture queue…';
 try{
  const s=await api('/v1/harness/game-summary-status',{});
  if(s.schema!=='hapa.game-summary-status/v1')throw Error();
  const count=n=>Number.isSafeInteger(n)&&n>=0?String(n):'unknown';
  const c=s.capacity,q=s.summary;
  const lines=['Local space remaining · '+count(c.remaining_events)+' event slots · '+count(c.remaining_bytes)+' bytes',
    'Held · '+count(s.held_events)+'    Unassigned · '+count(s.unassigned_events)+'    Raw local game events · '+count(s.local_only_events),
    'These groups can overlap.'];
  if(s.configured&&q)lines.push('Game summaries · '+count(q.pending)+' pending · '+count(q.uncertain)+' uncertain · '+count(q.held)+' held · '+count(q.acknowledged)+' acknowledged',
   s.admission_available?'Local room for one game summary.':'Hold the next summary until capacity is available.');
  else lines.push('Game capture unavailable. Delivery counts unknown.');
  status.textContent=lines.join('\n');
 }catch{status.textContent='Game capture status unavailable. No event was sent.';}
 finally{button.disabled=false;}
}
$('#game-summary-check').onclick=checkGameSummary;
$('#sync-one').onclick=async()=>{const b=$('#sync-one');b.disabled=true;try{$('#sync-result').textContent=JSON.stringify(await api('/v1/harness/sync',{}),null,2);await refresh();}catch(e){$('#sync-result').textContent=e.message;}finally{b.disabled=false;}};
$('#mount-owner').onclick=async()=>{const b=$('#mount-owner');b.disabled=true;clearPrepared();showNpcHistory.clear();try{ownerMount=await api('/v1/harness/mounts',{avatar_id:'red-reaper'});$('#mount-result').textContent=JSON.stringify(ownerMount,null,2);}catch(e){$('#mount-result').textContent=e.message;}finally{showNpcHistory.clear();b.disabled=false;}};
// Preserve the user's selection even if a binding disappears. A disabled
// selection must not quietly route a draft to a different model.
function showManualProfiles(capabilities){
 const select=$('#red-profile'),available=capabilities?.model_status?.optional_profiles??[];
 for(const profile of available){
  if(profile.manual_only!==true||Array.from(select.options).some(o=>o.value===profile.id))continue;
  const option=document.createElement('option');
  option.value=profile.id;option.dataset.manual='true';select.append(option);
 }
 for(const option of select.options){
  if(option.dataset.manual!=='true')continue;
  const bound=available.some(p=>p.id===option.value&&p.manual_only===true&&p.configured===true)&&
   capabilities.native_conversation?.configured===true&&capabilities.model_context?.configured===true&&
   capabilities.model_context.profiles?.some(p=>p.id===option.value);
  if(option.selected&&!bound)clearRoutePreview();
  option.disabled=!bound;
  option.textContent=option.value+(bound?' · manual text chat':' · unconfigured');
 }
}
// One local expiry per visible reading. No polling or provider refresh.
function wireRoutePreview(){
 const preview=$('#route-preview'),profile=$('#red-profile'),draft=$('#red-prompt'),reading=$('#route-reading');
 let epoch=0,expiry;
 function clear(){
  epoch++;clearTimeout(expiry);reading.textContent='';reading.hidden=true;preview.disabled=false;
 }
 draft.addEventListener('input',clear);
 profile.addEventListener('change',clear);
 preview.onclick=async()=>{
  if(preview.disabled)return;
  clear();
  if(!draft.value.trim()){reading.hidden=false;reading.textContent='Enter a message to preview its route.';return;}
  const n=epoch,body={profile_id:profile.value,text:draft.value};
  preview.disabled=true;reading.hidden=false;reading.textContent='Checking the draft against local settings…';
  try{
   const result=await api('/v1/harness/route-preview',body);
   if(n!==epoch)return;
   if(body.profile_id!==profile.value||body.text!==draft.value){clear();return;}
   if(result.schema!=='hapa.route-preview/v1')throw Error();
   const {route,observation:o}=result;
   const label=route.profile_id+' · '+route.reason+'. Draft '+result.draft_bytes+' bytes. Context '+result.context_tokens+
     ' tokens, output limit '+result.max_output_tokens+'. Prompt tokens, cost and latency unknown. ';
   const stale=()=>{reading.textContent=label+'Cached reading expired. Residency and pressure unknown.';};
   if(o.status==='unknown')reading.textContent=label+'No matching model observation. Residency and pressure unknown.';
   else{
    const age=Math.max(o.age_ms,Date.now()-o.observed_at);
    const remaining=Math.min(o.expires_at,o.pressure_expires_at??o.expires_at)-Date.now();
    if(o.status!=='current'||remaining<=0||Date.now()<o.observed_at)
     reading.textContent=label+'Stale reading ('+Math.floor(age/1000)+' s at preview). Residency and pressure unknown.';
    else{
     reading.textContent=label+'Observed '+Math.floor(age/1000)+' s ago at preview · '+o.residency.replaceAll('_',' ')+
       ' · host pressure '+o.pressure+' · allocated '+(o.allocation_bytes===null?'unknown':Math.round(o.allocation_bytes/1048576)+' MiB')+
       (o.context_compatible===false?'. Observed context is too small.':'');
     expiry=setTimeout(stale,remaining);
    }
   }
  }catch{if(n===epoch)reading.textContent='Route unavailable. Your draft is unchanged. Check the selected profile and message size.';}
  finally{if(n===epoch)preview.disabled=false;}
 };
 window.addEventListener('pagehide',clear);
 document.addEventListener('visibilitychange',()=>{if(document.hidden)clear();});
 return clear;
}

function wireAllowanceDemo(){
 const picker=$('#allowance-provider'),read=$('#allowance-read'),display=$('#allowance-reading');
 const samples=new Map();
 let epoch=0,expiry;
 function show(){
  clearTimeout(expiry);
  const id=picker.value,s=samples.get(id),label=id==='demo-orbit'?'Orbit':'Tide';
  if(!s){display.textContent='No sample for '+label+'.';return;}
  const title=label+' · '+s.window_minutes+' min window · sample '+new Date(s.observed_at).toISOString()+
   ' · reset '+new Date(s.reset_at).toISOString()+'. ';
  const expired=()=>{display.textContent=title+'Sample expired. Remaining '+s.unit+' unknown.';};
  const remaining=s.expires_at-Date.now();
  if(s.status!=='current'||remaining<=0||Date.now()<s.observed_at){expired();return;}
  display.textContent=title+s.remaining+' of '+s.limit+' '+s.unit+' remaining in this example.';
  expiry=setTimeout(expired,remaining);
 }
 function change(){epoch++;read.disabled=false;show();}
 picker.onchange=change;
 read.onclick=async()=>{
  if(read.disabled)return;
  const n=++epoch,provider_id=picker.value,observed_at=Date.now();
  clearTimeout(expiry);read.disabled=true;display.textContent='Reading example…';samples.delete(provider_id);
  try{
   const r=await api('/v1/harness/provider-allowance',{provider_id,observed_at});
   if(n!==epoch||picker.value!==provider_id)return;
   if(!r.synthetic||r.schema!=='hapa.provider-allowance/v1'||r.provider_id!==provider_id||
      r.observed_at!==observed_at||r.status==='unknown')throw Error();
   samples.set(provider_id,r);
   show();
  }catch{if(n===epoch)display.textContent='Sample unavailable. Remaining allowance unknown.';}
  finally{if(n===epoch)read.disabled=false;}
 };
 function clear(){epoch++;clearTimeout(expiry);samples.clear();display.textContent='No active sample.';read.disabled=false;}
 window.addEventListener('pagehide',clear);
 document.addEventListener('visibilitychange',()=>{if(document.hidden)clear();});
}
const clearRoutePreview=wireRoutePreview();
wireAllowanceDemo();

$('#red-compose').onsubmit=async e=>{
 e.preventDefault();
 const b=e.submitter,profile=$('#red-profile'),profile_id=profile.value;
 b.disabled=true;
 try{
  if(profile.selectedOptions[0]?.disabled)throw Error('Select an available conversation profile.');
  let selected=redConversation?{id:redConversation.mount_id}:ownerMount;
  if(!selected)selected=await api('/v1/harness/mounts',{avatar_id:'red-reaper'});
  if(profile.value!==profile_id||profile.selectedOptions[0]?.disabled)throw Error('Conversation profile changed. Check your selection and send again.');
  const r=await api('/v1/harness/chat',{request_id:crypto.randomUUID(),mount_id:selected.id,...(redConversation?{conversation_id:redConversation.id}:{}),...sharedNamespaces(),profile_id,text:$('#red-prompt').value});
  redConversation={id:r.conversation_id,mount_id:selected.id};redDraft=false;clearRoutePreview();$('#red-prompt').value='';await refresh();
 }catch(e){$('#red-status').textContent=e.message;}finally{b.disabled=false;}
};
$('#red-stop').onclick=async()=>{try{if(redTurn)await api('/v1/harness/chat-stop',{request_id:crypto.randomUUID(),turn_id:redTurn.id});await refresh();}catch(e){$('#red-status').textContent=e.message;}};
function wireScopeCheck(){
 const form=$('#scope-check'),reading=$('#scope-reading');
 let revision=0;
 const clear=()=>{revision++;reading.textContent='';};
 form.oninput=clear;
 form.onsubmit=async e=>{
  e.preventDefault();const button=e.submitter;if(button.disabled)return;
  const n=++revision;
  reading.textContent='Checking namespace metadata…';button.disabled=true;
  try{
   const r=await api('/v1/harness/memory-scope',{avatar_id:$('#scope-actor').value,namespace_id:$('#scope-namespace').value});
   if(n!==revision)return;
   if(r.schema!=='hapa.memory-scope/v1'||!r.same_domain||!r.distinct_owners||r.record_bodies_returned!==0||r.grant_issued)throw Error();
   reading.textContent='Distinct owner namespaces verified · revisions '+r.owned_revision+' and '+r.shared_revision+
    '. No memory text returned. Game admission and encounter permissions remain separate.';
  }catch{if(n===revision)reading.textContent='Could not verify this pairing under the current owner policy.';}
  finally{button.disabled=false;}
 };
 window.addEventListener('pagehide',clear);
}
let contextGeneration=0,procedureSignature=null;
function clearPrepared(){
 contextGeneration++;
 $('#context-changes').textContent='';
 $('#context-result').textContent='';
}
function showContextSkills(list){
 const rows=Array.isArray(list)?list:[],signature=JSON.stringify(rows);
 if(signature===procedureSignature)return;
 if(procedureSignature!==null)clearPrepared();
 procedureSignature=signature;
 const panel=$('#context-procedures'),select=$('#context-skills');
 panel.hidden=rows.length===0;select.replaceChildren();
 for(const item of rows){
  const option=document.createElement('option');
  option.value=item.id;option.textContent=item.id+' · '+item.purpose;
  select.append(option);
 }
}
function describeChanges(report){
 if(!report||report.status==='unavailable')return 'Comparison unavailable. Prepare a fresh baseline.';
 const fmt=n=>n??'unknown',o=report.omissions;
 const lines=[report.status==='baseline'?'Baseline saved for this purpose.':
  report.changes.length+' changes shown · '+fmt(report.no_longer_visible)+' no longer in the permitted selection.',
  'Omissions by stage · owner '+fmt(o.owner)+' · selection '+fmt(o.selection)+' · token budget '+fmt(o.budget)+'.'];
 for(const v of report.changes){
  const prior=v.previous_revision===null?'':'r'+v.previous_revision+' → ';
  lines.push(v.source+' '+v.id+' · '+v.change+' · '+prior+'r'+v.revision+' · '+v.reason.replaceAll('_',' '));
 }
 if(report.truncated)lines.push('Only a bounded comparison is available.');
 return lines.join('\n');
}
function wireContextPreparation(){
 $('#context-form').oninput=clearPrepared;
 $('#shared-namespaces').addEventListener('change',clearPrepared);
 window.addEventListener('pagehide',clearPrepared);
 $('#context-form').onsubmit=async e=>{
  e.preventDefault();const b=e.submitter;if(b.disabled)return;
  clearPrepared();
  const current=contextGeneration;
  b.disabled=true;$('#context-result').textContent='Preparing current memory…';
  try{
   const skill_ids=[...$('#context-skills').selectedOptions].map(s=>s.value);
   if(skill_ids.length>4)throw Error('skill limit');
   const selection={...sharedNamespaces(),profile_id:$('#context-profile').value,request:$('#context-request').value,skill_ids};
   ownerMount??=await api('/v1/harness/mounts',{avatar_id:'red-reaper'});
   if(current!==contextGeneration)return;
   const r=await api('/v1/harness/compile-context',{mount_id:ownerMount.id,...selection});
   if(current!==contextGeneration)return;
   const {messages,changes,...receipt}=r;
   $('#context-changes').textContent=describeChanges(changes);
   $('#context-result').textContent=JSON.stringify(receipt,null,2);
  }catch(error){
   if(current!==contextGeneration)return;
   clearPrepared();
   if(error.message!=='skill limit'){
    ownerMount=null;$('#shared-namespaces').replaceChildren();$('#memory-namespace').replaceChildren();
    $('#shared-memory-result').textContent='';$('#mount-result').textContent='';$('#game-context-result').textContent='';
    memoryCursor=memoryReadNamespace=namespaceCursor=null;
    for(const id of ['#memory-more','#memory-next','#memory-read'])$(id).disabled=true;
   }
   $('#context-result').textContent=error.message==='skill limit'?'Select up to four procedures.':
     'Preparation unavailable. Check the owner, profile and procedure grants, then rediscover shared sources.';
  }finally{b.disabled=false;}
 };
}
wireScopeCheck();
wireContextPreparation();
await poll();

$('#worker-form').onsubmit=async e=>{e.preventDefault();const b=e.submitter;b.disabled=true;$('#worker-status').textContent='Admitting task…';try{ownerMount??=await api('/v1/harness/mounts',{avatar_id:'red-reaper'});const admitted=await api('/v1/harness/native-task',{request_id:crypto.randomUUID(),mount_id:ownerMount.id,...sharedNamespaces(),text:$('#worker-prompt').value});selectedWorkerId=admitted.turn_id;await refresh();}catch(e){$('#worker-status').textContent=e.message;}finally{b.disabled=false;}};
$('#worker-stop').onclick=async()=>{try{if(workerTurn)await api('/v1/harness/chat-stop',{request_id:crypto.randomUUID(),turn_id:workerTurn.id});await refresh();}catch(e){$('#worker-status').textContent=e.message;}};

$('#worker-artifact').onclick=async()=>{const b=$('#worker-artifact'),turnId=workerTurn.id;b.disabled=true;$('#worker-artifact-body').textContent='Reading verified artifact…';try{const r=await api('/v1/harness/native-artifact',{turn_id:turnId});if(workerTurn?.id===turnId)$('#worker-artifact-body').textContent=r.body;}catch(e){if(workerTurn?.id===turnId)$('#worker-artifact-body').textContent=e.message;}finally{b.disabled=workerTurn?.state!=='worker-finished';}};

$('#worker-steer-form').onsubmit=async e=>{e.preventDefault();const b=e.submitter;b.disabled=true;try{await api('/v1/harness/native-steer',{request_id:crypto.randomUUID(),turn_id:workerTurn.id,expected_generation:workerTurn.generation??1,text:$('#worker-guidance').value});$('#worker-guidance').value='';await refresh();}catch(e){$('#worker-status').textContent=e.message;}finally{b.disabled=workerTurn?.state!=='running';}};

$('#worker-resume-form').onsubmit=async e=>{e.preventDefault();const b=e.submitter;b.disabled=true;try{const admitted=await api('/v1/harness/native-resume',{request_id:crypto.randomUUID(),turn_id:workerTurn.id,text:$('#worker-resume-text').value});selectedWorkerId=admitted.turn_id;await refresh();}catch(e){$('#worker-status').textContent=e.message;}};

async function discoverNamespaces(more=false){const b=more?$('#memory-more'):$('#memory-discover');b.disabled=true;$('#shared-memory-result').textContent='Reading permitted namespaces…';try{ownerMount??=await api('/v1/harness/mounts',{avatar_id:'red-reaper'});const r=await api('/v1/harness/memory-namespaces',{mount_id:ownerMount.id,after:more?namespaceCursor:'',limit:20});if(!more){clearPrepared();$('#memory-namespace').replaceChildren();$('#shared-namespaces').replaceChildren();}for(const ns of r.namespaces){const option=document.createElement('option');option.value=ns.namespace_id;option.textContent=ns.owner_avatar_id+' · '+ns.namespace_id;$('#memory-namespace').append(option);if(ns.namespace_id!==ownerMount.namespace_id)$('#shared-namespaces').append(option.cloneNode(true));}namespaceCursor=r.next_after;$('#memory-more').disabled=!namespaceCursor;$('#memory-read').disabled=!$('#memory-namespace').options.length;$('#shared-memory-result').textContent=namespaceCursor?'More namespaces are available.':$('#shared-namespaces').options.length?'Selected shared sources will be checked again for each request.':'Only Red’s namespace is available under the current binding. No other Avatar namespace is assumed.';}catch(e){$('#shared-memory-result').textContent=e.message;}finally{b.disabled=more?!namespaceCursor:false;}}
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

function bindNativeReview(){
 const inspect=$('#worker-reconcile'),body=$('#worker-artifact-body'),recover=document.createElement('button');
 recover.type='button';recover.textContent='Recover file receipt';recover.hidden=true;
 inspect.after(recover);body.setAttribute('role','status');
 let pin=null,epoch=0,reading=false;
 const eligible=()=>['stopped','failed','held','outcome-unknown'].includes(workerTurn?.state);
 function update(){
  inspect.disabled=reading||!eligible();
  recover.hidden=inspect.disabled||!pin||pin.turn_id!==workerTurn?.id;
 }
 function clear(){epoch++;reading=false;pin=null;body.textContent='';update();}
 async function review(repair){
  if(reading||!eligible()||(repair&&(!pin||pin.turn_id!==workerTurn.id)))return;
  const turn_id=workerTurn.id,request={turn_id,request_id:crypto.randomUUID(),...(repair?pin:{})};
  const nonce=++epoch;
  reading=true;pin=null;update();
  body.textContent=repair?'Verifying the published file and recovering its receipt…':'Inspecting retained work…';
  try{
   const result=await api('/v1/harness/native-reconcile',request);
   if(nonce!==epoch||turn_id!==workerTurn?.id||!eligible())return;
   const effect=result.effects.find(e=>e.operation_id===result.recoverable_operation_id);
   if(!repair&&effect)pin={turn_id,recover_operation_id:effect.operation_id,expected_intent_digest:effect.intent_digest};
   const note=pin?'A file receipt can be recovered without running the worker again.':
    result.recovered_operation_id?'File receipt recovered. The worker outcome remains unchanged.':'Retained file evidence';
   body.textContent=note+'\nBackend shutdown remains unverified.\n'+JSON.stringify(result,null,2);
  }catch(e){
   if(nonce===epoch)body.textContent=e.message+(repair?' Inspect again to check the saved receipt.':'');
  }finally{if(nonce===epoch){reading=false;update();}}
 }
 inspect.onclick=()=>review(false);
 recover.onclick=()=>review(true);
 return {clear,update};
}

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

async function showTaskTimeline(task,details,pre){
 details.timeline?.close();
 const create=tag=>document.createElement(tag);
 const panel=create('section'),filter=create('select'),label=create('label'),status=create('p'),list=create('pre');
 const actions=create('div'),scopes=[];
 function option(name,scope){
  const el=create('option');
  el.textContent=name;el.value=String(scopes.length);scopes.push(scope);filter.append(el);
 }
 option('Entire task',{});
 for(const run of task.runs)option('Run '+run.generation+' · '+run.id.slice(-8),{run_id:run.id});
 const turns=new Set([task.turn_id,...task.presentations.map(p=>p.turn_id)]);
 for(const id of turns)if(id)option('Turn · '+id.slice(-8),{turn_id:id});
 filter.value='0';label.textContent='Timeline for ';label.append(filter);
 let cursor=null,loading=false;
 const first=button('First page',async()=>read(0)),next=button('Next page',async()=>read(cursor));
 const close=button('Return to details',async()=>view.close());
 const view={close(){if(details.timeline===view){details.timeline=null;panel.remove();pre.hidden=false;}}};
 details.timeline=view;details.open=true;pre.hidden=true;
 actions.className='actions';actions.append(first,next,close);
 status.setAttribute('role','status');panel.append(label,status,list,actions);pre.before(panel);
 const utc=value=>value===null?'unknown':new Date(value).toISOString();
 const title=e=>'#'+e.sequence+' · '+e.type.replaceAll('_',' ');
 async function read(after){
  if(loading||after===null||details.timeline!==view)return;
  loading=true;first.disabled=next.disabled=filter.disabled=true;
  status.textContent='Reading timeline…';list.textContent='';
  try{
   const scope=scopes[Number(filter.value)];
   const page=await api('/v1/harness/task-timeline',{task_id:task.id,...scope,after});
   if(details.timeline!==view)return;
   if(page.task_id!==task.id||page.run_id!==(scope.run_id??null)||page.turn_id!==(scope.turn_id??null)||page.after!==after)
    throw Error('Unexpected timeline');
   cursor=page.next_after;
   status.textContent=(page.last_event?'Last event '+title(page.last_event):'No recorded events')+
    ' · '+(page.ended_at===null?'End open':'Ended '+utc(page.ended_at));
   list.textContent=page.events.map(e=>[
    title(e),[e.run_id&&'Run '+e.run_id.slice(-8),e.turn_id&&'Turn '+e.turn_id.slice(-8)].filter(Boolean).join(' · '),
    'Observed '+utc(e.observed_at),'Source   '+utc(e.source_at)
   ].filter(Boolean).join('\n')).join('\n\n');
  }catch{
   cursor=null;status.textContent='Timeline unavailable. Try the first page again.';
  }finally{
   loading=false;filter.disabled=first.disabled=false;next.disabled=cursor===null;
  }
 }
 filter.onchange=()=>read(0);
 await read(0);
}
