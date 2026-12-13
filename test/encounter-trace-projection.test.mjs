import assert from 'node:assert/strict';
import test from 'node:test';
import {projectEncounterTrace as trace} from '../src/encounter-trace-projection.mjs';

const event = (seq, type, more = {}) => ({seq, type, observed:seq * 100, ...more});

test('deterministic metadata-only trace with marker and observed transport spans', () => {
  const rows = [
    event(1, 'conversation_admitted', {body:'synthetic-private-body'}),
    event(2, 'conversation_dispatch_intent', {tokens:34}),
    event(3, 'pi_transport_dispatch', {request:0}),
    event(4, 'encounter_marker', {authority:'synthetic-private-authority'}),
    event(5, 'pi_transport_complete', {request:0, reply:'synthetic-private-reply'}),
    event(6, 'conversation_answered'),
  ];
  const result = trace({head:6, rows, completeWindow:true});
  assert.deepEqual(result, trace({head:6, rows:[...rows].reverse(), completeWindow:true}));
  assert.equal(result.truncated, false);
  assert.equal(result.elapsed_ms, 500);
  assert.equal(result.input_tokens, 34);
  assert.equal(result.model_requests, 1);
  assert.deepEqual(result.spans, [{request:0,dispatch_sequence:3,end_sequence:5,
    elapsed_ms:200,outcome:'pi_transport_complete'}]);
  assert.equal(result.events[3].type, 'encounter_marker');
  assert.doesNotMatch(JSON.stringify(result), /synthetic-private/);
});

test('partial windows and lost admission never invent totals or time', () => {
  const start = event(1, 'conversation_admitted');
  assert.equal(trace({head:1, rows:[start]}).model_requests, null);
  const tail = trace({head:700, rows:[event(700, 'conversation_answered')], completeWindow:true});
  assert.equal(tail.truncated, true);
  assert.equal(tail.admitted_at, null);
  assert.equal(tail.elapsed_ms, null);
  const rows = [start, ...Array.from({length:128}, (_, i) => event(i+2, 'encounter_marker'))];
  assert.equal(trace({head:129, rows, completeWindow:true}).events.length, 128);
  assert.equal(trace({head:129, rows, completeWindow:true}).model_requests, null);
});

test('repeated request IDs and backwards clocks do not double-credit completions', () => {
  const rows = [
    event(1,'native_resume_admitted'),
    event(2,'pi_transport_dispatch',{request:1}),
    event(3,'pi_transport_dispatch',{request:1}),
    event(4,'pi_transport_denied',{request:1,observed:10}),
    event(5,'unknown-fixture-event'),
  ];
  const result = trace({head:5, rows, completeWindow:true});
  assert.equal(result.spans[0].end_sequence, null);
  assert.equal(result.spans[1].end_sequence, 4);
  assert.equal(result.spans[1].elapsed_ms, null);
  assert.equal(result.events.length, 4);
});

test('overlong, old and duplicate records are rejected', () => {
  const row = event(1,'encounter_marker');
  assert.throws(() => trace({head:513, rows:[row]}), TypeError);
  assert.throws(() => trace({head:1, rows:[row,row]}), TypeError);
  assert.throws(() => trace({head:1, rows:Array(513).fill(row)}), TypeError);
});
