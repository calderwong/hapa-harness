import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const row={turn_id:'one',source:'journal',host_ref:'host-1',avatar_ref:'avatar-1',profile_id:'raon-nano',
 model_id:'KRAFTON/Raon-1-nano-mlx',elapsed_ms:30,marked:true,cache_read_tokens:null,input_tokens:9,
 events:[{sequence:15,type:'encounter_marker',observed_at:100}],spans:[]};
const snapshot={schema:'hapa.encounter-window/v1',clock:'host journal UTC milliseconds',after:3,through:19,partial:true,
 rows:[row,{...row,turn_id:'two',host_ref:'host-2',avatar_ref:null,elapsed_ms:80,profile_id:'other',marked:false}]};
function fixture(){
 const js=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
 const html=readFileSync(new URL('../public/index.html',import.meta.url),'utf8');
 const nodes={},calls=[];
 let reply=()=>snapshot,file,clicks=0;
 function make(tag){return {tag,children:[],value:'',replaceChildren(...c){this.children=c;},
  append(...c){this.children.push(...c);},setAttribute(){},click(){clicks++;}};}
 for(const [,key] of html.matchAll(/id="(window-[^"]+)"/g))nodes['#'+key]=make(key);
 const get=key=>nodes['#window-'+key];
 const observe=runInNewContext(js.slice(js.indexOf('function bindEncounterWindow('),js.indexOf('const encounterWindow='))+'bindEncounterWindow()',{
  $:id=>nodes[id],document:{createElement:make},Blob,URL:{createObjectURL:b=>{file=b;return 'blob:fixture';},revokeObjectURL(){}},
  api:(path,body)=>{calls.push([path,structuredClone(body)]);return reply();}
 });
 get('panel').open=true;
 return {get,calls,observe,respond:fn=>{reply=fn;},download:async()=>{get('export').onclick();assert.equal(clicks,1);return JSON.parse(await file.text());}};
}

test('manual comparison preserves the elapsed scale and exports every row regardless of filters',async()=>{
 const {get,calls,download}=fixture();
 assert.equal(calls.length,0);
 await get('latest').onclick();
 assert.match(get('status').textContent,/through #19.*partial.*2 of 2/);
 for(const [field,value] of [['host','host-1'],['avatar','avatar-1'],['profile','raon-nano']]){
  get(field).value=value;get(field).onchange();assert.equal(get('rows').children.length,1);
  get(field).value='';get(field).onchange();
 }
 get('marked').checked=true;get('marked').onchange();
 const [article]=get('rows').children;
 assert.equal(article.children[2].max,80);
 assert.equal(article.children[2].value,30);
 assert.match(article.children[3].textContent,/Prepared 9 · cache read unknown/);
 assert.deepEqual(await download(),snapshot);
 assert.deepEqual(calls,[['/v1/harness/encounter-window',{}]]);
});

test('pause and hiding fence an in-flight jump, then a deliberate jump advances the sequence',async()=>{
 const {get,respond}=fixture();
 await get('latest').onclick();
 let resolve;
 respond(()=>new Promise(done=>{resolve=done;}));
 const read=get('latest').onclick();
 get('pause').onclick();resolve({...snapshot,through:30});await read;
 assert.match(get('status').textContent,/Paused through #19/);
 respond(()=>({...snapshot,through:35}));
 await get('latest').onclick();
 assert.match(get('status').textContent,/Snapshot through #35/);
 get('panel').open=false;get('panel').ontoggle();
 assert.match(get('status').textContent,/Paused through #35/);
});

test('unknown nested prompt data cannot enter the download',async()=>{
 const {get,respond}=fixture();
 respond(()=>({...snapshot,rows:[{...row,events:[{payload:'private'}]}]}));
 await get('latest').onclick();
 assert.equal(get('export').disabled,true);
 assert.equal(get('rows').children.length,0);
});

test('follow uses changed cursors only, caps work and stops on failure or pause',async()=>{
 const {get,calls,observe,respond}=fixture();
 await get('follow').onclick();
 await observe(19);
 assert.equal(calls.length,1);
 for(let n=20;n<41;n++){
  respond(()=>({...snapshot,through:n}));
  await observe(n);
 }
 assert.equal(calls.length,21);
 await get('follow').onclick();get('pause').onclick();await observe(50);
 assert.equal(calls.length,22);
 respond(()=>{throw Error('unavailable');});
 await get('follow').onclick();await observe(60);
 assert.equal(calls.length,23);
 assert.match(get('status').textContent,/unavailable/i);
});
