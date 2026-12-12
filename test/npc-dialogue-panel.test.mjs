import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const enabled={npc_dialogue:{configured:true}};
const completed={outcome:'completed',completed_turns:3,
 lines:[{speaker_id:'sun',listener_ids:['guest','rain'],text:'<b>Fictional reply</b>'}]};

// Exercise the real panel handlers with no browser, timers, network or owner.
function panel(){
 const html=readFileSync(new URL('../public/index.html',import.meta.url),'utf8');
 const js=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
 assert.match(html,/<section id="npc-dialogue"[^>]* hidden>/);
 const nodes={},calls=[];
 for(const [,id] of html.matchAll(/id="(npc-dialogue[^"]*)"/g)){
  nodes['#'+id]={value:'',hidden:true,focus(){this.focused=true;}};
 }
 const get=name=>nodes['#npc-dialogue-'+name];
 const edit=(name,value)=>{get(name).value=value;get(name).oninput();};
 const setup=()=>{edit('epoch','4');edit('grants','sun1, rain1, sun1');};
 let response,nonce=0;
 const configure=runInNewContext(js.slice(js.indexOf('function bindNpcDialogue('),js.indexOf('const showNpcDialogue='))+
  'bindNpcDialogue()',{$:id=>nodes[id],TextEncoder,crypto:{randomUUID:()=>'id-'+(++nonce)},
   api:(path,body)=>{calls.push([path,structuredClone(body)]);return response;}});
 return {get,calls,edit,setup,configure,root:nodes['#npc-dialogue'],
  click:(action,reply)=>{response=reply;return get(action).onclick();}};
}

test('dialogue requires explicit grants and submits only an ordered bounded request',async()=>{
 const {root,configure,edit,get,click,calls,setup}=panel();
 configure({npc_dialogue:{configured:'true'}});
 assert(root.hidden);
 configure(enabled);
 setup();
 assert.equal(calls.length,0);
 for(const bad of ['', 'bad id','a,','a,b,c,d,e','a'.repeat(161)]){
  edit('grants',bad);
  assert(get('start').disabled);
  await click('start');
 }
 setup();
 edit('epoch','-2');
 assert(get('start').disabled);
 edit('epoch','4');
 edit('text','🌳'.repeat(501));
 assert(get('start').disabled);
 edit('text','');
 await click('start',completed);
 assert.deepEqual(calls,[['/v1/harness/npc-dialogue',{
  request_id:'id-1',session_epoch:4,grant_ids:['sun1','rain1','sun1'],deadline_ms:30000
 }]]);
 assert.equal(get('lines').textContent,'sun → guest, rain\n<b>Fictional reply</b>');
 edit('epoch','5');
 assert.equal(get('lines').textContent,'');
});

test('interrupt allows a manual new message and late lines cannot replace it',async()=>{
 const {configure,setup,click,calls,edit,get}=panel();
 configure(enabled);setup();
 const late=Promise.withResolvers();
 const first=click('start',late.promise);
 edit('text','A different thought');
 assert(get('start').disabled);
 await click('interrupt',{outcome:'interrupted'});
 assert.deepEqual(calls[1],['/v1/harness/npc-dialogue-stop',{request_id:'id-1',reason:'interrupted'}]);
 assert.equal(calls.length,2);
 assert(get('text').focused);
 edit('text','Please continue.');
 await click('start',{...completed,lines:[{speaker_id:'rain',listener_ids:['guest'],text:'New reply'}]});
 assert.equal(calls[2][1].request_id,'id-2');
 assert.equal(calls[2][1].text,'Please continue.');
 late.resolve(completed);await first;
 assert.equal(get('lines').textContent,'rain → guest\nNew reply');
 assert.equal(get('text').value,'');
});

test('stop, held results, malformed replies and capability loss suppress private lines',async()=>{
 const {configure,setup,click,get,calls,root,edit}=panel();
 configure(enabled);setup();
 const late=Promise.withResolvers(),ack=Promise.withResolvers();
 const first=click('start',late.promise);
 const stop=click('stop',ack.promise);
 late.resolve(completed);await first;
 assert.equal(get('lines').textContent,'');
 assert(get('start').disabled);
 ack.resolve({outcome:'stopped'});await stop;
 assert.deepEqual(calls[1][1],{request_id:'id-1',reason:'stopped'});
 assert.match(get('status').textContent,/stopped/);
 for(const result of [{...completed,outcome:'held'},{...completed,outcome:'deadline'},
  {...completed,lines:[...completed.lines,{speaker_id:'rain',listener_ids:[],text:'refused'}]}]){
  await click('start',result);
  assert.equal(get('lines').textContent,'');
 }
 const delayed=Promise.withResolvers();
 edit('text','Ephemeral');const pending=click('start',delayed.promise);
 configure(null);
 assert(root.hidden);
 configure(enabled);
 delayed.resolve(completed);await pending;
 for(const key of ['text','epoch','grants'])assert.equal(get(key).value,'');
 assert.equal(get('lines').textContent,'');
});
