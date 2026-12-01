import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {spawn} from 'node:child_process';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
if(process.env.HAPA_CLI_BOUNDARY_CHILD)throw Error('Proof child must not reenter orchestrator');
// One explicit CLI child, no shell/inherited flags/restarts, depth1; two local
// fixture listeners. Fake credential only; all owned handles close before return.
test('CLI refuses a redirected mutation without sending its body to another endpoint',{timeout:10000},async t=>{
 const root=mkdtempSync(join(tmpdir(),'hapa-cli-redirect-'));let calls=0,escaped=0;
 const destination=createServer(async(req,res)=>{for await(const _ of req){}escaped++;res.end('{}');});
 await new Promise(r=>destination.listen(0,'127.0.0.1',r));
 const source=createServer(async(req,res)=>{for await(const _ of req){}calls++;res.writeHead(307,{Location:`http://127.0.0.1:${destination.address().port}/private`});res.end();});
 await new Promise(r=>source.listen(0,'127.0.0.1',r));
 t.after(async()=>{for(const server of [source,destination]){server.closeAllConnections();await new Promise(r=>server.close(r));}rmSync(root,{recursive:true,force:true});});
 writeFileSync(join(root,'endpoint.json'),JSON.stringify({url:`http://127.0.0.1:${source.address().port}`}));writeFileSync(join(root,'operator.token'),'synthetic-test-authority',{mode:0o600});
 const child=spawn(process.execPath,[fileURLToPath(new URL('../src/cli.mjs',import.meta.url)),'chat',JSON.stringify({text:'Synthetic private request'})],{shell:false,stdio:['ignore','pipe','pipe'],env:{PATH:'/usr/bin:/bin',HAPA_HARNESS_STATE:root,HAPA_CLI_BOUNDARY_CHILD:'1'}});
 let output='';for(const stream of [child.stdout,child.stderr])stream.on('data',b=>{output+=b;if(output.length>16384)child.kill('SIGKILL');});
 const timer=setTimeout(()=>child.kill('SIGKILL'),5000);
 const code=await new Promise((resolve,reject)=>{child.once('error',reject);child.once('close',resolve);}).finally(()=>clearTimeout(timer));
 assert.equal(code,1);assert.equal(calls,1);assert.equal(escaped,0);assert.match(output,/fetch failed/);assert.throws(()=>process.kill(child.pid,0),{code:'ESRCH'});
});
