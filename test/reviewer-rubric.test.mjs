import test from 'node:test';import assert from 'node:assert/strict';
import {reviewerCases,gradeReviewerCase} from '../benchmarks/reviewer-rubric.mjs';
test('reviewer diagnostics admit unchanged companion setting but require a useful evidence direction',()=>{
 const c=reviewerCases.find(c=>c.id==='optional-oversupply'),grade=diff=>gradeReviewerCase(c,{candidates:[{diff,source_refs:['diagnostic-oversupply']}]}).passed;
 assert(grade({selection_limit:8,retrieval_limit:50}));assert(grade({selection_limit:8}));assert(!grade({selection_limit:50,retrieval_limit:50}));assert(!grade({selection_limit:51,retrieval_limit:8}));
 const m=reviewerCases.find(c=>c.id==='missing-optional-source'),increase=diff=>gradeReviewerCase(m,{candidates:[{diff,source_refs:['diagnostic-missing']}]}).passed;
 assert(increase({selection_limit:12,retrieval_limit:12}));assert(!increase({selection_limit:12,retrieval_limit:5}));assert(!increase({retrieval_limit:12}));
});
