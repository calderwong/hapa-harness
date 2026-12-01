import {createServer,request as httpRequest} from 'node:http';
import {randomBytes,timingSafeEqual} from 'node:crypto';
import {hash,fail} from './contract.mjs';

// One per-run loopback listener, zero children/retries/redirects. The SDK still
// serializes/parses its native provider protocol. Only a single-use host-approved
// body can cross this boundary, to one exact configured IP/port/path. This is a
// model/provider capability boundary, not an OS sandbox for hostile host code.
export async function nativeTransport({baseUrl,authorize,emit,timeoutMs=60000,heartbeatMs=15000}){
 const target=new URL(baseUrl);
 if(target.protocol!=='http:'||target.hostname!=='127.0.0.1'||target.pathname!=='/v1'||target.username||target.password||target.search||target.hash)fail('native_loopback_profile_required');
 if(!Number.isSafeInteger(timeoutMs)||timeoutMs<100||timeoutMs>900000)fail('native_timeout_invalid');
 if(!Number.isSafeInteger(heartbeatMs)||heartbeatMs<10||heartbeatMs>15000)fail('native_heartbeat_invalid');
 // The SDK's first hop uses its installed HTTP client. Never let ambient proxy
// policy silently reroute that hop; the outgoing hop below uses node:http,
// which receives an exact address and does not consult proxy environment values.
 if(['HTTP_PROXY','HTTPS_PROXY','ALL_PROXY','http_proxy','https_proxy','all_proxy','NODE_USE_ENV_PROXY'].some(k=>process.env[k])||process.execArgv.some(v=>v.startsWith('--use-env-proxy')))fail('native_ambient_proxy_forbidden');
 const token=randomBytes(32).toString('hex'),pending=new Set(),outbound=new Set(),sockets=new Set();
 const endpoint=`http://127.0.0.1:${target.port||80}/v1/chat/completions`;
 let closed=false,requests=0,active=0,authority;const deadline=Date.now()+timeoutMs;
 function denied(res,code,status=403){if(!res.headersSent){res.writeHead(status,{'Content-Type':'application/json'});res.end(JSON.stringify({error:{message:code,type:'host_transport_denial'}}));}else res.destroy();}
 const server=createServer(async(req,res)=>{
  let upstream=null,response=null,timer=null,heartbeat=null,counted=false,heartbeatBytes=0;
  const cleanup=()=>{clearTimeout(timer);clearInterval(heartbeat);upstream?.destroy();response?.destroy();if(counted){active--;counted=false;}};
  res.once('close',cleanup);res.once('finish',cleanup);
  try{
   const presented=req.headers['x-hapa-native-transport'];
   if(closed||req.headers.host!==authority||req.method!=='POST'||req.url!=='/v1/chat/completions'||typeof presented!=='string'||presented.length!==token.length||!timingSafeEqual(Buffer.from(presented),Buffer.from(token))){denied(res,'native_transport_request_denied');return;}
   if(active||requests>=4){denied(res,'native_transport_request_bound');return;}
   active++;counted=true;const parts=[];let size=0;
   for await(const chunk of req){size+=chunk.length;if(size>1048576){denied(res,'native_transport_input_bound',413);return;}parts.push(chunk);}
   const body=Buffer.concat(parts);let parsed;try{parsed=JSON.parse(body);}catch{denied(res,'native_transport_json');return;}
   const payloadDigest=hash(parsed);if(!pending.delete(payloadDigest)){denied(res,'native_transport_payload_unapproved');return;}
   if(closed||Date.now()>=deadline){denied(res,'native_authority_revoked');return;}
   const authorized=await authorize();
   if(closed||Date.now()>=deadline||!authorized){denied(res,'native_authority_revoked');return;}
   requests++;emit('transport_dispatch',{destination:endpoint,payload_digest:payloadDigest,request:requests,redirects:'forbidden',proxy_environment:'refused'});
   // The SDK's fetch has a shorter header/body idle timeout than an authorized
   // cold prefill. SSE comments preserve that connection without model tokens,
   // another request or a longer execution lease. Upstream refusal still aborts.
   res.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-store'});res.flushHeaders();
   heartbeat=setInterval(()=>{try{if(heartbeatBytes+13>1024||!res.write(': keepalive\n\n')){res.destroy();return;}heartbeatBytes+=13;}catch{res.destroy();}},heartbeatMs);
   upstream=httpRequest({protocol:'http:',hostname:'127.0.0.1',port:target.port||80,path:'/v1/chat/completions',method:'POST',agent:false,headers:{'Content-Type':'application/json','Content-Length':body.length,Accept:'text/event-stream'}},incoming=>{
    response=incoming;
    try{
     if(incoming.statusCode>=300&&incoming.statusCode<400){emit('transport_denied',{reason:'native_provider_redirect_forbidden',request:requests,status:incoming.statusCode});denied(res,'native_provider_redirect_forbidden',502);incoming.destroy();return;}
     if(incoming.statusCode!==200){emit('transport_denied',{reason:'native_provider_http_error',request:requests,status:incoming.statusCode});denied(res,'native_provider_http_error',502);incoming.destroy();return;}
     const type=incoming.headers['content-type']??'';if(!type.toLowerCase().startsWith('text/event-stream')){denied(res,'native_provider_content_type',502);incoming.destroy();return;}
     let bytes=0;
     incoming.on('data',chunk=>{try{bytes+=chunk.length;if(bytes>1048576){emit('transport_denied',{reason:'native_provider_response_bound',request:requests});incoming.destroy();res.destroy();return;}if(!res.write(chunk))incoming.pause();}catch{incoming.destroy();res.destroy();}});
     res.on('drain',()=>incoming.resume());incoming.once('end',()=>{try{emit('transport_complete',{request:requests,bytes,heartbeat_bytes:heartbeatBytes,status:200});res.end();}catch{res.destroy();}});
     incoming.once('error',()=>res.destroy());
    }catch{incoming.destroy();denied(res,'native_transport_capture_failed',502);}
   });
   outbound.add(upstream);upstream.once('close',()=>outbound.delete(upstream));upstream.once('error',()=>denied(res,'native_provider_transport_error',502));
   timer=setTimeout(()=>{upstream.destroy();denied(res,'native_provider_timeout',504);},Math.max(1,deadline-Date.now()));
   upstream.end(body);
  }catch{denied(res,'native_transport_failed',502);}
 });
 server.maxConnections=4;server.requestTimeout=5000;server.headersTimeout=5000;
 server.on('connection',socket=>{sockets.add(socket);socket.once('close',()=>sockets.delete(socket));});
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});authority=`127.0.0.1:${server.address().port}`;
 return {
  baseUrl:`http://${authority}/v1`,headers:{'x-hapa-native-transport':token},
  permit(payload){if(closed||pending.size>=1)fail('native_transport_permit_bound');pending.add(hash(payload));},
  async close(){
   if(closed)return;closed=true;pending.clear();
   const exits=[...outbound].map(request=>new Promise(r=>{request.once('close',r);request.destroy();}));
   for(const socket of sockets)exits.push(new Promise(r=>{socket.once('close',r);socket.destroy();}));
   exits.push(new Promise(r=>server.close(r)));
   let timer;try{await Promise.race([Promise.all(exits),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('native_transport_cleanup_timeout')),2000);})]);}finally{clearTimeout(timer);}
   if(sockets.size||outbound.size)fail('native_transport_cleanup_incomplete');
  },
 };
}
