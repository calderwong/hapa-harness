import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdtempSync,rmSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {startServer} from '../src/server.mjs';
import {id,hash} from '../src/contract.mjs';
import {encounterWindow} from '../src/encounter-trace.mjs';

// Optional local browser already installed by the operator. No installer,
// persistent profile, external host, model, real identity or connected owner.
const tool=process.env.HAPA_TEST_PLAYWRIGHT_CORE;
test('desktop browser preserves a frozen private window and downloads the exact JSON',{skip:!tool,timeout:20000},async t=>{
 const {chromium}=createRequire(import.meta.url)(tool);
 const root=mkdtempSync(join(tmpdir(),'hapa-encounter-browser-'));
 let app,browser;
 t.after(async()=>{try{await browser?.close();}finally{try{await app?.close();}finally{rmSync(root,{recursive:true,force:true});}}});
 app=await startServer({root,interval:60000});
 const rt=app.rt,mount=rt.dispatch('mount',{avatar_id:'fixture-avatar-red'});
 const profile=JSON.parse(readFileSync(new URL('../profiles/local.json',import.meta.url))).profiles[0];
 const turn={id:id('chat-turn'),run_id:id('pi-run'),mount_id:mount.id,kind:'chat',profile_id:profile.id,
   trace_source:'fixture',trace_profile_digest:hash(profile),input:'DO_NOT_EXPORT',state:'answered',response:'synthetic',created_at:Date.now()};
 rt.j.put('chat-turn',turn);
 for(const type of ['conversation_admitted','conversation_dispatch_intent','conversation_answered'])
  rt.event(type,{input_tokens:32},{turn,mount});
 browser=await chromium.launch({headless:true,chromiumSandbox:true,timeout:6000,
  downloadsPath:root,args:['--disable-background-networking','--disable-component-update','--disable-sync','--no-first-run']});
 const context=await browser.newContext({acceptDownloads:true,serviceWorkers:'block',viewport:{width:1360,height:900}});
 await context.route('**/*',route=>route.request().url().startsWith(app.url+'/')?route.continue():route.abort());
 const page=await context.newPage(),errors=[];
 page.on('pageerror',e=>errors.push(e.name));
 page.setDefaultTimeout(3000);
 await page.goto(app.url,{waitUntil:'load',timeout:4000});
 await page.locator('#encounter-inspect').click();
 await page.getByText(/Fixture · snapshot only/).waitFor();
 await page.locator('#window-panel summary').first().click();
 await page.locator('#window-latest').click();
 await page.locator('#window-rows meter').waitFor();
 const before=encounterWindow(rt,{});
 assert.equal(before.rows[0].marked,false);
 await page.locator('#window-pause').click();
 await page.locator('#encounter-mark').click();
 await page.getByText(/Marker recorded/).waitFor();
 const current=encounterWindow(rt,{});
 assert.equal(current.rows[0].marked,true);
 const file=page.waitForEvent('download',{timeout:3000});
 await page.locator('#window-export').click();
 const artifact=await file;
 assert.deepEqual(JSON.parse(readFileSync(await artifact.path())),before);
 await page.locator('#window-latest').click();
 await page.locator('#window-rows').getByText(/Marked/).first().waitFor();
 await page.locator('#window-marked').check();
 await page.locator('#window-follow').click();
 await page.getByText(/Following · 20 reads left/).waitFor();
 await page.locator('#encounter-mark').click();
 await page.getByText(/Following · 19 reads left/).waitFor();
 await page.locator('#window-pause').click();
 await page.getByText(/Stages and markers/).click();
 assert.equal(await page.locator('#window-rows details strong').count(),2);
 assert.equal(await page.locator('#window-rows article').count(),1);
 assert.deepEqual(errors,[]);
 t.diagnostic('Frozen export matched before the mark and Jump to latest showed the subsequent mark.');
 await context.close();
});
