import test from 'node:test';import assert from 'node:assert/strict';
import {structuredOutputParameters} from '../src/structured-output.mjs';import {reviewerOutputSchema} from '../src/optimizer-reviewer.mjs';
const packet={target:'context-selection',settings:{selection_limit:50,retrieval_limit:50},evidence:[{id:'source-one'}]};
test('host reviewer schema preserves closed target and evidence bounds without fallback format',()=>{
 const schema=reviewerOutputSchema(packet),binding={mode:'omlx-json-schema/v1',schema},wire=structuredOutputParameters(binding);
 assert.deepEqual(wire,{structured_outputs:{json:schema}});assert(!Object.hasOwn(wire,'response_format'));
 assert.equal(schema.properties.candidates.maxItems,2);assert.deepEqual(schema.properties.candidates.items.properties.source_refs.items.enum,['source-one']);
 assert(!Object.hasOwn(schema.properties.candidates.items.properties.diff.anyOf[0].properties,'procedure_text'));
 assert.throws(()=>structuredOutputParameters(binding,{fileTools:true}));
 for(const update of [{$ref:'https://example.invalid/schema'},{additionalProperties:true},{required:['missing']},{properties:{x:{type:'string',minLength:0,maxLength:999999}}}])assert.throws(()=>structuredOutputParameters({...binding,schema:{...schema,...update}}));
 assert.throws(()=>structuredOutputParameters({...binding,mode:'best-effort'}));
 assert.deepEqual(structuredOutputParameters(undefined),{});
});

test('context grammar excludes precisely the unchanged pair and requires both settings',()=>{
 const diff=reviewerOutputSchema(packet).properties.candidates.items.properties.diff;
 const accepts=value=>diff.anyOf.some(branch=>branch.required.every(k=>Object.hasOwn(value,k))&&Object.keys(value).every(k=>Object.hasOwn(branch.properties,k))&&Object.entries(branch.properties).every(([k,s])=>Number.isInteger(value[k])&&value[k]>=s.minimum&&value[k]<=s.maximum&&(!s.enum||s.enum.includes(value[k]))));
 assert(!accepts({selection_limit:50,retrieval_limit:50}));assert(!accepts({retrieval_limit:50}));assert(!accepts({selection_limit:0,retrieval_limit:10}));assert(accepts({selection_limit:8,retrieval_limit:50}));assert(accepts({selection_limit:50,retrieval_limit:8}));assert(accepts({selection_limit:8,retrieval_limit:8}));
});
