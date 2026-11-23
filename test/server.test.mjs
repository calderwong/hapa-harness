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
 r=await call('/v1/harness/mounts',{method:'POST',headers:auth,body:JSON.stringify({avatar_id:'fixture-avatar-red'})});const mount=await r.json();assert.equal(r.status,200);
 r=await call('/v1/harness/turns',{method:'POST',headers:{...origin,...cookieHeader},body:JSON.stringify({request_id:'http-once',mount_id:mount.id,text:'Make a fixture'})});assert.equal(r.status,202);const a=await r.json();
 assert.equal((await(await call(`/v1/harness/tasks/${a.task_id}`,{headers:auth})).json()).id,a.task_id);
 const stream=await call('/v1/harness/events?after=0',{headers:{...auth,Accept:'text/event-stream'}});assert.match(await stream.text(),/event: harness/);
 const rejected=await new Promise((resolve,reject)=>{const req=request(app.url+'/capabilities',{headers:{...auth,Host:'evil.invalid'}},res=>{res.resume();res.on('end',()=>resolve(res.statusCode));});req.on('error',reject);req.end();});assert.equal(rejected,403);
 await assert.rejects(startServer({root,host:'0.0.0.0'}),{code:'non_loopback_forbidden'});
 await assert.rejects(startServer({root}),{code:'supervisor_running'});
});
