import test from 'node:test';import assert from 'node:assert/strict';
import {captureInput,restoreInput} from '../src/input-capture.mjs';
test('large effective input survives UTF8 chunk boundaries; missing, changed and excessive input refuses',()=>{
 const events=[],value={body:'🐉 complete required instruction '.repeat(5000)};
 const manifest=captureInput((type,payload)=>events.push({type,payload}),'input',value);
 const chunks=events.filter(e=>e.type==='input_chunk').map(e=>e.payload);
 assert(manifest.chunks>1);assert.deepEqual(restoreInput(manifest,chunks.toReversed()),value);
 assert.throws(()=>restoreInput(manifest,chunks.slice(1)),{code:'effective_input_incomplete'});
 assert.throws(()=>restoreInput(manifest,[{...chunks[0],index:1},...chunks.slice(1)]),{code:'effective_input_chunk_invalid'});
 assert.throws(()=>captureInput(()=>assert.fail('must refuse before emission'),'input',{body:'a'.repeat(524288)}),{code:'effective_input_bound'});
});
