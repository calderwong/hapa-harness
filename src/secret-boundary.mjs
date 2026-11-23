import {fail} from './contract.mjs';
// Credential-shaped values are refused, not silently replaced with a different
// instruction. This finite detector is an explicit limited capture boundary;
// arbitrary unlabelled private prose is not claimed to be secret-detectable.
const rules=[
 ['private-key',/-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/],
 ['provider-key',/\bsk-(?:proj-|ant-(?:api\d+-)?)?[A-Za-z0-9_-]{20,}\b/],
 ['github-token',/\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/],
 ['aws-access-key',/\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/],
 ['bearer-token',/\bBearer\s+[A-Za-z0-9_.~+\/-]{20,}=*/i],
 ['labelled-credential',/\b(?:password|passwd|api[_ -]?key|access[_ -]?token|client[_ -]?secret)\s*["']?\s*[:=]\s*["']?([A-Za-z0-9_+\/.=-]{12,})/i]
];
const placeholders=new Set(['local-no-secret','example-password','your-api-key-here']);
export function secretKinds(value){
 const kinds=new Set(),seen=new Set();let visited=0;
 const visit=(v,depth)=>{if(++visited>50000||depth>64)fail('secret_scan_bound');if(typeof v==='string'){for(const [kind,re] of rules){for(const match of v.matchAll(new RegExp(re.source,re.flags+'g')))if(!(kind==='labelled-credential'&&placeholders.has(match[1])))kinds.add(kind);}return;}if(!v||typeof v!=='object')return;if(seen.has(v))return;seen.add(v);for(const [k,x] of Object.entries(v)){visit(k,depth+1);visit(x,depth+1);if(typeof x==='string'&&/^(?:password|passwd|api[_-]?key|access[_-]?token|client[_-]?secret)$/i.test(k))visit(k+'='+x,depth+1);}};
 visit(value,0);return [...kinds].sort();
}
export function assertSecretFree(value){const kinds=secretKinds(value);if(kinds.length)fail('credential_content_excluded','Credential-like content was excluded before model or evidence capture. Supply credentials through the configured host binding.',422);}
export async function guardedNativeResponse(stream,notify,cancel=()=>{}){
 // Do not forward partial token fragments to Pi: it persists native messages.
 // Admit one complete bounded response only after checking content/tool arguments.
 let detected=new Set(),overflow=false,cancelled=false;
 for await(const event of stream){for(const k of secretKinds(event))detected.add(k);if(Buffer.byteLength(JSON.stringify(event))>65536)overflow=true;if((detected.size||overflow)&&!cancelled){cancelled=true;cancel();}}
 const result=await stream.result();for(const k of secretKinds(result))detected.add(k);
 let message=result;
 if(detected.size||overflow){
  const reason=overflow?'native_response_bound':'credential_output_excluded';
  const usage={cost:{input:0,output:0,cacheRead:0,cacheWrite:0,total:0}};for(const key of ['input','output','cacheRead','cacheWrite','totalTokens'])if(Number.isFinite(result?.usage?.[key]))usage[key]=result.usage[key];
  message={role:'assistant',content:[{type:'text',text:'Response excluded by the host capture boundary.'}],api:result.api,provider:result.provider,model:result.model,stopReason:'error',errorMessage:reason,usage,timestamp:Date.now()};
  notify({reason,kinds:[...detected],content_retained:false,usage});
 }
 const terminal=message.stopReason==='error'||message.stopReason==='aborted'?{type:'error',reason:message.stopReason,error:message}:{type:'done',reason:message.stopReason,message};
 return {async *[Symbol.asyncIterator](){yield terminal;},result:async()=>message};
}
