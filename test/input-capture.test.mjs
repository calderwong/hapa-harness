import test from 'node:test';import assert from 'node:assert/strict';
import {captureInput,restoreInput} from '../src/input-capture.mjs';
import {canonical,hash} from '../src/contract.mjs';import {randomBytes} from 'node:crypto';
test('large effective input survives UTF8 chunk boundaries; missing, changed and excessive input refuses',()=>{
 const events=[],value={body:'🐉 complete required instruction '.repeat(5000)};
 const manifest=captureInput((type,payload)=>events.push({type,payload}),'input',value);
 const chunks=events.filter(e=>e.type==='input_chunk').map(e=>e.payload);
 assert.equal(manifest.compression,'gzip');assert(manifest.encoded_bytes<manifest.bytes/10);assert.deepEqual(restoreInput(manifest,chunks.toReversed()),value);
 assert.throws(()=>restoreInput(manifest,chunks.slice(1)),{code:'effective_input_incomplete'});
 assert.throws(()=>restoreInput(manifest,[{...chunks[0],index:1},...chunks.slice(1)]),{code:'effective_input_chunk_invalid'});
 assert.throws(()=>captureInput(()=>assert.fail('must refuse before emission'),'input',{body:'a'.repeat(524288)}),{code:'effective_input_bound'});
});

test('legacy uncompressed multi-chunk source remains readable and compressed high-entropy input preserves every byte',()=>{
 const value={body:'🐉 legacy source '.repeat(6000)},raw=Buffer.from(canonical(value)),digest=hash(raw.toString()),count=Math.ceil(raw.length/49152),chunks=Array.from({length:count},(_,i)=>({digest,index:i,count,encoding:'base64',body:raw.subarray(i*49152,(i+1)*49152).toString('base64')}));
 assert(count>1);assert.deepEqual(restoreInput({digest,bytes:raw.length,chunks:count,encoding:'canonical-json-utf8'},chunks.toReversed()),value);
 const noisy={body:randomBytes(180000).toString('base64')},events=[],manifest=captureInput((type,payload)=>events.push({type,payload}),'input',noisy),parts=events.filter(e=>e.type==='input_chunk').map(e=>e.payload);
 assert(manifest.chunks>1);assert.deepEqual(restoreInput(manifest,parts.toReversed()),noisy);
});

test('compressed corruption, expansion beyond declared bounds and credentials refuse before use',()=>{
 const events=[],manifest=captureInput((type,payload)=>events.push({type,payload}),'input',{body:'bounded data '.repeat(10000)}),parts=events.filter(e=>e.type==='input_chunk').map(e=>e.payload);
 assert.throws(()=>restoreInput({...manifest,bytes:32},parts),{code:'effective_input_compression_invalid'});
 assert.throws(()=>restoreInput({...manifest,compression:'unknown'},parts),{code:'effective_input_encoding_invalid'});
 assert.throws(()=>restoreInput({...manifest,encoded_sha256:'0'.repeat(64)},parts),{code:'effective_input_digest_mismatch'});
 const b=Buffer.from(parts[0].body,'base64');b[12]^=255;assert.throws(()=>restoreInput(manifest,[{...parts[0],body:b.toString('base64')}]),{code:'effective_input_digest_mismatch'});
 assert.throws(()=>captureInput(()=>assert.fail('must refuse before encoding'),'input',{body:'password: deliberate-fixture-secret-123456'}),{code:'credential_content_excluded'});
});
