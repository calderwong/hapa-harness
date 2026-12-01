import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,readFileSync,writeFileSync,rmSync,statSync,existsSync,symlinkSync,readdirSync,renameSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {buildPackage,validatePackage,installPackage,rollbackInstallation,inspectInstallation,recoverInstallation,runInstallation} from '../src/release-package.mjs';

// Serial parent -> one explicit Node child -> no descendants. Two deliberate
// kills total,10s each, no automatic retry, fixed empty execution args/environment.
// Disposable source/install/state<=32MiB peak; all test roots removed at teardown.
if(process.env.HAPA_RELEASE_PROOF_CHILD)throw Error('release proof cannot orchestrate');
const source=fileURLToPath(new URL('../',import.meta.url)),hash=b=>createHash('sha256').update(b).digest('hex');
function setup(t){const base=mkdtempSync(join(tmpdir(),'hapa-release-test-'));const closers=[];t.after(async()=>{for(const close of closers)await close();rmSync(base,{recursive:true,force:true});});const stateRoot=join(base,'state'),root=join(base,'install');mkdirSync(stateRoot,{mode:0o700});const built=buildPackage(source),bundle=join(base,'package.json');writeFileSync(bundle,built.body);return {base,root,stateRoot,built,closers,input:{root,stateRoot,bundle,sha256:built.sha256,requestId:'install-one'}};}
function edition(s,label){const pkg=JSON.parse(s.built.body);pkg.version+='-'+label;const html=pkg.files.find(f=>f.path==='public/index.html'),changed=Buffer.from(Buffer.from(html.body,'base64').toString().replace('<title>','<title>'+label+' · '));html.body=changed.toString('base64');html.bytes=changed.length;html.sha256=hash(changed);const body=Buffer.from(JSON.stringify(pkg)),bundle=join(s.base,label+'.json');writeFileSync(bundle,body);return {...s.input,bundle,sha256:hash(body),requestId:'install-'+label};}

test('release package pins exact source and rejects changed digests, paths and symlinks',t=>{
 const s=setup(t),pkg=JSON.parse(s.built.body);assert(!pkg.files.some(f=>/runtime|operator\.token|evidence\//.test(f.path)&&f.path!== 'src/runtime.mjs'));
 assert.throws(()=>validatePackage(s.built.body,'0'.repeat(64)),{code:'release_digest_mismatch'});
 pkg.files[0].path='../escape';let body=Buffer.from(JSON.stringify(pkg));assert.throws(()=>validatePackage(body,hash(body)),{code:'release_member'});
 const plan=installPackage({...s.input,dryRun:true});assert(plan.dry_run);assert(!existsSync(s.root));
 installPackage(s.input);const release=inspectInstallation(s.root),server=join(s.root,'releases',release.current,'src/server.mjs');rmSync(server);symlinkSync(join(source,'src/server.mjs'),server);assert.throws(()=>inspectInstallation(s.root));
 rmSync(server);writeFileSync(server,readFileSync(join(source,'src/server.mjs')));const moved=join(s.base,'retained-releases');renameSync(join(s.root,'releases'),moved);symlinkSync(moved,join(s.root,'releases'));assert.throws(()=>inspectInstallation(s.root),{code:'release_directory'});
});

test('installation, upgrade and idempotent rollback preserve the same accepted task and private binding',async t=>{
 const s=setup(t);writeFileSync(join(s.stateRoot,'private-binding-sentinel'),'retain exact owner binding');
 const first=installPackage(s.input);assert.equal(first.release,s.built.sha256);assert(installPackage(s.input).replayed);
 let app=await runInstallation({root:s.root});s.closers.push(async()=>{await app?.close();});let clock=Date.now();app.rt.clock=()=>clock;
 const firstUI=await (await fetch(app.url)).text();assert.match(firstUI,/<title>Red/);
 const m=app.rt.dispatch('mount',{avatar_id:'fixture-avatar-red'}),admitted=app.rt.dispatch('turn',{request_id:'keep-task',mount_id:m.id,text:'Create a blue result'});
 for(let i=0;i<10;i++){clock+=10000;app.rt.tick();}const task=app.rt.inspect(admitted.task_id);assert.equal(task.state,'succeeded');
 const next=edition(s,'two');assert.throws(()=>installPackage(next),{code:'release_locked'});await app.close();app=null;
 installPackage(next);app=await runInstallation({root:s.root});assert.match(await (await fetch(app.url)).text(),/<title>two/);assert.deepEqual(app.rt.inspect(admitted.task_id),task);await app.close();app=null;
 const control={root:s.root,requestId:'rollback-one'};assert.equal(rollbackInstallation(control).release,first.release);assert(rollbackInstallation(control).replayed);assert.equal(inspectInstallation(s.root).current,first.release);
 app=await runInstallation({root:s.root});assert.equal(await (await fetch(app.url)).text(),firstUI);assert.deepEqual(app.rt.inspect(admitted.task_id),task);await app.close();app=null;
 assert.equal(readFileSync(join(s.stateRoot,'private-binding-sentinel'),'utf8'),'retain exact owner binding');
 assert.throws(()=>installPackage(edition(s,'three')),{code:'release_retention_hold'});assert.equal(readdirSync(join(s.root,'releases')).length,2);
 assert.throws(()=>installPackage({...next,requestId:'install-one'}),{code:'release_operation_conflict'});
});

test('two real process kills preserve completed package files and recover the same installation',t=>{
 const s=setup(t),child=fileURLToPath(new URL('./release-crash-child.mjs',import.meta.url));let retainedTime;
 for(const stage of ['file','verified']){
  const p=spawnSync(process.execPath,[child,JSON.stringify({input:s.input,stage})],{shell:false,env:{PATH:'/usr/bin:/bin',HAPA_RELEASE_PROOF_CHILD:'1'},timeout:10000,killSignal:'SIGKILL',maxBuffer:65536,encoding:'utf8'});
  assert.equal(p.signal,'SIGKILL',p.stderr);assert.throws(()=>process.kill(p.pid,0),{code:'ESRCH'});
  const path=join(s.root,'releases',s.built.sha256,JSON.parse(s.built.body).files[0].path);const time=statSync(path).mtimeMs;
  if(retainedTime!==undefined)assert.equal(time,retainedTime);retainedTime=time;
  assert.equal(recoverInstallation(s.root).prior_pid,p.pid);assert(!existsSync(join(s.stateRoot,'supervisor.lock')));
 }
 const result=installPackage(s.input);assert.equal(result.sequence,1);assert.equal(inspectInstallation(s.root).current,s.built.sha256);
 assert.equal(statSync(join(s.root,'releases',s.built.sha256,JSON.parse(s.built.body).files[0].path)).mtimeMs,retainedTime);
 assert(!existsSync(join(s.root,'install.lock')));assert(!existsSync(join(s.stateRoot,'supervisor.lock')));
});
