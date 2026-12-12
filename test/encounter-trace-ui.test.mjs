import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const chat={kind:'chat',id:'chat-1',profile_id:'text',state:'answered',input:'private prompt'};
const worker={kind:'worker',id:'task-2',profile_id:'local',state:'running'};
const sample={schema:'hapa.encounter-trace/v1',turn_id:chat.id,profile_id:'text',model_id:null,
 source:'journal',state:'answered',input_tokens:5,output_tokens:null,model_requests:1,context_digest:null,
 admitted_at:0,elapsed_ms:65,audio:{state:'unavailable',reason:'audio_not_attached'},
 events:[{sequence:12,type:'model_request',observed_at:7,payload:'private body'},
 {sequence:14,type:'encounter_marker',observed_at:60}],truncated:true};
function setup(){
 const js=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
 const html=readFileSync(new URL('../public/index.html',import.meta.url),'utf8');
 const nodes={},requests=[];
 for(const [,id] of html.matchAll(/id="(encounter-[^"]+)"/g))nodes['#'+id]={};
 const get=name=>nodes['#encounter-'+name];
 get('turn').replaceChildren=function(...options){this.options=options;};
 let uuid=0,reply=()=>sample;
 const set=runInNewContext(js.slice(js.indexOf('function bindEncounterTrace('),
  js.indexOf('const setEncounterTurns='))+'bindEncounterTrace()',{
   $:key=>nodes[key],document:{createElement:()=>({})},crypto:{randomUUID:()=>String(++uuid)},
   api:(path,input)=>{requests.push([path,structuredClone(input)]);return reply();}
  });
 const choose=id=>{get('turn').value=id;get('turn').onchange();};
 return {get,requests,set,choose,respond:fn=>{reply=fn;}};
}

test('inspect reads only the chosen turn, distinguishes missing timings and shows bounded host stages',async()=>{
 const {get,set,requests,choose}=setup();
 set([chat,worker]);
 assert.equal(get('turn').value,worker.id);
 choose(chat.id);
 set([chat,{...worker,state:'stopped'}]);
 assert.equal(requests.length,0);
 await get('inspect').onclick();
 assert.deepEqual(requests,[['/v1/harness/encounter-trace',{turn_id:chat.id}]]);
 assert.match(get('status').textContent,/Host journal/);
 assert.match(get('summary').textContent,/65 ms elapsed/);
 assert.match(get('summary').textContent,/out unknown/);
 assert.match(get('summary').textContent,/Audio unavailable/);
 assert.match(get('summary').textContent,/Partial trace/);
 assert.match(get('events').textContent,/#12  \+7 ms  model request\n#14  \+60 ms  ★ Human marker/);
 assert.doesNotMatch(JSON.stringify([get('turn'),get('events'),get('summary')]),/private/);
});

test('lost marker acknowledgment keeps its key across inspection and turn changes, then rotates',async()=>{
 const {set,requests,choose,respond,get}=setup();
 set([chat,worker]);
 respond(()=>{throw Error('private response');});
 await get('mark').onclick();
 const expected=['/v1/harness/encounter-mark',{turn_id:worker.id,request_id:'1'}];
 assert.deepEqual(requests,[expected]);
 assert.match(get('status').textContent,/uncertain/);
 choose(chat.id);choose(worker.id);
 respond(()=>({...sample,turn_id:worker.id,source:'fixture'}));
 await get('inspect').onclick();
 assert.match(get('mark').textContent,/Retry/);
 await get('mark').onclick();
 assert.deepEqual(requests[2],expected);
 assert.match(get('status').textContent,/Marker recorded. Fixture/);
 await get('mark').onclick();
 assert.equal(requests[3][1].request_id,'2');
 respond(()=>{throw Error('encounter_marker_limit');});
 await get('mark').onclick();
 assert.equal(get('mark').disabled,true);
 assert.equal(get('inspect').disabled,false);
 assert.match(get('status').textContent,/eight markers/);
});

test('late, misbound and withdrawn readings are never displayed',async()=>{
 const {set,choose,respond,get,requests}=setup();
 set([chat,worker]);choose(chat.id);
 let resolve;
 respond(()=>new Promise(done=>{resolve=done;}));
 const read=get('inspect').onclick();
 await get('mark').onclick();
 assert.equal(requests.length,1);
 choose(worker.id);resolve(sample);await read;
 assert.equal(get('summary').textContent,'');
 respond(()=>sample);await get('inspect').onclick();
 assert.match(get('status').textContent,/unavailable/);
 choose(chat.id);await get('inspect').onclick();
 assert.equal(get('summary').hidden,false);
 set(null);
 assert.equal(get('summary').hidden,true);
 assert.equal(get('events').textContent,'');
 assert.equal(get('mark').disabled,true);
});
