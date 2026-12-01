import {request} from 'node:http';
import test from 'node:test';import assert from 'node:assert/strict';import {mkdtempSync,readFileSync,rmSync} from 'node:fs';import{tmpdir}from'node:os';import{join}from'node:path';import{startServer}from'../src/server.mjs';
test('UI/API auth, exact origin, private cookies, replay and common task contract',async t=>{
 const root=mkdtempSync(join(tmpdir(),'hapa-harness-http-'));const app=await startServer({root,interval:10000});t.after(async()=>{await app.close();rmSync(root,{recursive:true,force:true});});
 const call=(p,opts={})=>fetch(app.url+p,opts);let r=await call('/capabilities');assert.equal(r.status,401);assert.equal((await r.json()).pre_dispatch,true);
 for(const headers of [{},{Origin:'http://evil.invalid','Sec-Fetch-Site':'cross-site','X-Hapa-Intent':'first-party'},{Origin:app.url,'Sec-Fetch-Site':'same-origin'}])assert.equal((await call('/session',{method:'POST',headers})).status,403);
 const origin={Origin:app.url,'Sec-Fetch-Site':'same-origin','X-Hapa-Intent':'first-party'};r=await call('/session',{method:'POST',headers:origin});assert.equal(r.status,200);const cookie=r.headers.get('set-cookie');assert.match(cookie,/HttpOnly/);assert.match(cookie,/SameSite=Strict/);
 const body=await r.text();assert(!body.includes(cookie.split(';')[0].split('=')[1]));const cookieHeader={Cookie:cookie.split(';')[0]};
 assert.equal((await call('/v1/harness/mounts',{method:'POST',headers:cookieHeader,body:'{}'})).status,403);
 const auth={Authorization:`Bearer ${readFileSync(join(root,'operator.token'),'utf8')}`,'Content-Type':'application/json'};
 r=await call('/v1/harness/model-status',{method:'POST',headers:auth,body:'{}'});assert.equal(r.status,200);const status=await r.json();assert.equal(status.configured,false);assert.equal(status.observed_at,null);
 r=await call('/v1/harness/model-status',{method:'POST',headers:auth,body:JSON.stringify({url:'http://example.com'})});assert.equal(r.status,400);
 r=await call('/v1/harness/mounts',{method:'POST',headers:auth,body:JSON.stringify({avatar_id:'fixture-avatar-red'})});const mount=await r.json();assert.equal(r.status,200);
 r=await call('/v1/harness/turns',{method:'POST',headers:{...origin,...cookieHeader},body:JSON.stringify({request_id:'http-once',mount_id:mount.id,text:'Make a fixture'})});assert.equal(r.status,202);const a=await r.json();
 assert.equal((await(await call(`/v1/harness/tasks/${a.task_id}`,{headers:auth})).json()).id,a.task_id);
 const stream=await call('/v1/harness/events?after=0',{headers:{...auth,Accept:'text/event-stream'}});assert.match(await stream.text(),/event: harness/);
 const rejected=await new Promise((resolve,reject)=>{const req=request(app.url+'/capabilities',{headers:{...auth,Host:'evil.invalid'}},res=>{res.resume();res.on('end',()=>resolve(res.statusCode));});req.on('error',reject);req.end();});assert.equal(rejected,403);
 await assert.rejects(startServer({root,host:'0.0.0.0'}),{code:'non_loopback_forbidden'});
 await assert.rejects(startServer({root}),{code:'supervisor_running'});
});

import {connect} from 'node:net';import {once} from 'node:events';import {existsSync} from 'node:fs';
test('shutdown shares completion, fences a partial admitted upload, drains owned sockets and preserves state',{timeout:6000},async t=>{
 const root=mkdtempSync(join(tmpdir(),'hapa-http-close-')),app=await startServer({root,interval:10000});let reopened;const clients=[];t.after(async()=>{for(const s of clients)s.destroy();await app.close();await reopened?.close();rmSync(root,{recursive:true,force:true});});
 const mount=app.rt.dispatch('mount',{avatar_id:'fixture-avatar-red'}),url=new URL(app.url),token=readFileSync(join(root,'operator.token'),'utf8');
 const body=JSON.stringify({request_id:'late-upload',mount_id:mount.id,text:'Must not be admitted after shutdown'});
 const sockets=new Set();app.server.on('connection',s=>{sockets.add(s);s.once('close',()=>sockets.delete(s));});
 const upload=connect(Number(url.port),'127.0.0.1'),idle=connect(Number(url.port),'127.0.0.1');clients.push(upload,idle);upload.on('error',()=>{});idle.on('error',()=>{});await Promise.all(clients.map(s=>once(s,'connect')));
 const closedClients=Promise.all(clients.map(s=>once(s,'close'))),incoming=once(app.server,'request');let response='';upload.on('data',b=>{response+=b.toString();});
 upload.write(`POST /v1/harness/turns HTTP/1.1\r\nHost: ${url.host}\r\nAuthorization: Bearer ${token}\r\nContent-Type: application/json\r\nContent-Length: ${Buffer.byteLength(body)}\r\n\r\n`+body.slice(0,1));await incoming;
 const start=Date.now(),a=app.close(),b=app.close();assert.equal(a,b);assert(existsSync(join(root,'supervisor.lock')));upload.write(body.slice(1));await a;await closedClients;
 assert(Date.now()-start<3000);assert.match(response,/503/);assert.match(response,/supervisor_closing/);assert.equal(sockets.size,0);assert.equal(app.server.listening,false);assert(!existsSync(join(root,'supervisor.lock')));
 reopened=await startServer({root,interval:10000});assert.equal(reopened.rt.j.all('task').length,0);assert.equal(reopened.rt.j.get('mount',mount.id).id,mount.id);
});
test('failed durable cleanup retains ownership and every close caller receives the same failure',async t=>{
 const root=mkdtempSync(join(tmpdir(),'hapa-http-close-hold-')),app=await startServer({root});const original=app.rt.close.bind(app.rt);t.after(()=>{original();rmSync(root,{recursive:true,force:true});});
 app.rt.close=()=>{throw Error('injected journal cleanup failure');};const a=app.close();assert.equal(a,app.close());await assert.rejects(a,{code:'supervisor_shutdown_incomplete'});assert.equal(app.server.listening,false);assert(existsSync(join(root,'supervisor.lock')));assert.equal(app.rt.j.all('task').length,0);await assert.rejects(app.close(),{code:'supervisor_shutdown_incomplete'});
});
test('unconfirmed listener cleanup reaches its deadline without releasing ownership or retrying',{timeout:14000},async t=>{
 const root=mkdtempSync(join(tmpdir(),'hapa-http-close-deadline-')),app=await startServer({root});const closeListener=app.server.close.bind(app.server);let attempts=0;
 t.after(()=>{app.rt.close();rmSync(root,{recursive:true,force:true});});
 // The real listener closes, but its completion notification is deliberately lost.
 app.server.close=()=>{attempts++;return closeListener(()=>{});};
 const start=Date.now(),closing=app.close();await assert.rejects(closing,{code:'supervisor_shutdown_incomplete'});assert(Date.now()-start>=9000&&Date.now()-start<12500);assert.equal(app.server.listening,false);assert(existsSync(join(root,'supervisor.lock')));assert.equal(app.close(),closing);assert.equal(attempts,1);assert.equal(app.rt.j.all('task').length,0);
});
