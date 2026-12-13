// Portable, read-only part of native 59c9ce0. The caller supplies just
// sequence, stage scalars and opaque turn/run references; no journal or route.
import {projectEncounterTrace} from './encounter-trace-projection.mjs';

export function projectEncounterWindow({head, through = head, rows, completeWindow = false}) {
  const cursor = value => Number.isSafeInteger(value) && value >= 0;
  if (!cursor(head) || !cursor(through) || through > head || !Array.isArray(rows) || rows.length > 512)
    throw new TypeError('Expected an exact retained window at or behind the journal head');

  const after = Math.max(0, through - 512);
  const seen = new Set();
  const groups = new Map();
  let partial = after > 0 || completeWindow !== true;
  for (const row of [...rows].sort((a, b) => (b?.seq ?? -1) - (a?.seq ?? -1))) {
    if (!cursor(row?.seq) || row.seq <= after || row.seq > head || seen.has(row.seq))
      throw new TypeError('Invalid or duplicate journal sequence');
    seen.add(row.seq);
    if (row.seq > through) continue;
    const validRef = ref => typeof ref === 'string' && /^[a-f0-9]{64}$/.test(ref);
    if (!validRef(row.turn_ref) || !validRef(row.run_ref)) {
      partial = true;
      continue;
    }
    if (!groups.has(row.turn_ref)) {
      if (groups.size >= 32) {
        partial = true;
        continue;
      }
      groups.set(row.turn_ref, {run: row.run_ref, conflict: false, events: []});
    }
    const group = groups.get(row.turn_ref);
    if (group.run !== row.run_ref) group.conflict = true;
    group.events.push(row);
  }
  const readings = [];
  for (const [turn_ref, group] of groups) {
    if (group.conflict) {
      partial = true;
      continue;
    }
    const trace = projectEncounterTrace({head: through, rows: group.events, completeWindow});
    if (trace.truncated) partial = true;
    readings.push({turn_ref, run_ref: group.run, trace});
  }
  return {schema: 'hapa.encounter-window-projection/v1', through, after, partial, rows: readings};
}
