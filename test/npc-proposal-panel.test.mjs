import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const enabled={npc_proposals:{configured:true}};
const preview={
 proposal_id:'npc:'+'a'.repeat(64),preview_digest:'b'.repeat(64),state:'pending',
 kind:'observation',classification:'observation',text:'<em>Fictional source</em>',
 purpose:'encounter-memory',retention:'until-revoked',
 scope:{speaker_id:'sun',player_id:'guest',listener_ids:['guest','rain'],role:'coach',project_id:'example',match_id:'one'},
 source:{record_id:'note',sequence:4,digest:'c'.repeat(64),source:{owner:'example',id:'event-1',revision:'5'}}
};

// Run only the UI binding against disposable elements and a scripted API.
function panel(){
 const js=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
 const html=readFileSync(new URL('../public/index.html',import.meta.url),'utf8');
 assert.match(html,/<section id="npc-proposals"[^>]* hidden>/);
 const nodes={},calls=[];
 for(const [,id] of html.matchAll(/id="(npc-proposal[^"]+)"/g))nodes['#'+id]={value:'',hidden:true};
 const get=name=>nodes['#npc-proposal-'+name];
 let response;
 const configure=runInNewContext(js.slice(js.indexOf('function bindNpcProposals('),js.indexOf('const showNpcProposals='))+
  'bindNpcProposals()',{$:id=>nodes[id],crypto:{randomUUID:()=>String(calls.length+1)},
   api:(path,body)=>{calls.push([path,structuredClone(body)]);return response();}});
 return {get,configure,calls,root:nodes['#npc-proposals'],click:(action,reply)=>{
  response=typeof reply==='function'?reply:()=>reply;
  return get(action).onclick();
 }};
}

test('operator preview is explicit, exact and required again after edits or a status check',async()=>{
 const {configure,calls,root,get,click}=panel();
 configure({npc_proposals:{configured:1}});
 assert(root.hidden);
 configure(enabled);
 assert(!root.hidden);
 assert.equal(calls.length,0);
 get('record').value='note';
 get('record').oninput();
 await click('preview',preview);
 assert.deepEqual(calls[0],['/v1/harness/npc-proposal-preview',{request_id:'1',record_id:'note',kind:'observation'}]);
 assert.equal(get('body').textContent,preview.text);
 assert.match(get('details').textContent,/guest, rain[\s\S]*event-1[\s\S]*encounter-memory[\s\S]*until-revoked/);
 assert(!get('approve').disabled);
 get('kind').value='preference';
 get('kind').onchange();
 assert(get('approve').disabled&&get('reject').disabled);
 assert.equal(get('body').textContent,'');
 get('text').value='Green';
 get('text').oninput();
 await click('preview',{...preview,kind:'preference',classification:'preference',text:'Green'});
 assert.equal(calls[1][1].text,'Green');
 get('text').value='Yellow';
 get('text').oninput();
 assert(get('approve').disabled);
 await click('status',preview);
 assert.equal(get('body').textContent,'');
 assert.equal(get('text').value,'');
 await click('approve');
 assert.equal(calls.length,3);
});

test('an uncertain decision never replays and a late preview cannot survive capability loss',async()=>{
 const {configure,calls,root,get,click}=panel();
 configure(enabled);
 get('record').value='note';
 await click('preview',preview);
 await click('approve',()=>{throw Error('dropped');});
 assert.deepEqual(calls[1],['/v1/harness/npc-proposal-decide',{request_id:'2',proposal_id:preview.proposal_id,
  preview_digest:preview.preview_digest,action:'approve'}]);
 assert.equal(get('body').textContent,'');
 assert(get('approve').disabled&&get('reconcile').disabled);
 await click('status',{...preview,state:'outcome_unknown'});
 await click('reconcile',{...preview,state:'committed'});
 await click('revoke',{...preview,state:'revoked'});
 assert.deepEqual(calls.slice(1).map(([,input])=>input.action),['approve',undefined,'reconcile','revoke']);
 assert(get('revoke').disabled);
 await click('preview',preview);
 await click('reject',{...preview,state:'rejected'});
 assert.equal(calls.at(-1)[1].action,'reject');
 let finish;
 const pending=click('preview',()=>new Promise(resolve=>{finish=resolve;}));
 configure(null);
 assert(root.hidden);
 configure(enabled);
 finish(preview);
 await pending;
 assert.equal(get('body').textContent,'');
 assert.equal(get('id').value,'');
 assert(get('approve').disabled);
});
