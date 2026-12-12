import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {runInNewContext} from 'node:vm';

const enabled={npc_history:{configured:true}};
const scores={trust:6,tension:1,loyalty:4};
const privateRow={from:'A',to:'B',access:'owner-review',
 current:{status:'perspective',revision:14,metrics:scores,visibility:'owner-only'},
 history:[{change:'correct',revision:14,before:{...scores,trust:3},after:scores,
  evidence:{source_revision:4,proposal_revision:9,text:'PRIVATE_EVIDENCE'},visibility:'owner-only'}],
 outstanding:[{type:'memory',kind:'observation',state:'pending',source_revision:10,
  visibility:'owner-only',player_id:'PRIVATE_ACTOR',text:'PRIVATE_BODY'}],truncated:true};
const limited={from:'B',to:'A',access:'perspective-only',
 current:{status:'perspective',revision:5,metrics:{...scores,trust:-2},visibility:'granted-perspective'},
 history:null,outstanding:null,truncated:null};
const report={schema:'hapa.npc-history/v1',limit:12,directions:[privateRow,limited]};

function fixture(){
 const js=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
 const html=readFileSync(new URL('../public/index.html',import.meta.url),'utf8');
 assert.match(html,/<section id="npc-history"[^>]* hidden>/);
 const nodes={},calls=[];
 for(const [,id] of html.matchAll(/id="(npc-history[^"]*)"/g))nodes['#'+id]={value:'',hidden:true};
 const get=key=>nodes['#npc-history-'+key];
 let reply;
 const configure=runInNewContext(js.slice(js.indexOf('function bindNpcHistory('),
  js.indexOf('const showNpcHistory='))+'bindNpcHistory()',
  {$:key=>nodes[key],api:(path,input)=>{calls.push([path,structuredClone(input)]);return reply;}});
 const setup=()=>{configure(enabled);get('epoch').value='5';get('grants').value='north, south';get('grants').oninput();};
 const read=response=>{reply=response;return get('read').onclick();};
 return {configure,get,setup,read,calls,root:nodes['#npc-history']};
}

test('an explicit two-grant review shows authorized directions and revision evidence only',async()=>{
 const {configure,setup,get,read,calls,root}=fixture();
 configure({npc_history:{configured:1}});assert(root.hidden);
 setup();
 get('grants').value='north, north';get('grants').oninput();
 assert(get('read').disabled);await read(report);
 setup();assert.equal(calls.length,0);
 await read(report);
 assert.deepEqual(calls,[['/v1/harness/npc-history',{session_epoch:5,grant_ids:['north','south']}]]);
 const a=get('a').textContent,b=get('b').textContent;
 assert.match(a,/A → B.*owner-review[\s\S]*revision #14[\s\S]*correct[\s\S]*trust 3[\s\S]*trust 6/);
 assert.match(a,/Source #4 · proposal #9[\s\S]*memory · observation · pending · source #10[\s\S]*omitted/);
 assert.match(b,/B → A[\s\S]*granted-perspective[\s\S]*trust -2[\s\S]*owner-only/);
 assert.doesNotMatch(b,/· 0|pending|proposal #9/);
 assert.doesNotMatch(a+b+get('status').textContent,/PRIVATE|north|south/);
});

test('withheld and unavailable results never retain previous values or imply empty history',async()=>{
 const {get,read,setup}=fixture();setup();await read(report);
 const withheld={...limited,current:{status:'withheld',revision:null,metrics:null,visibility:'withheld'}};
 await read({...report,directions:[privateRow,withheld]});
 assert.match(get('b').textContent,/Scores withheld/);
 assert.doesNotMatch(get('b').textContent,/trust|revision|· 0/);
 for(const result of [{...report,directions:[privateRow,privateRow]},
  {...report,directions:[{...privateRow,history:null},limited]},Promise.reject(Error('PRIVATE_REFUSAL'))]){
  await read(result);
  assert(get('a').hidden&&get('b').hidden);
  assert.equal(get('a').textContent+get('b').textContent,'');
  assert.match(get('status').textContent,/unavailable/);
  assert.doesNotMatch(get('status').textContent,/PRIVATE/);
 }
});

test('a fresh request, changed audience, withdrawal and remount invalidate in-flight views',async()=>{
 const {get,configure,read,setup}=fixture();
 for(const invalidate of [()=>get('grants').oninput(),()=>configure.clear(),()=>{configure(null);configure(enabled);}]){
  setup();await read(report);
  const delayed=Promise.withResolvers(),pending=read(delayed.promise);
  assert.equal(get('a').textContent,'');
  invalidate();delayed.resolve(report);await pending;
  assert(get('a').hidden&&get('b').hidden);
  assert.equal(get('a').textContent+get('b').textContent,'');
 }
 assert.equal(get('grants').value+get('epoch').value,'');
});
