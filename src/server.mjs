import {assertStateWritable,recoveryState,inspectStateLock} from './state-guard.mjs';
import {GameRoleReview} from './game-role-review.mjs';
import { Vision } from './vision.mjs';
import { createServer } from 'node:http';
import {GameMemory,GameMemoryOwner} from './game-memory.mjs';
import {loadNpcRelationships} from './npc-relationships.mjs';
import {loadNpcProposals} from './npc-proposals.mjs';
import {NpcHistory} from './npc-history.mjs';
import {NpcDialogue} from './npc-dialogue.mjs';
import {NpcPerspective} from './npc-perspective.mjs';
import {loadNpcRoster} from './npc-roster.mjs';
import {GameParticipant} from './game-participant.mjs';
import {GameRole} from './game-role.mjs';
import {GameRoleSession} from './game-role-session.mjs';
import {RoleGameDecision} from './game-role-decision.mjs';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { readFileSync, writeFileSync, existsSync, unlinkSync, mkdirSync, lstatSync } from 'node:fs';
import { resolve, join, dirname, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { OptimizerController } from './optimizer-controller.mjs';
import { OptimizerWorkflow } from './optimizer-workflow.mjs';
import {createConfiguredOptimizerHost} from './optimizer-config.mjs';
import { Application } from './application.mjs';
import { CharacterOwner } from './owner.mjs';
import { CaptureOwner } from './capture-owner.mjs';
import { CaptureSync } from './capture-sync.mjs';
import { AvatarOwner } from './avatar-owner.mjs';
import { ModelContext } from './model-context.mjs';
import { ModelStatus } from './model-status.mjs';
import { Conversation } from './conversation.mjs';
import { Runtime } from './runtime.mjs';
import { fail, VERSION } from './contract.mjs';
const base=fileURLToPath(new URL('../',import.meta.url));
function requireProposalScratch(root,path) {
 const dir=dirname(path);
 const refuse=()=>fail('npc_proposal_isolated_fixture_required',undefined,403);
 if(resolve(path)!==path||!basename(dir).startsWith('hapa-harness-npc-')||resolve(root)!==join(dir,'state'))refuse();
 // Validate before opening any journal, reading a recovery marker or
 // attempting dead-PID reclamation. A linked live state is never a fixture.
 for(const p of [dir,root,join(root,'fixture')]){
  const stat=lstatSync(p,{throwIfNoEntry:false});
  if(!stat&&p!==dir)continue;
  if(!stat?.isDirectory()||stat.uid!==process.getuid()||(stat.mode&0o077))refuse();
 }
 for(const name of ['journal.db','fixture/worker.db','../owner.db']){
  for(const ext of ['','-shm','-wal','-journal']){
   const stat=lstatSync(join(root,name+ext),{throwIfNoEntry:false});
   if(stat&&(!stat.isFile()||stat.nlink!==1||stat.uid!==process.getuid()))refuse();
  }
 }
}
const equal=(a,b)=>typeof a==='string'&&a.length===b.length&&timingSafeEqual(Buffer.from(a),Buffer.from(b));
export async function startServer({root=resolve('.runtime'),port=0,host='127.0.0.1',interval=150,recoveryOnly=false,ownerConfig=null,captureConfig=null,avatarConfig=null,contextConfig=null,nativeConfig=null,gameConfig=null,npcConfig=null,npcProposalConfig=null,npcRelationshipConfig=null,gameMemoryConfig=null,optimizerHost=null,optimizerHostFactory=null,optimizerConfig=null,optimizerSchedule=null}={}) {
 if(npcRelationshipConfig&&(!npcProposalConfig||dirname(npcRelationshipConfig)!==dirname(npcProposalConfig)))
  fail('npc_relationship_binding_required',undefined,403);
 if(npcProposalConfig)requireProposalScratch(root,npcProposalConfig);
 const recovery=recoveryState(root);
 if(recoveryOnly){if(recovery?.state!=='reconciliation_required'||nativeConfig||gameConfig||npcConfig||npcProposalConfig||gameMemoryConfig||optimizerHost||optimizerHostFactory||optimizerConfig||optimizerSchedule)fail('recovery_mode_binding');if(existsSync(join(root,'superseded.json')))fail('state_owner_superseded');}
 else assertStateWritable(root);
 if(existsSync(join(root,'state-operation.lock'))&&!['vision-analyze','vision-reconcile'].includes(JSON.parse(readFileSync(join(root,'state-operation.lock'),'utf8')).role))fail('state_operation_locked');
 if(host!=='127.0.0.1')fail('non_loopback_forbidden');
 if([optimizerHost,optimizerHostFactory,optimizerConfig].filter(Boolean).length>1||optimizerHostFactory&&typeof optimizerHostFactory!=='function')fail('optimizer_host_factory_conflict');
 if(npcConfig&&!gameConfig)fail('npc_game_config_required');
 const npcRoster=npcConfig?loadNpcRoster(npcConfig):null;
 const gameMemoryOwner=gameMemoryConfig?new GameMemoryOwner(gameMemoryConfig):null;
 const owner=ownerConfig?new CharacterOwner(ownerConfig):null;
 const captureOwner=captureConfig?new CaptureOwner(captureConfig):null;
 const avatarOwner=avatarConfig?new AvatarOwner(avatarConfig):null;
 if(npcProposalConfig){
  const dir=dirname(npcProposalConfig);
  if(!npcRoster?.isDisposableIn(dir)||dirname(npcConfig)!==dir||dirname(gameConfig)!==dir||
     ownerConfig||captureConfig||avatarConfig||contextConfig||nativeConfig||gameMemoryConfig||
     optimizerConfig||optimizerHost||optimizerHostFactory||optimizerSchedule)
    fail('npc_proposal_isolated_fixture_required',undefined,403);
 }
 const modelContext=contextConfig?new ModelContext(contextConfig):null;
 mkdirSync(root,{recursive:true,mode:0o700});
 const lock=join(root,'supervisor.lock');
 try{writeFileSync(lock,JSON.stringify({pid:process.pid}),{flag:'wx',mode:0o600});}catch(e){
  if(e.code!=='EEXIST')throw e;
  const previous=inspectStateLock(lock);
  if(previous==='process-present')fail('supervisor_running','An existing supervisor lock has a live PID. Check its identity before reuse.',409);
  if(previous==='invalid')fail('lock_invalid','Inspect the existing supervisor lock before recovery.',409);
  fail('supervisor_reconciliation_required','Previous ownership is unresolved. Inspect state before managed recovery.',409);
 }
 const rt=new Runtime(root,{recoveryOnly});const application=new Application(rt,owner,captureOwner?new CaptureSync(rt.j,captureOwner):null,avatarOwner,modelContext);const tokenPath=join(root,'operator.token');
 application.npcRoster=npcRoster;
 application.game=gameConfig?new GameParticipant(gameConfig,rt):null;
 application.npcRecall=npcRoster?.recallFor(application.game)??null;
 application.npcPerspective=application.npcRecall?new NpcPerspective({game:application.game,recall:application.npcRecall}):null;
 application.npcDialogue=npcRoster?.dialogue&&application.npcPerspective?new NpcDialogue(application.npcPerspective):null;
 application.gameMemory=new GameMemory(rt,{reader:avatarOwner,writer:gameMemoryOwner,capture:application.capture,game:application.game});
 const conversation=nativeConfig&&avatarOwner&&modelContext?new Conversation(rt,avatarOwner,modelContext,nativeConfig):null;application.conversation=conversation;
 const modelStatus=new ModelStatus(conversation?.config.profiles);application.modelStatus=modelStatus;application.vision=new Vision(root);
 application.gameRole=avatarOwner&&modelContext&&application.game?new GameRole(rt,{reader:avatarOwner,compiler:modelContext,onChange:role=>application.roleDecision?.changed(role)}):null;
 application.roleDecision=new RoleGameDecision({game:application.game,roles:application.gameRole,compiler:modelContext,modelStatus});
 application.gameSession=new GameRoleSession(rt,{reader:avatarOwner,game:application.game,roles:application.gameRole});
 application.gameRoleReview=new GameRoleReview(rt,{game:application.game,memory:application.gameMemory,transport:application.roleDecision});
 const foreground=()=>Boolean(conversation?.active||(application.ownerBusy&&!application.optimizerOwnerBusy)||application.game?.active.size||rt.j.all('chat-turn').some(t=>t.state==='queued'));
 let optimizer,optimizerController;
 try{
  application.npcProposals=npcProposalConfig?loadNpcProposals(npcProposalConfig,rt,application.npcRecall):null;
  application.npcRelationships=npcRelationshipConfig?
    loadNpcRelationships(npcRelationshipConfig,rt,application.npcProposals,npcProposalConfig):null;
  application.npcHistory=application.npcRelationships?new NpcHistory({
   runtime:rt,recall:application.npcRecall,proposals:application.npcProposals,relationships:application.npcRelationships
  }):null;
  if(application.npcPerspective)application.npcPerspective.history=application.npcHistory;
  if(optimizerHostFactory)optimizerHost=await optimizerHostFactory({runtime:rt,owner:avatarOwner,compiler:modelContext,foreground});
  if(optimizerConfig)optimizerHost=await createConfiguredOptimizerHost({path:optimizerConfig,runtime:rt,owner:avatarOwner,compiler:modelContext,profiles:conversation?.config.profiles,foreground});
  optimizer=new OptimizerWorkflow(rt,{host:optimizerHost});optimizerController=new OptimizerController(optimizer,{config:optimizerSchedule,foreground});
 }catch(error){
  let incomplete=false;for(const close of [()=>optimizer?.close(),()=>optimizerHost?.linkedHost!==optimizerHost?optimizerHost?.linkedHost?.close?.():undefined,()=>optimizerHost?.close?.(),()=>gameMemoryOwner?.close(),()=>modelStatus.close(),()=>conversation?.close(),()=>owner?.close(),()=>captureOwner?.close(),()=>avatarOwner?.close(),()=>application.npcRelationships?.close(),()=>application.npcProposals?.close(),()=>npcRoster?.close(),()=>modelContext?.close(),()=>rt.close()]){try{await close();}catch{incomplete=true;}}
  if(!incomplete)unlinkSync(lock);throw error;
 }
 application.optimizer=optimizer;optimizer.controller=optimizerController;if(conversation)conversation.selectionProvider=async(mountId,turnId)=>{await optimizerHost?.refresh?.();return optimizer.selection(mountId,turnId);};
 if(!existsSync(tokenPath))writeFileSync(tokenPath,randomBytes(32).toString('hex'),{mode:0o600,flag:'wx'});
 const token=readFileSync(tokenPath,'utf8');const sessions=new Map();let authority,timer,closed=false,quiescing=false,closing=null;const requests=new Set(),sockets=new Set();
 const routes={
  '/v1/harness/vision-models':'vision-models','/v1/harness/vision-analyze':'vision-analyze',
  '/v1/harness/memory-scope':'memory-scope',
  '/v1/harness/route-preview':'route-preview',
  '/v1/harness/provider-allowance':'provider-allowance',
  '/v1/harness/encounter-window':'encounter-window',
  '/v1/harness/encounter-trace':'encounter-trace',
  '/v1/harness/encounter-mark':'encounter-mark',
  '/v1/harness/task-timeline':'task-timeline',
  '/v1/harness/model-status':'model-status',
  '/v1/harness/npc-relationship-inspect':'npc-relationship-inspect',
  '/v1/harness/npc-relationship-preview':'npc-relationship-preview',
  '/v1/harness/npc-relationship-decide':'npc-relationship-decide',
  '/v1/harness/npc-relationship-status':'npc-relationship-status',
  '/v1/harness/npc-history':'npc-history',
  '/v1/harness/npc-position-check':'npc-position-check',
  '/v1/harness/npc-dialogue':'npc-dialogue',
  '/v1/harness/npc-dialogue-stop':'npc-dialogue-stop',
  '/v1/harness/npc-perspective-check':'npc-perspective-check',
  '/v1/harness/npc-proposal-preview':'npc-proposal-preview',
  '/v1/harness/npc-proposal-decide':'npc-proposal-decide',
  '/v1/harness/npc-proposal-status':'npc-proposal-status',
  '/v1/harness/npc-roster':'npc-roster',
  '/v1/harness/npc-recall-check':'npc-recall-check',
  '/v1/harness/game-role-open':'game-role-open','/v1/harness/game-role-close':'game-role-close','/v1/harness/game-role-bind':'game-role-bind','/v1/harness/game-role-decision':'game-role-decision','/v1/harness/game-role-result':'game-role-result',
  '/v1/harness/game-role-review':'game-role-review','/v1/harness/game-role-review-result':'game-role-review-result','/v1/harness/game-role-review-cancel':'game-role-review-cancel','/v1/harness/game-role-memory':'game-role-memory','/v1/harness/game-role-memory-step':'game-role-memory-step',
  '/v1/harness/game-context':'game-context','/v1/harness/game-memory':'game-memory','/v1/harness/game-memory-step':'game-memory-step','/v1/harness/game-memory-status':'game-memory-status',
  '/v1/harness/game-summary-status':'game-summary-status',
  '/v1/harness/game-chat':'game-chat','/v1/harness/game-decision':'game-decision','/v1/harness/game-decision-cancel':'game-decision-cancel','/v1/harness/game-status':'game-status','/v1/harness/game-review':'game-review','/v1/harness/game-result':'game-result','/v1/harness/game-summary':'game-summary',
  '/v1/harness/optimizer-status':'optimizer-status','/v1/harness/optimizer-start':'optimizer-start','/v1/harness/optimizer-step':'optimizer-step','/v1/harness/optimizer-stop':'optimizer-stop','/v1/harness/optimizer-rollback':'optimizer-rollback',
  '/v1/harness/mounts':'mount','/v1/harness/turns':'turn','/v1/harness/context':'context','/v1/harness/memory':'memory','/v1/harness/owner-memory':'owner-memory',
  '/v1/harness/sync':'sync','/v1/harness/sync-status':'sync-status',
  '/v1/harness/memory-namespaces':'memory-namespaces','/v1/harness/shared-memory':'shared-memory','/v1/harness/native-resume':'native-resume','/v1/harness/native-steer':'native-steer','/v1/harness/native-reconcile':'native-reconcile','/v1/harness/native-artifact':'native-artifact','/v1/harness/native-task':'native-task','/v1/harness/chat':'chat','/v1/harness/chat-stop':'chat-stop','/v1/harness/avatar-memory':'avatar-memory','/v1/harness/compile-context':'compile-context',
 };
 const send=(res,status,data,headers={})=>{res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff',...headers});res.end(JSON.stringify(data));};
 const firstParty=req=>req.headers.host===authority&&req.headers.origin===`http://${authority}`&&req.headers['sec-fetch-site']==='same-origin'&&req.headers['x-hapa-intent']==='first-party';
 const handle=async(req,res)=>{
  try{
   if(closed)return send(res,503,{error:'supervisor_closing',pre_dispatch:true});
   if(req.headers.host!==authority)fail('host_rejected',undefined,403);
   const u=new URL(req.url,`http://${authority}`);
   if(req.method==='GET'&&u.pathname==='/health')return send(res,200,{ok:true,contract_version:VERSION,recovery:recoveryOnly?'reconciliation_only':null});
   if(req.method==='GET'&&['/','/app.js','/style.css','/docs'].includes(u.pathname)){
    const f=u.pathname==='/docs'?join(base,'README.md'):join(base,'public',u.pathname==='/'?'index.html':u.pathname.slice(1));
    res.writeHead(200,{'Content-Type':u.pathname==='/app.js'?'text/javascript':u.pathname==='/style.css'?'text/css':u.pathname==='/docs'?'text/plain':'text/html','Cache-Control':'no-store','Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'",'X-Content-Type-Options':'nosniff'});return res.end(readFileSync(f));
   }
   let data=Buffer.alloc(0);for await(const chunk of req){data=Buffer.concat([data,chunk]);if(data.length>(u.pathname==='/v1/harness/vision-analyze'?2850000:32768))fail('request_too_large',undefined,413);}
   if(closed)fail('supervisor_closing',undefined,503);
   if(req.method==='POST'&&u.pathname==='/session'){
    if(!firstParty(req)||data.length)fail('session_origin_rejected',undefined,403);
    const now=Date.now();for(const [key,expiry] of sessions)if(expiry<=now)sessions.delete(key);
    if(sessions.size>=64)fail('session_capacity',undefined,503);
    const sid=randomBytes(32).toString('hex');sessions.set(sid,now+30*60*1000);
    return send(res,200,{ok:true},{'Set-Cookie':`hapa_session=${sid}; HttpOnly; SameSite=Strict; Path=/; Max-Age=1800`});
   }
   const bearer=req.headers.authorization?.startsWith('Bearer ')?req.headers.authorization.slice(7):'';
   const cookie=req.headers.cookie?.split(';').map(x=>x.trim()).find(x=>x.startsWith('hapa_session='))?.slice(13);
   const api=equal(bearer,token);const browser=cookie&&sessions.get(cookie)>Date.now();
   if(!api&&!browser)return send(res,401,{error:'authentication_required',pre_dispatch:true});
   if((browser&&!api)&&req.method!=='GET'&&!firstParty(req))fail('csrf_rejected',undefined,403);
   if(req.headers.origin&&req.headers.origin!==`http://${authority}`)fail('origin_rejected',undefined,403);
   if(quiescing&&req.method!=='GET')fail('supervisor_quiescing',undefined,409);
   if(req.method==='POST'&&u.pathname==='/v1/harness/quiesce'){
    if(recoveryOnly)fail('recovery_quiesce_not_supported');
    let input;try{input=JSON.parse(data.toString('utf8'));}catch{fail('invalid_json');}
    if(Object.keys(input).some(k=>k!=='lease_nonce')||typeof input.lease_nonce!=='string')fail('backup_source_lease');
    const lease=JSON.parse(readFileSync(join(root,'state-operation.lock'),'utf8'));
    if(lease.role!=='state-backup'||lease.nonce!==input.lease_nonce||!Number.isSafeInteger(lease.pid)||lease.pid<1)fail('backup_source_lease');process.kill(lease.pid,0);
    const activeTasks=rt.j.all('task').some(t=>!['succeeded','failed','cancelled','outcome-unknown'].includes(t.state));
    const activeTurns=rt.j.all('chat-turn').some(t=>!['answered','worker-finished','failed','stopped','held','outcome-unknown'].includes(t.state));
    if(activeTasks||activeTurns||application.ownerBusy||application.capture?.busy||owner?.active||captureOwner?.active||avatarOwner?.active||modelContext?.active||conversation?.active||application.game?.active.size||application.roleDecision?.active.size||optimizer.busy)fail('supervisor_not_idle',undefined,409);
    quiescing=true;clearInterval(timer);send(res,202,{ok:true,dispatch_fenced:true,shutdown:'requested; confirm owned process and lock closure'});
    setImmediate(()=>close().then(()=>server.emit('quiesced')).catch(e=>process.stderr.write(`Supervisor close held: ${e.code??'cleanup_failed'}\n`)));return;
   }

   if(req.method==='GET'&&u.pathname==='/v1/harness/diagnostics')return send(res,200,await application.execute('diagnostics'));
   if(req.method==='GET'&&u.pathname==='/capabilities')return send(res,200,await application.execute('capabilities'));
   if(req.method==='GET'&&u.pathname==='/v1/harness/snapshot')return send(res,200,{recovery:recoveryOnly?recovery:null,storage:{used_bytes:rt.j.bytes(),reserved:rt.j.reservations(),max_bytes:rt.j.maxBytes,pending_events:rt.j.pending(),max_pending:rt.j.maxPending},mounts:rt.j.all('mount'),conversations:rt.j.all('conversation'),red_conversations:rt.j.all('red-conversation'),chat_turns:rt.j.all('chat-turn').map(t=>({...t,canonical_sync:rt.j.syncStatus(null,t.id)})),tasks:rt.snapshotTasks()});
   if(req.method==='GET'&&u.pathname==='/v1/harness/events'){
    const after=Number(u.searchParams.get('after')??req.headers['last-event-id']??0);const result=rt.dispatch('events',{after});
    if(req.headers.accept?.includes('text/event-stream')){res.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-store'});for(const e of result.events)res.write(`id: ${e.sequence}\nevent: harness\ndata: ${JSON.stringify(e)}\n\n`);res.end(': bounded replay complete\n\n');return;}
    return send(res,200,result);
   }
   const match=u.pathname.match(/^\/v1\/harness\/tasks\/([A-Za-z0-9:._-]+)(?:\/(steer|stop))?$/);
   if(match&&req.method==='GET'&&!match[2])return send(res,200,rt.dispatch('inspect',{task_id:match[1]}));
   const operation=match?.[2]??routes[u.pathname];if(!operation||req.method!=='POST')fail('route_not_found',undefined,404);
   let input;try{input=JSON.parse(data.toString('utf8'));}catch{fail('invalid_json');}
   if(recoveryOnly&&!['task-timeline','encounter-trace','encounter-window','sync','sync-status','owner-memory','avatar-memory','memory-namespaces','shared-memory'].includes(operation))fail('recovery_mutation_fenced',undefined,409);
   if(match)input={...input,task_id:match[1]};
   const client=operation==='npc-dialogue'?new AbortController():null;
   if(client){
    if(res.destroyed)return;
    res.once('close',()=>{if(!res.writableEnded)client.abort();});
   }
   const result=await application.execute(operation,input,client?{signal:client.signal}:undefined);
   return send(res,operation==='turn'?202:200,result);
  }catch(e){if(!res.destroyed&&!res.writableEnded)send(res,e.status??500,{error:e.code??'internal_error',message:e.code?e.message:'Request failed; inspect local diagnostics.'});}
 };
 const server=createServer((req,res)=>{const pending=handle(req,res);requests.add(pending);pending.finally(()=>requests.delete(pending)).catch(()=>{res.destroy();});});
 server.on('connection',socket=>{sockets.add(socket);socket.once('close',()=>sockets.delete(socket));});
 server.requestTimeout=5000;server.headersTimeout=5000;
 try {await new Promise((yes,no)=>{server.once('error',no);server.listen(port,host,yes);});}catch(e){rt.close();unlinkSync(lock);throw e;}
 authority=`${host}:${server.address().port}`;
 writeFileSync(join(root,'endpoint.json'),JSON.stringify({url:`http://${authority}`,pid:process.pid}),{mode:0o600});
 // A single timer owns bounded fixture progression; no retry launches or GUI side effects.
 let reportedError=null;timer=recoveryOnly?null:setInterval(()=>{try{rt.tick();if(!application.ownerBusy&&!owner?.active&&!application.capture?.busy&&!optimizer.busy)conversation?.pump()?.catch(e=>{process.stderr.write(`Conversation held: ${e.code??'internal_error'}\n`);});optimizerController.tick();reportedError=null;}catch(e){if(e.code!==reportedError){process.stderr.write(`Harness tick held: ${e.code??'internal_error'}\n`);reportedError=e.code;}if(!['spool_full','storage_measurement_unavailable'].includes(e.code))clearInterval(timer);}},interval);
 // All callers observe the same completion. Fence admission before any await;
 // close only this listener/connections, then await owned work and handlers before
 // closing the journal. Failure retains the lock and never pretends to be closed.
 const close=()=>{
  if(closing)return closing;
  closed=true;quiescing=true;clearInterval(timer);
  closing=(async()=>{
   let grace,deadline;
   const incomplete=()=>Object.assign(Error('Owned supervisor cleanup could not be confirmed; lock retained.'),{code:'supervisor_shutdown_incomplete',status:503});
   const listener=new Promise((resolve,reject)=>server.close(error=>error?reject(incomplete()):resolve()));
   grace=setTimeout(()=>{for(const socket of sockets)socket.destroy();},1000);
   for(const abort of application.game?.active.values()??[])abort.abort(Object.assign(Error('supervisor closing'),{code:'cancelled'}));
   const owned=[()=>modelStatus.close(),()=>optimizerController.close(),()=>optimizer.close(),()=>optimizerHost?.linkedHost!==optimizerHost?optimizerHost?.linkedHost?.close?.():undefined,()=>optimizerHost?.close?.(),()=>conversation?.close(),()=>owner?.close(),()=>captureOwner?.close(),()=>avatarOwner?.close(),()=>application.npcRelationships?.close(),()=>application.npcProposals?.close(),()=>npcRoster?.close(),()=>gameMemoryOwner?.close(),()=>modelContext?.close()];
   const cleanup=(async()=>{
    const results=await Promise.allSettled([listener,...owned.map(fn=>Promise.resolve().then(fn))]);
    await Promise.all([...sockets].map(socket=>new Promise(resolve=>socket.once('close',resolve))));
    await Promise.allSettled([...requests]);
    if(results.some(r=>r.status==='rejected'))throw incomplete();
   })();
   try{
    await Promise.race([cleanup,new Promise((_,reject)=>{deadline=setTimeout(()=>reject(incomplete()),10000);})]);
    try{rt.close();unlinkSync(lock);}catch{throw incomplete();}
   }finally{clearTimeout(grace);clearTimeout(deadline);for(const socket of sockets)socket.destroy();}
  })();
  return closing;
 };
 return {url:`http://${authority}`,root,rt,server,close};
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const app=await startServer({root:resolve(process.env.HAPA_HARNESS_STATE??'.runtime'),port:Number(process.env.HAPA_HARNESS_PORT??0),ownerConfig:process.env.HAPA_HARNESS_OWNER_CONFIG??process.argv[2]??null,captureConfig:process.env.HAPA_HARNESS_CAPTURE_CONFIG??null,avatarConfig:process.env.HAPA_HARNESS_AVATAR_CONFIG??null,contextConfig:process.env.HAPA_HARNESS_CONTEXT_CONFIG??null,nativeConfig:process.env.HAPA_HARNESS_NATIVE_CONFIG??null,npcRelationshipConfig:process.env.HAPA_HARNESS_NPC_RELATIONSHIPS_CONFIG??null,npcProposalConfig:process.env.HAPA_HARNESS_NPC_PROPOSALS_CONFIG??null,npcConfig:process.env.HAPA_HARNESS_NPC_CONFIG??null,gameConfig:process.env.HAPA_HARNESS_GAME_CONFIG??null,gameMemoryConfig:process.env.HAPA_HARNESS_GAME_MEMORY_CONFIG??null,optimizerConfig:process.env.HAPA_HARNESS_OPTIMIZER_CONFIG??null});
 app.server.once('quiesced',()=>process.exit(0));
 console.log(JSON.stringify({ok:true,url:app.url,state_root:app.root,mode:'fixture'}));
 for(const signal of ['SIGINT','SIGTERM'])process.once(signal,()=>app.close().then(()=>process.exit(0)));
}
