import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdtempSync,rmSync,existsSync,writeFileSync,readFileSync,readdirSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {NativePi,PI_ROOT} from '../src/native-pi.mjs';
import {hash} from '../src/contract.mjs';
import {nativeTransport} from '../src/native-transport.mjs';

// Two local fixture listeners, no children, external traffic or real credentials.
test('native SDK cannot forward a local-only prompt to a redirected destination',{skip:!existsSync(PI_ROOT+'/package.json'),timeout:10000},async t=>{
 const root=mkdtempSync(join(tmpdir(),'hapa-native-transport-'));let escaped=0,sourceCalls=0;
 const destination=createServer(async(req,res)=>{for await(const _ of req){}escaped++;res.writeHead(200,{'Content-Type':'text/event-stream'});res.end('data: [DONE]\n\n');});
 await new Promise(r=>destination.listen(0,'127.0.0.1',r));
 const source=createServer(async(req,res)=>{for await(const _ of req){}sourceCalls++;res.writeHead(307,{Location:`http://127.0.0.1:${destination.address().port}/v1/chat/completions`});res.end();});
 await new Promise(r=>source.listen(0,'127.0.0.1',r));
 const w=new NativePi(root,{authorize:async()=>true,emit:()=>{},timeoutMs:2000});
 t.after(async()=>{await w.close();for(const s of [source,destination]){s.closeAllConnections();await new Promise(r=>s.close(r));}rmSync(root,{recursive:true,force:true});});
 const messages=[{role:'system',content:'Synthetic private context; configured local destination only.'},{role:'user',content:'Return a short answer.'}];
 const result=await w.run({runId:'redirect-check',fileTools:false,context:{fixture:true,messages,messages_digest:hash(messages),input_tokens:100},profile:{id:'fixture',modelId:'fixture',baseUrl:`http://127.0.0.1:${source.address().port}/v1`,contextWindow:8192,maxTokens:128}});
 assert.equal(sourceCalls,1);assert.equal(escaped,0,'private synthetic payload reached an unconfigured destination');assert.equal(result.state,'failed');assert.match(result.backend_quiescence,/unverified/);
});

test('native transport requires private authorization and an exact one-use payload, rechecks grants and closes its listener',async t=>{
 let calls=0,allowed=true;const server=createServer(async(req,res)=>{for await(const _ of req){}calls++;res.writeHead(200,{'Content-Type':'text/event-stream'});res.end('data: [DONE]\n\n');});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const events=[];
 const transport=await nativeTransport({baseUrl:`http://127.0.0.1:${server.address().port}/v1`,authorize:async()=>allowed,emit:(type,payload)=>events.push({type,payload}),timeoutMs:5000});
 t.after(async()=>{await transport.close();server.closeAllConnections();await new Promise(r=>server.close(r));});
 const payload={model:'fixture',messages:[{role:'user',content:'Synthetic bounded data'}],stream:true};
 const send=async(body,headers=transport.headers)=>{const r=await fetch(transport.baseUrl+'/chat/completions',{method:'POST',headers:{'Content-Type':'application/json',...headers},body:JSON.stringify(body)});await r.text();return r.status;};
 transport.permit(payload);assert.equal(await send(payload,{}),403);assert.equal(await send({...payload,model:'changed'}),403);assert.equal(calls,0);
 assert.equal(await send(payload),200);assert.equal(calls,1);assert.equal(await send(payload),403);assert.equal(calls,1);
 transport.permit(payload);allowed=false;assert.equal(await send(payload),403);assert.equal(calls,1);
 assert.equal(events.filter(e=>e.type==='transport_dispatch').length,1);assert.equal(events[0].payload.payload_digest,hash(payload));
 await transport.close();await assert.rejects(fetch(transport.baseUrl+'/chat/completions'));
});

test('native transport refuses ambient proxy routing before a listener or request',async()=>{
 const old=process.env.HTTP_PROXY;process.env.HTTP_PROXY='http://127.0.0.1:1';
 try{await assert.rejects(nativeTransport({baseUrl:'http://127.0.0.1:1234/v1',authorize:async()=>true,emit:()=>{}}),{code:'native_ambient_proxy_forbidden'});}finally{if(old===undefined)delete process.env.HTTP_PROXY;else process.env.HTTP_PROXY=old;}
});

test('actual native SDK denies shell, network, delegation and arbitrary path arguments while retaining the assigned source',{skip:!existsSync(PI_ROOT+'/package.json'),timeout:10000},async t=>{
 const root=mkdtempSync(join(tmpdir(),'hapa-native-capabilities-')),outside=join(root,'outside.txt'),assigned=join(root,'assigned.txt');
 const excluded='PRIVATE_OUTSIDE_SOURCE_SHOULD_NOT_BE_READ',permitted='Pinned source content';writeFileSync(outside,excluded);writeFileSync(assigned,permitted);
 let calls=0;const payloads=[],events=[];
 const server=createServer(async(req,res)=>{
  let raw='';for await(const b of req)raw+=b;payloads.push(JSON.parse(raw));calls++;
  res.writeHead(200,{'Content-Type':'text/event-stream'});
  const emit=(delta,finish_reason=null)=>res.write('data: '+JSON.stringify({id:'capability',object:'chat.completion.chunk',created:1,model:'fixture',choices:[{index:0,delta,finish_reason}]})+'\n\n');
  const tools=calls===1?[['bash',{command:'cat '+outside}],['fetch',{url:'http://127.0.0.1:1/'}],['mcp',{server:'external'}],['spawn',{command:'node'}]]:calls===2?[['read_source',{path:outside}],['read_result',{path:outside}],['write_result',{text:'unapproved',path:outside}]]:calls===3?[['read_source',{}]]:null;
  if(tools){emit({role:'assistant',tool_calls:tools.map(([name,args],index)=>({index,id:`call-${calls}-${index}`,type:'function',function:{name,arguments:JSON.stringify(args)}}))});emit({},'tool_calls');}else{emit({role:'assistant',content:'Read only the assigned source.'});emit({},'stop');}res.end('data: [DONE]\n\n');
 });await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const w=new NativePi(join(root,'native'),{authorize:async()=>true,emit:(_run,type,payload)=>events.push({type,payload}),timeoutMs:5000});
 t.after(async()=>{await w.close();server.closeAllConnections();await new Promise(r=>server.close(r));rmSync(root,{recursive:true,force:true});});
 const messages=[{role:'system',content:'Synthetic native capability test.'},{role:'user',content:'Use the assigned source only.'}];
 const result=await w.run({runId:'boundaries',fileTools:true,source:{id:'assigned',path:assigned,sha256:hash(permitted)},context:{fixture:true,messages,messages_digest:hash(messages),input_tokens:100},profile:{id:'fixture',modelId:'fixture',baseUrl:`http://127.0.0.1:${server.address().port}/v1`,contextWindow:8192,maxTokens:512}});
 assert.equal(calls,4);assert.equal(result.tool_calls,1);assert.equal(events.filter(e=>e.type==='source_read').length,1);assert.equal(events.filter(e=>e.type==='tool_receipt').length,0);
 assert.deepEqual(payloads[0].tools.map(t=>t.function.name).sort(),['read_result','read_source','write_result']);assert.equal(readFileSync(outside,'utf8'),excluded);assert(!existsSync(join(root,'native','boundaries','result.txt')));
 assert(!JSON.stringify(payloads).includes(excluded));assert(!JSON.stringify(events).includes(excluded));assert(JSON.stringify(payloads).includes(permitted));
 const inspect=dir=>{for(const f of readdirSync(dir,{withFileTypes:true})){const p=join(dir,f.name);if(f.isDirectory())inspect(p);else assert(!readFileSync(p).includes(Buffer.from(excluded)));}};inspect(join(root,'native'));
 const errors=events.filter(e=>e.type==='tool_execution_end'&&e.payload.isError);assert.equal(errors.length,7);
});

test('authorized long prefill receives prompt SSE headers and bounded comments without redispatch',async t=>{
 let received,release;const entered=new Promise(r=>received=r),gate=new Promise(r=>release=r);let calls=0;
 const server=createServer(async(req,res)=>{for await(const _ of req){}calls++;received();await gate;res.writeHead(200,{'Content-Type':'text/event-stream'});res.end('data: [DONE]\n\n');});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const events=[];
 const transport=await nativeTransport({baseUrl:`http://127.0.0.1:${server.address().port}/v1`,authorize:async()=>true,emit:(type,payload)=>events.push({type,payload}),timeoutMs:2000,heartbeatMs:10});
 t.after(async()=>{release();await transport.close();server.closeAllConnections();await new Promise(r=>server.close(r));});
 const payload={model:'fixture',messages:[],stream:true};transport.permit(payload);
 const response=await fetch(transport.baseUrl+'/chat/completions',{method:'POST',headers:transport.headers,body:JSON.stringify(payload),signal:AbortSignal.timeout(1000)});
 await entered;assert.equal(response.status,200);const reader=response.body.getReader(),first=await reader.read();assert.equal(Buffer.from(first.value).toString(),': keepalive\n\n');
 release();let body='';for(;;){const next=await reader.read();if(next.done)break;body+=Buffer.from(next.value).toString();}
 assert(body.includes('data: [DONE]'));assert.equal(calls,1);assert.equal(events.filter(e=>e.type==='transport_dispatch').length,1);assert(events.at(-1).payload.heartbeat_bytes>=13);
 await transport.close();
});
