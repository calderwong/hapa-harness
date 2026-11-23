import test from 'node:test';import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';import {tmpdir} from 'node:os';import {join} from 'node:path';
import {Journal} from '../src/journal.mjs';import {OptimizerBudget} from '../src/optimizer-budget.mjs';
function setup(t,{bytes=16*1024*1024,events=64}={}){
 const root=mkdtempSync(join(tmpdir(),'hapa-budget-'));let j=new Journal(root,{maxBytes:64*1024*1024,maxPending:512}),budget=new OptimizerBudget(j);
 const job={id:'job',reservation_id:'job',model_calls:7,usage:[{input:99,output:11}]};
 j.transaction(()=>{j.reserve(job.id,{bytes,events});budget.admit(job);});
 const f={root,job,get j(){return j;},get budget(){return budget;},restart(){j.close();j=new Journal(root,{maxBytes:64*1024*1024,maxPending:512});budget=new OptimizerBudget(j);}};
 t.after(()=>{j.close();rmSync(root,{recursive:true,force:true});});return f;
}
function unit(f,n,{ack=false,settled=true}={}){
 f.j.transaction(()=>{f.j.capacity({reservationId:'job',bytes:524288,events:20});
  f.j.put('review-unit-account',{id:'unit-'+n,job_id:'job',state:settled?'settled':'intent',usage:{input:100,output:10}});
  for(let i=0;i<20;i++)f.j.append({id:'source-'+n+'-'+i,type:'synthetic-budget-proof',payload:{n,i}});
  // Only this synthetic storage test simulates the already-qualified capture
  // adapter's acknowledgment; it is not canonical-owner integration evidence.
  if(ack)f.j.db.prepare("UPDATE outbox SET state='acknowledged',receipt=? WHERE state='pending'").run(JSON.stringify({fixture:true}));
 });
}
test('storage credits follow retained occupancy and acknowledged sources; repeated restart keeps lifetime accounting',t=>{
 const f=setup(t),original=structuredClone(f.job);let previousCharged=0,previousOccupied=0;
 for(let n=0;n<80;n++){
  unit(f,n,{ack:true});let m;f.j.transaction(()=>m=f.budget.reconcile(f.job));
  assert(m.charged_bytes>previousCharged);assert(m.occupied_bytes>=previousOccupied);assert.equal(m.pending_events,0);assert.equal(m.observed_events,(n+1)*20);assert.equal(m.last_remaining_events,64);
  previousCharged=m.charged_bytes;previousOccupied=m.occupied_bytes;
  const receipts=f.j.all('optimizer-budget-checkpoint').length;f.j.transaction(()=>assert.deepEqual(f.budget.reconcile(f.job),m));assert.equal(f.j.all('optimizer-budget-checkpoint').length,receipts);
  if(n===25||n===55){f.restart();f.j.transaction(()=>assert.deepEqual(f.budget.reconcile(f.job),m));}
 }
 const m=f.j.get('optimizer-budget','job');assert(m.charged_bytes>m.initial_bytes);assert(m.occupied_bytes<m.initial_bytes);assert.equal(f.j.db.prepare('SELECT count(*) n FROM events').get().n,1600);assert.equal(m.acknowledged_events,1600);assert.deepEqual(f.job,original);
 assert.throws(()=>f.j.db.prepare('DELETE FROM events').run(),/append-only/);
});
test('pending events cannot be refunded; unknown units and interrupted work retain their allocation',t=>{
 const f=setup(t);unit(f,1);f.j.transaction(()=>f.budget.reconcile(f.job));assert.equal(f.j.get('optimizer-budget','job').last_remaining_events,44);
 unit(f,2,{settled:false});const before=f.j.reservations();assert.throws(()=>f.j.transaction(()=>f.budget.reconcile(f.job)),{code:'optimizer_budget_unsettled'});assert.deepEqual(f.j.reservations(),before);
 for(let i=0;i<2;i++){f.restart();assert.throws(()=>f.j.transaction(()=>f.budget.reconcile(f.job)),{code:'optimizer_budget_unsettled'});assert.deepEqual(f.j.reservations(),before);}
 f.j.transaction(()=>f.j.put('review-unit-account',{id:'unit-2',job_id:'job',state:'settled'}));
 assert.throws(()=>f.j.transaction(()=>f.budget.reconcile({...f.job,interrupted_unit:{id:'unit-2'}})),{code:'optimizer_budget_unsettled'});
 f.j.transaction(()=>f.budget.reconcile(f.job));assert.equal(f.j.get('optimizer-budget','job').last_remaining_events,24);
 unit(f,3);f.j.transaction(()=>f.budget.reconcile(f.job));assert.equal(f.j.get('optimizer-budget','job').last_remaining_events,4);
 assert.throws(()=>unit(f,4),{code:'reservation_exhausted'});assert.equal(f.j.db.prepare('SELECT count(*) n FROM events').get().n,60);
});
test('concurrent root growth and events count conservatively; physical overflow cannot manufacture free capacity',t=>{
 const f=setup(t,{bytes:1024*1024});unit(f,1);
 f.j.transaction(()=>f.j.append({id:'foreground-source',type:'unrelated-concurrent',payload:{}}));
 let m;f.j.transaction(()=>m=f.budget.reconcile(f.job));assert.equal(m.pending_events,21);
 writeFileSync(join(f.root,'retained-foreground.bin'),Buffer.alloc(2*1024*1024));
 f.j.transaction(()=>f.j.put('review-unit-account',{id:'unit-2',job_id:'job',state:'settled'}));const before=f.j.reservations();
 assert.throws(()=>f.j.transaction(()=>f.budget.reconcile(f.job)),{code:'optimizer_budget_exhausted'});assert.deepEqual(f.j.reservations(),before);
});
