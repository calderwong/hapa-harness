import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const proposal_id='npc:'+'1'.repeat(64),preview_digest='2'.repeat(64),review_id='relation:'+preview_digest;
const enabled={npc_relationships:{configured:true}};
const direction={speaker_id:'sun',target_avatar_id:'rain',relationship_id:'sun-to-rain'};
const before={trust:6,tension:1,loyalty:4,classification:'perspective'},after={...before,trust:7};
const baseline={...direction,revision:{sequence:13},current:before,version_digest:'3'.repeat(64),applied:false};
const draft={...direction,proposal_id,review_id,preview_digest,before,after,change:'apply',state:'pending'};

// Use the real binding with synthetic controls and receipts. No host process.
function panel(){
 const js=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
 const html=readFileSync(new URL('../public/index.html',import.meta.url),'utf8');
 assert.match(html,/<section id="npc-relationships"[^>]* hidden>/);
 const nodes={},calls=[];
 for(const [,id] of html.matchAll(/id="(npc-relationship[^"]+)"/g))nodes['#'+id]={value:'',hidden:true};
 const get=name=>nodes['#npc-relationship-'+name];
 let response,serial=0;
 const configure=runInNewContext(js.slice(js.indexOf('function bindNpcRelationships('),
   js.indexOf('const showNpcRelationships='))+'bindNpcRelationships()',
   {$:id=>nodes[id],crypto:{randomUUID:()=>'request-'+(++serial)},api:(path,body)=>{
    calls.push([path,structuredClone(body)]);return response;
   }});
 const edit=(name,value)=>{get(name).value=value;get(name).oninput();};
 const click=(name,reply)=>{response=reply;return get(name).onclick();};
 const inspect=async(result=baseline)=>{configure(enabled);edit('proposal',proposal_id);await click('inspect',result);};
 return {root:nodes['#npc-relationships'],get,calls,configure,edit,click,inspect};
}

test('accepted memory requires a separate exact directional preview and explicit decision',async()=>{
 const {root,get,calls,configure,edit,click,inspect}=panel();
 configure({npc_proposals:{configured:true},npc_relationships:{configured:1}});
 assert(root.hidden);assert.equal(calls.length,0);
 await inspect();
 assert.deepEqual(calls[0],['/v1/harness/npc-relationship-inspect',{proposal_id}]);
 assert(get('preview').disabled);
 for(const value of ['','-11','1.5','11']){edit('trust',value);assert(get('preview').disabled);}
 edit('trust','7');
 await click('preview',draft);
 assert.deepEqual(calls[1],['/v1/harness/npc-relationship-preview',{request_id:'request-1',proposal_id,
  version_digest:baseline.version_digest,change:'apply',metrics:{trust:7,tension:1,loyalty:4}}]);
 assert.match(get('details').textContent,/sun → rain[\s\S]*Before[\s\S]*Trust 6[\s\S]*After[\s\S]*Trust 7/);
 edit('trust','8');
 await click('approve');assert.equal(calls.length,2);
 edit('trust','7');await click('preview',draft);
 await click('approve',{...draft,state:'committed'});
 assert.deepEqual(calls[3],['/v1/harness/npc-relationship-decide',{
  request_id:'request-3',review_id,preview_digest,action:'approve'}]);
 assert(get('approve').disabled&&get('reject').disabled);
});

test('correction and dispute use the reviewed source, reject and recovery do not reapprove',async()=>{
 const {get,click,inspect,calls,edit}=panel();
 await inspect({...baseline,applied:true});
 assert.equal(get('change').value,'correct');
 edit('trust','7');
 const correction={...draft,change:'correct'};
 await click('preview',correction);
 await click('reject',{...correction,state:'rejected'});
 assert.equal(calls.at(-1)[1].action,'reject');
 await inspect({...baseline,applied:true});
 get('change').value='dispute';get('change').onchange();
 assert(get('trust').disabled);
 const dispute={...draft,change:'dispute',after:{...before,classification:'disputed'}};
 await click('preview',dispute);
 assert.equal(calls.at(-1)[1].change,'dispute');
 assert(!Object.hasOwn(calls.at(-1)[1],'metrics'));
 await click('approve',Promise.reject(Error('reply lost')));
 assert(get('approve').disabled&&get('reconcile').disabled);
 await click('status',{...dispute,state:'outcome_unknown'});
 assert.deepEqual(calls.at(-1),['/v1/harness/npc-relationship-status',{review_id}]);
 await click('reconcile',{...dispute,state:'committed'});
 assert.equal(calls.at(-1)[1].action,'reconcile');
 await click('status',{...dispute,state:'stale'});
 assert.match(get('notice').textContent,/revision changed/);
 assert(get('approve').disabled&&get('reconcile').disabled);
 await click('status',dispute);
 assert(get('approve').disabled&&get('reject').disabled);
});

test('wrong direction and a reply after capability loss cannot authorize or restore private data',async()=>{
 const {get,click,inspect,configure,edit,root}=panel();
 await inspect();edit('trust','7');
 await click('preview',{...draft,target_avatar_id:'other'});
 assert(get('approve').disabled);
 await inspect();edit('trust','7');
 const delayed=Promise.withResolvers();
 const pending=click('preview',delayed.promise);
 configure(null);assert(root.hidden);
 configure(enabled);delayed.resolve(draft);await pending;
 for(const key of ['proposal','review','trust','tension','loyalty'])assert.equal(get(key).value,'');
 assert.equal(get('details').textContent,'');
 assert(get('approve').disabled);
});
