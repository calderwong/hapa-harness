import {canonical,hash,fail} from './contract.mjs';
import {gzipSync,gunzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import {assertSecretFree} from './secret-boundary.mjs';
const byteHash=bytes=>createHash('sha256').update(bytes).digest('hex');
// Bounded chunks retain one exact effective input without exceeding the owner
// event transport. A manifest is emitted only after all chunks are accepted.
export function captureInput(emit,type,value,{maxBytes=524288}={}){
 if(!Number.isSafeInteger(maxBytes)||maxBytes<1||maxBytes>524288)fail('effective_input_bound');
 assertSecretFree(value);const encoded=Buffer.from(canonical(value));if(encoded.length>maxBytes)fail('effective_input_bound');
 const zipped=gzipSync(encoded,{level:6}),compressed=zipped.length+128<encoded.length,transport=compressed?zipped:encoded;
 const digest=hash(encoded.toString('utf8')),size=49152,count=Math.ceil(transport.length/size);
 for(let index=0;index<count;index++)emit(type+'_chunk',{digest,index,count,encoding:compressed?'gzip+base64':'base64',body:transport.subarray(index*size,(index+1)*size).toString('base64')});
 const manifest={digest,bytes:encoded.length,chunks:count,encoding:'canonical-json-utf8',classification:'effective_execution_input',remote_export:false,
  ...(compressed?{compression:'gzip',encoded_bytes:transport.length,encoded_sha256:byteHash(transport)}:{})};
 emit(type,manifest);return manifest;
}
export function restoreInput(manifest,chunks){
 if(!manifest||!Array.isArray(chunks)||!Number.isSafeInteger(manifest.bytes)||manifest.bytes<1||manifest.bytes>524288||!Number.isSafeInteger(manifest.chunks)||manifest.chunks<1||manifest.chunks>11||chunks.length!==manifest.chunks)fail('effective_input_incomplete');
 const compressed=manifest.compression==='gzip';if(manifest.compression!==undefined&&!compressed)fail('effective_input_encoding_invalid');
 if(compressed&&(!Number.isSafeInteger(manifest.encoded_bytes)||manifest.encoded_bytes<1||manifest.encoded_bytes>524288||typeof manifest.encoded_sha256!=='string'||!/^[a-f0-9]{64}$/.test(manifest.encoded_sha256)))fail('effective_input_encoding_invalid');
 const ordered=[...chunks].sort((a,b)=>a.index-b.index);
 const transport=Buffer.concat(ordered.map((c,i)=>{if(c.index!==i||c.count!==manifest.chunks||c.digest!==manifest.digest||c.encoding!==(compressed?'gzip+base64':'base64')||typeof c.body!=='string'||c.body.length>65536)fail('effective_input_chunk_invalid');const b=Buffer.from(c.body,'base64');if(b.toString('base64')!==c.body)fail('effective_input_chunk_invalid');return b;}));
 if(compressed&&(transport.length!==manifest.encoded_bytes||byteHash(transport)!==manifest.encoded_sha256))fail('effective_input_digest_mismatch');
 let bytes=transport;if(compressed){try{bytes=gunzipSync(transport,{maxOutputLength:manifest.bytes});}catch{fail('effective_input_compression_invalid');}}
 if(bytes.length!==manifest.bytes||hash(bytes.toString('utf8'))!==manifest.digest)fail('effective_input_digest_mismatch');
 return JSON.parse(bytes.toString('utf8'));
}
