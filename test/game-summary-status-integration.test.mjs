import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {runInNewContext} from 'node:vm';
import {execFile} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';
import {startServer} from '../src/server.mjs';

test('explicit capacity check with no capture binding is read only and never invents counts',{timeout:10000},async t=>{
 const root=mkdtempSync(join(tmpdir(),'hapa-capacity-'));
 let app;
 t.after(async()=>{try{await app?.close();}finally{rmSync(root,{force:true,recursive:true});}});
 app=await startServer({root,interval:60000});
 const headers={Origin:app.url,'X-Hapa-Intent':'first-party','Sec-Fetch-Site':'same-origin'};
 const session=await fetch(app.url+'/session',{method:'POST',headers,redirect:'error'});
 headers.Cookie=session.headers.get('set-cookie').split(';')[0];
 await session.arrayBuffer();
 const api=async(path,body)=>{
  const r=await fetch(app.url+path,{method:'POST',headers,redirect:'error',body:JSON.stringify(body)});
  assert.equal(r.status,200);
  return r.json();
 };
 const start=app.rt.j.db.prepare('select total_changes() as n').get().n;
 const before=await api('/v1/harness/game-summary-status',{});
 assert.equal(before.configured,false);
 assert.equal(before.summary,null);
 assert.equal(before.match,null);
 assert.equal(before.admission_available,false);
 const {stdout}=await promisify(execFile)(process.execPath,[fileURLToPath(new URL('../src/cli.mjs',import.meta.url)),'game-summary-status'],
   {env:{HAPA_HARNESS_STATE:root},timeout:4000,killSignal:'SIGKILL',maxBuffer:65536,shell:false,windowsHide:true});
 assert.deepEqual(JSON.parse(stdout),before);
 const js=await (await fetch(app.url+'/app.js')).text();
 const html=await (await fetch(app.url+'/')).text();
 const nodes={};
 for(const [,id] of html.matchAll(/id="(game-summary-[^"]+)"/g))nodes['#'+id]={};
 await runInNewContext(js.slice(js.indexOf('async function checkGameSummary('),js.indexOf("$('#game-summary-check').onclick="))+
   'checkGameSummary()',{$:k=>nodes[k],api},{timeout:300});
 const text=nodes['#game-summary-status'].textContent;
 assert.match(text,/Delivery counts unknown/);
 assert(text.includes(String(before.capacity.remaining_events)+' event slots'));
 assert(text.includes(String(before.capacity.remaining_bytes)+' bytes'));
 assert.equal(app.rt.j.db.prepare('select total_changes() as n').get().n,start);
});
