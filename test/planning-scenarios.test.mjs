import test from 'node:test';import assert from 'node:assert/strict';
import {planningScenarios} from '../benchmarks/planning-scenarios.mjs';
// Hand-calculated answers for the final parameter value used by the release
// plan. These are independent constants, not calls to the generator's formulas.
const expected={
 'storage-admission':{admit:false,unreserved_bytes:841,shortfall_bytes:105},
 'content-deduplication':{unique_bytes:193,occurrences:5,unique_payloads:3},
 'outbox-capacity':{occupied_slots:4,free_slots:2,admit_three:false},
 'revision-compare-and-swap':{admit:false,next_revision:26},
 'dependency-frontier':{ready_ids:['b17','d17']},
 'critical-path':{earliest_finish_ms:212},
 'lease-admission':{admit:false,remaining_ms:106,required_ms:118},
 'priority-order':{ordered_ids:['task-17-0','task-17-3','task-17-1','task-17-4']},
 'receipt-reconciliation':{decision:'hold'},
 'artifact-generations':{retained_ids:['old-17'],presentable_ids:[]},
 'append-only-corrections':{current_value:'Wednesday',source_sequence:25,retained_entries:3},
 'mandatory-context':{ready:true,missing_ids:[]},
 'frame-position':{whole_seconds:20,remaining_frames:5},
 'clip-timeline':{start_ms:[0,135,194],total_ms:199},
 'interval-coverage':{covered_ms:41,gap_ms:5},
 'audio-sample-count':{samples_per_channel:18522,interleaved_samples:37044},
 'manifest-coverage':{missing_digests:['c-17'],duplicate_occurrences:1},
 'cursor-pagination':{sequences:[62,65],next_cursor:65},
 'unknown-usage':{known_input_tokens:188,known_output_tokens:61,unknown_calls:1,accepted_tasks:1,full_cost_known:false},
 'explicit-routing':{profile:'local-c-17',model_calls:1},
 'commitment-status':{unfinished_ids:['p-17'],completed_ids:['q-17'],unknown_ids:['r-17']},
 'shared-source-authority':{readable_namespaces:['owned-17'],writable_namespaces:['owned-17'],shared_becomes_personal_experience:false},
 'unknown-telemetry':{known_total:22,observed_count:2,unknown_count:1,complete:false},
 'expiry-boundary':{expired_ids:['a-17','c-17'],active_ids:['b-17']}
};
test('planning workload oracles agree with hand-calculated fixtures across all 24 task families',()=>{
 const rows=planningScenarios(18);assert.equal(rows.length,432);assert.equal(new Set(rows.map(r=>r.request)).size,432);assert.equal(new Set(rows.map(r=>r.family_id)).size,24);
 for(const [family,answer] of Object.entries(expected))assert.deepEqual(rows.find(r=>r.id==='scenario-'+family+'-17').expected_json,answer,family);
 for(const family of ['storage-admission','lease-admission'])assert.deepEqual(new Set(rows.filter(r=>r.family_id==='scenario-'+family).map(r=>r.expected_json.admit)),new Set([true,false]));
 assert.deepEqual(new Set(rows.filter(r=>r.family_id==='scenario-receipt-reconciliation').map(r=>r.expected_json.decision)),new Set(['reuse','conflict','append','hold']));
 assert.deepEqual(rows.find(r=>r.id==='scenario-expiry-boundary-0').expected_json,{expired_ids:['a-0','c-0'],active_ids:['b-0']});
});
