import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,readdirSync,readFileSync,writeFileSync,realpathSync,symlinkSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {startServer} from '../src/server.mjs';
import {inspectStateLock,inspectStateOwnership} from '../src/state-guard.mjs';

function setup(t){
 const root=realpathSync(mkdtempSync(join(tmpdir(),'hapa-lease-')));
 t.after(()=>rmSync(root,{force:true,recursive:true}));
 return root;
}
test('missing supervisor PID does not allow stale-lock removal or journal startup',async t=>{
 const root=setup(t);
 const lock=join(root,'supervisor.lock'),held=JSON.stringify({pid:888888,role:'private-canary'});
 writeFileSync(lock,held,{mode:0o600});
 writeFileSync(join(root,'journal.db-wal'),'private-canary');
 t.mock.method(process,'kill',(pid,signal)=>{
  assert.equal(pid,888888);assert.equal(signal,0);
  throw Object.assign(Error(),{code:'ESRCH'});
 });
 const check=inspectStateOwnership({root});
 assert.equal(check.supervisor,'process-absent');assert.equal(check.pending_effects,null);
 assert.equal(check.wal,'present');assert.equal(check.automatic_restart,false);
 assert(!JSON.stringify(check).includes('private-canary'));
 await assert.rejects(startServer({root}),{code:'supervisor_reconciliation_required'});
 assert.equal(readFileSync(lock,'utf8'),held);
 assert.deepEqual(readdirSync(root).sort(),['journal.db-wal','supervisor.lock']);
});
test('invalid, linked and inaccessible PID probes never imply a stopped writer',async t=>{
 const root=setup(t),lock=join(root,'supervisor.lock');
 writeFileSync(lock,'{"pid":0}');
 const other=setup(t);symlinkSync(lock,join(other,'state-operation.lock'));
 const before=inspectStateOwnership({root});
 assert.equal(inspectStateOwnership({root:other}).operation,'invalid');assert.equal(before.supervisor,'invalid');
 await assert.rejects(startServer({root}),{code:'lock_invalid'});
 writeFileSync(lock,JSON.stringify({pid:process.pid}));
 await assert.rejects(startServer({root}),{code:'supervisor_running'});
 t.mock.method(process,'kill',()=>{throw Object.assign(Error(),{code:'EPERM'});});
 assert.equal(inspectStateOwnership({root}).supervisor,'unverified');
 await assert.rejects(startServer({root}),{code:'supervisor_reconciliation_required'});
});

test('a stale vision lease cannot admit startup by its role alone',async t=>{
 const root=setup(t),path=join(root,'state-operation.lock');
 const {stateLease}=await import('../src/state-guard.mjs');
 const release=stateLease(root,'vision-analyze');
 assert.equal(inspectStateLock(path,true),'process-present');
 const before=readFileSync(path);
 t.mock.method(process,'kill',()=>{throw Object.assign(Error(),{code:'ESRCH'});});
 await assert.rejects(startServer({root}),{code:'state_operation_locked'});
 assert.deepEqual(readFileSync(path),before);
 assert.deepEqual(readdirSync(root),['state-operation.lock']);
 release();
});

test('healthy Vision ownership survives a private supervisor lifecycle',async t=>{
 const root=setup(t),path=join(root,'state-operation.lock');
 const {stateLease}=await import('../src/state-guard.mjs');
 const release=stateLease(root,'vision-analyze');
 const before=readFileSync(path);
 const app=await startServer({root,interval:60000});
 try{
  const health=await fetch(app.url+'/health',{signal:AbortSignal.timeout(1500),redirect:'error'});
  assert.equal((await health.json()).ok,true);
  await assert.rejects(startServer({root}),{code:'supervisor_running'});
 }finally{await app.close();}
 assert.equal(app.server.listening,false);
 assert.equal(inspectStateOwnership({root}).supervisor,'absent');
 assert.deepEqual(readFileSync(path),before);
 release();
 assert.equal(inspectStateOwnership({root}).operation,'absent');
});
