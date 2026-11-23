import {fail,hash} from './contract.mjs';

// This is storage occupancy accounting, never model-cost or attempt accounting.
// A sole optimizer job conservatively includes ALL root growth and source events
// since admission, including concurrent foreground producers. Immutable history
// stays in place. Existing jobs without this admission meter keep old semantics.
const COMMIT_RESERVE=65536;
export class OptimizerBudget {
 constructor(journal){this.j=journal;}
 admit(job){
  const lease=this.j.db.prepare('SELECT * FROM reservations WHERE id=?').get(job.reservation_id);
  if(!lease||lease.state!=='active'||this.j.get('optimizer-budget',job.id))fail('optimizer_budget_admission');
  this.j.capacity({reservationId:lease.id,bytes:COMMIT_RESERVE,events:0});
  const bytes=this.j.bytes(),sequence=this.j.db.prepare('SELECT coalesce(max(seq),0) n FROM events').get().n;
  this.j.put('optimizer-budget',{id:job.id,reservation_id:lease.id,version:1,baseline_bytes:bytes,high_water_bytes:bytes,
   start_sequence:sequence,initial_bytes:lease.initial_bytes,initial_events:lease.initial_events,checkpoints:0,
   charged_bytes:COMMIT_RESERVE,charged_events:0,last_remaining_bytes:lease.bytes-COMMIT_RESERVE,last_remaining_events:lease.events,
   occupied_bytes:COMMIT_RESERVE,pending_events:0,observed_events:0,acknowledged_events:0,last_key:null});
 }
 reconcile(job){
  const j=this.j,m=j.get('optimizer-budget',job.id);if(!m)return null;
  const lease=j.db.prepare('SELECT * FROM reservations WHERE id=?').get(m.reservation_id);
  if(!lease||lease.state!=='active')return m;
  if(job.inflight||job.interrupted_unit||j.db.prepare("SELECT 1 FROM objects WHERE kind='review-unit-account' AND json_extract(body,'$.job_id')=? AND json_extract(body,'$.state')!='settled' LIMIT 1").get(job.id))fail('optimizer_budget_unsettled');
  const counts=j.db.prepare("SELECT count(*) total,coalesce(sum(CASE WHEN o.state='acknowledged' THEN 1 ELSE 0 END),0) acknowledged,coalesce(max(e.seq),?) through_sequence FROM events e JOIN outbox o ON o.event_id=e.id WHERE e.seq>?").get(m.start_sequence,m.start_sequence);
  const settled=j.db.prepare("SELECT count(*) n FROM objects WHERE kind='review-unit-account' AND json_extract(body,'$.job_id')=? AND json_extract(body,'$.state')='settled'").get(job.id).n;
  // Repeat after a lost checkpoint acknowledgment is read-only. A new source
  // acknowledgment or settled unit creates a distinct retained checkpoint.
  const key=hash({job:job.id,...counts,settled});if(m.last_key===key)return m;
  const high=Math.max(m.high_water_bytes,j.bytes()),occupied=Math.max(m.occupied_bytes,high-m.baseline_bytes+COMMIT_RESERVE),pending=counts.total-counts.acknowledged;
  if(occupied>m.initial_bytes||pending>m.initial_events)fail('optimizer_budget_exhausted');
  if(lease.bytes>m.last_remaining_bytes||lease.events>m.last_remaining_events)fail('optimizer_budget_lease_changed');
  const next={...m,high_water_bytes:high,occupied_bytes:occupied,pending_events:pending,observed_events:counts.total,acknowledged_events:counts.acknowledged,
   charged_bytes:m.charged_bytes+m.last_remaining_bytes-lease.bytes,charged_events:m.charged_events+m.last_remaining_events-lease.events,
   last_remaining_bytes:m.initial_bytes-occupied,last_remaining_events:m.initial_events-pending,checkpoints:m.checkpoints+1,last_key:key};
  // Caller holds the journal transaction. Reserve checkpoint write overhead
  // before changing credits; no refund can bypass the shared physical ceiling.
  j.capacity({bytes:COMMIT_RESERVE,events:0,control:true});
  const all=j.reservations(),bytes=j.bytes();
  if(bytes+all.bytes-lease.bytes+next.last_remaining_bytes>j.maxBytes||j.pending()+all.events-lease.events+next.last_remaining_events>j.maxPending)fail('spool_full');
  j.db.prepare('UPDATE reservations SET bytes=?,events=? WHERE id=?').run(next.last_remaining_bytes,next.last_remaining_events,lease.id);
  j.put('optimizer-budget',next);
  j.put('optimizer-budget-checkpoint',{id:key,job_id:job.id,sequence:next.checkpoints,through_sequence:counts.through_sequence,
   observed_events:counts.total,acknowledged_events:counts.acknowledged,pending_events:pending,occupied_bytes:occupied,
   measured_root_bytes:bytes,high_water_bytes:high,charged_bytes:next.charged_bytes,charged_events:next.charged_events,
   storage_only:true,attempts_and_model_costs:'unchanged'});
  return next;
 }
}
