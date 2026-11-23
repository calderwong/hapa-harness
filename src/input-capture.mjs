import {canonical,hash,fail} from './contract.mjs';
// Bounded chunks retain one exact effective input without exceeding the owner
// event transport. A manifest is emitted only after all chunks are accepted.
export function captureInput(emit,type,value,{maxBytes=524288}={}){
 const encoded=Buffer.from(canonical(value));if(encoded.length>maxBytes)fail('effective_input_bound');
 const digest=hash(encoded.toString('utf8')),size=49152,count=Math.ceil(encoded.length/size);
 for(let index=0;index<count;index++)emit(type+'_chunk',{digest,index,count,encoding:'base64',body:encoded.subarray(index*size,(index+1)*size).toString('base64')});
 const manifest={digest,bytes:encoded.length,chunks:count,encoding:'canonical-json-utf8',classification:'effective_execution_input',remote_export:false};
 emit(type,manifest);return manifest;
}
export function restoreInput(manifest,chunks){
 if(!Number.isSafeInteger(manifest.chunks)||manifest.chunks<1||manifest.chunks>11||chunks.length!==manifest.chunks)fail('effective_input_incomplete');
 const ordered=[...chunks].sort((a,b)=>a.index-b.index);
 const bytes=Buffer.concat(ordered.map((c,i)=>{if(c.index!==i||c.count!==manifest.chunks||c.digest!==manifest.digest||c.encoding!=='base64'||typeof c.body!=='string'||c.body.length>65536)fail('effective_input_chunk_invalid');const b=Buffer.from(c.body,'base64');if(b.toString('base64')!==c.body)fail('effective_input_chunk_invalid');return b;}));
 if(bytes.length!==manifest.bytes||hash(bytes.toString('utf8'))!==manifest.digest)fail('effective_input_digest_mismatch');
 return JSON.parse(bytes.toString('utf8'));
}
