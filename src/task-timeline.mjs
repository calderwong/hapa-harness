import {exact,fail,identifier} from './contract.mjs';

const types=new Set(['admitted','effect_intent','guidance_received','guidance_applied','stop_fence_installed',
 'stop_observed','outcome_unknown','worker_progress','worker_effect','worker_finished','worker_cancelled',
 'worker_unknown','worker_finished_observed','verification_started','verification_completed','presentation_committed']);
const time=v=>Number.isSafeInteger(v)&&v>=0&&v<=8640000000000000?v:null;
const eventId=v=>typeof v==='string'&&/^[A-Za-z0-9][A-Za-z0-9:._-]{0,159}$/.test(v)?v:null;
function project(row){
 if(!row)return null;
 // Old worker rows only recorded ingestion time in both host timestamps.
 // Never invent a source clock from that observation.
 return {sequence:row.sequence,type:types.has(row.type)?row.type:'other',
  run_id:eventId(row.run_id),turn_id:eventId(row.turn_id),observed_at:time(row.recorded_at),
  source_at:time(row.from_worker?row.source_observed_at:row.occurred_at)};
}

// Filter before pagination. Journal sequences, never wall-clock comparisons,
// order simultaneous or late observations. Only bounded metadata leaves SQLite.
export function taskTimeline(j,input){
 exact(input,['task_id','run_id','turn_id','after','limit']);
 const {task_id,run_id,turn_id,after=0,limit=25}=input;
 identifier(task_id);
 if(!Number.isSafeInteger(after)||after<0)fail('invalid_cursor');
 if(!Number.isSafeInteger(limit)||limit<1||limit>100)fail('invalid_timeline_limit');
 if(!j.db.prepare("SELECT 1 FROM objects WHERE kind='task' AND id=?").get(task_id))fail('task_not_found',undefined,404);
 const args=[task_id];
 let where="json_extract(body,'$.provenance.task_id')=?";
 for(const [kind,id] of [['run',run_id],['turn',turn_id]]){
  if(id===undefined)continue;
  identifier(id);
  if(!j.db.prepare("SELECT 1 FROM objects WHERE kind=? AND id=? AND json_extract(body,'$.task_id')=?").get(kind,id,task_id))
   fail('timeline_scope_mismatch',undefined,404);
  where+=" AND json_extract(body,'$.provenance."+kind+"_id')=?";
  args.push(id);
 }
 const select=`SELECT seq AS sequence,json_extract(body,'$.type') AS type,
  json_extract(body,'$.provenance.run_id') AS run_id,json_extract(body,'$.provenance.turn_id') AS turn_id,
  json_extract(body,'$.recorded_at') AS recorded_at,json_extract(body,'$.occurred_at') AS occurred_at,
  json_type(body,'$.payload.native_event_id') IS NOT NULL AS from_worker,
  json_extract(body,'$.payload.source_observed_at') AS source_observed_at FROM events WHERE ${where}`;
 const rows=j.db.prepare(select+' AND seq>? ORDER BY seq LIMIT ?').all(...args,after,limit+1);
 const has_more=rows.length>limit,events=rows.slice(0,limit).map(project);
 const last_event=project(j.db.prepare(select+' ORDER BY seq DESC LIMIT 1').get(...args));
 // A worker finishing its call is not a verification, a stop request is
 // not a confirmed stop, and later status reads do not move the end time.
 const end=project(j.db.prepare(select+` AND (
   type='verification_completed' OR (type='stop_observed' AND json_extract(body,'$.payload.quiescent')=1)
   OR (? AND type='worker_cancelled' AND json_extract(body,'$.payload.quiescent')=1)
   OR (? AND type='presentation_committed' AND json_extract(body,'$.payload.kind')='status')
  ) ORDER BY seq DESC LIMIT 1`).get(...args,Number(!!run_id),Number(!!turn_id)));
 return {schema:'hapa.task-timeline/v1',task_id,run_id:run_id??null,turn_id:turn_id??null,
  after,limit,events,has_more,next_after:has_more?events.at(-1).sequence:null,last_event,ended_at:end?.source_at??null};
}
