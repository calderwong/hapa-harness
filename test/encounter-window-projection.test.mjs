import assert from 'node:assert/strict';
import {test} from 'node:test';
import {projectEncounterWindow as project} from '../src/encounter-window-projection.mjs';

const stage = (seq, type, overrides = {}) => ({
  seq, type, observed: seq * 10, turn_ref: 'a'.repeat(64), run_ref: 'b'.repeat(64), ...overrides
});

test('pinned window does not include a later result or marker', () => {
  const first = [stage(1, 'conversation_admitted'), stage(2, 'pi_transport_dispatch', {request: 1})];
  const later = [...first, stage(3, 'pi_transport_complete', {request: 1}), stage(4, 'conversation_answered'),
    stage(5, 'encounter_marker')];
  const pinned = project({head: 2, rows: first, completeWindow: true});
  assert.deepEqual(project({head: 5, through: 2, rows: later, completeWindow: true}), pinned);
  assert.equal(pinned.partial, false);
  assert.equal(project({head: 2, rows: first}).partial, true);
  assert.equal(pinned.rows[0].trace.spans[0].outcome, 'unknown');
  assert.equal(project({head: 5, rows: later}).rows[0].trace.elapsed_ms, 30);
});

test('ambiguous run and payloads are not projected', () => {
  const rows = [stage(1, 'conversation_admitted', {payload: 'private'}),
    stage(2, 'conversation_answered', {run_ref: 'c'.repeat(64)})];
  const conflict = project({head: 2, rows});
  assert.equal(conflict.partial, true);
  assert.deepEqual(conflict.rows, []);
  assert.doesNotMatch(JSON.stringify(project({head: 1, rows: rows.slice(0, 1)})), /payload|private/);
});

test('bounded output is deterministic, newest first, and reports omitted turns', () => {
  const rows = Array.from({length: 33}, (_, i) => stage(i + 1, 'conversation_admitted',
    {turn_ref: i.toString(16).padStart(64, '0')}));
  const value = project({head: 33, rows});
  assert.equal(value.rows.length, 32);
  assert.equal(value.partial, true);
  assert.equal(value.rows[0].turn_ref, rows.at(-1).turn_ref);
  assert.deepEqual(project({head: 33, rows: [...rows].reverse()}), value);
  assert.throws(() => project({head: 33, through: 34, rows}), TypeError);
  assert.throws(() => project({head: 33, rows: [...rows, rows[0]]}), TypeError);
});
