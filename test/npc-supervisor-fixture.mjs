import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {runInNewContext} from 'node:vm';
import {randomUUID} from 'node:crypto';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {fileURLToPath} from 'node:url';
import {createServer} from 'node:http';
import {startServer} from '../src/server.mjs';
import {setupNpcRelationshipFixture} from './npc-relationship-fixture.mjs';

// One synthetic index and responder on a random loopback port. The supervisor
// owns a disposable state root. No provider, config or credential is inherited.
export async function npcSupervisor(t,script,{dialogue=false,relationships=false,respond}={}) {
  const root=mkdtempSync(join(tmpdir(),'hapa-harness-npc-'));
  let app,headers;
  const packets=[],responses=[];
  const stub=createServer(async (req,res)=>{
    try{
      const u=new URL(req.url,'http://invalid.example');
      if(req.method==='GET'&&u.pathname==='/api/avatars'&&u.searchParams.get('mode')==='index'&&
          u.searchParams.get('limit')==='1'){
        const id=['sun','rain'][Number(u.searchParams.get('offset'))];
        if(id)return res.end(JSON.stringify({schemaVersion:'hapa.avatar-index.v1',avatars:[{id,primaryName:'PRIVATE_NAME',updatedAt:'v1'}]}));
      }
      if(req.method!=='POST'||u.pathname!=='/chat/completions'||!respond)return res.writeHead(400).end();
      let data='';
      for await(const chunk of req){
        data+=chunk;
        if(Buffer.byteLength(data)>131072)return res.writeHead(413).end();
      }
      const {model,messages}=JSON.parse(data);
      const packet=JSON.parse(messages[1].content);
      packets.push({model,packet});
      const reply=await respond(packet,res);
      if(!res.destroyed)res.end(JSON.stringify({model,choices:[{finish_reason:'stop',
        message:{role:'assistant',content:JSON.stringify(reply),reasoning_content:'PRIVATE_REASONING'}}]}));
    }catch{res.destroy();}
  });
  t.after(async()=>{
    try{await app?.close();}finally{
      if(stub.listening){
        const done=new Promise(resolve=>stub.close(resolve));
        stub.closeAllConnections();
        await done;
      }
      rmSync(root,{recursive:true,force:true});
    }
  });
  await new Promise((resolve,reject)=>stub.once('error',reject).listen(0,'127.0.0.1',resolve));
  const url='http://127.0.0.1:'+stub.address().port+'/';
  const fixture=setupNpcRelationshipFixture(root,script,url);
  const {avatars,npcConfig,npcProposalConfig,npcRelationshipConfig,read,save}=fixture;
  if(dialogue)save('roster.json',{...read('roster.json'),dialogue:true});
  const provider={kind:'openai-compatible',url:url+'chat/completions',model:'one',max_tokens:96};
  const gameConfig=save('game.json',{provider,providers:{second:{...provider,model:'two'}},
    participant_providers:{rain:'second'},avatars});
  const options={root:join(root,'state'),interval:60000,gameConfig,npcConfig,
    ...(relationships?{npcProposalConfig,npcRelationshipConfig}:{})};
  async function start(){
    app=await startServer(options);
    const first={Origin:app.url,'Sec-Fetch-Site':'same-origin','X-Hapa-Intent':'first-party'};
    const session=await fetch(app.url+'/session',{method:'POST',headers:first,redirect:'error',signal:AbortSignal.timeout(3000)});
    assert.equal(session.status,200);
    headers={...first,Cookie:session.headers.get('set-cookie').split(';')[0]};
    await session.arrayBuffer();
  }
  await start();
  const get=async path=>{
    const r=await fetch(app.url+path,{headers,redirect:'error',signal:AbortSignal.timeout(3000)});
    assert.equal(r.status,200);
    return r.text();
  };
  const api=async(path,input,expected=200)=>{
    const r=await fetch(app.url+path,{method:'POST',headers,body:JSON.stringify(input),redirect:'error',signal:AbortSignal.timeout(30000)});
    const body=await r.json();
    assert.equal(r.status,expected,body.error);
    responses.push(body);
    return body;
  };
  const cli=async(op,input)=>{
    const {stdout}=await promisify(execFile)(process.execPath,[fileURLToPath(new URL('../src/cli.mjs',import.meta.url)),op,JSON.stringify(input)],
      {env:{HAPA_HARNESS_STATE:options.root},shell:false,windowsHide:true,timeout:30000,killSignal:'SIGKILL',maxBuffer:65536});
    return JSON.parse(stdout);
  };
  const panel=async (name,prefix)=>{
    const js=await get('/app.js'),html=await get('/');
    const nodes={};
    for(const [,id] of html.matchAll(/id="(npc-[^"]+)"/g))nodes['#'+id]={value:'',hidden:true,focus(){}};
    const fn='bindNpc'+name;
    const configure=runInNewContext(js.slice(js.indexOf('function '+fn+'('),js.indexOf('const showNpc'+name+'='))+
      fn+'()',{$:key=>nodes[key],crypto:{randomUUID},TextEncoder,api},{timeout:500});
    configure(JSON.parse(await get('/capabilities')));
    return k=>nodes['#npc-'+prefix+'-'+k];
  };
  return {...fixture,packets,responses,api,cli,panel,get,journal:()=>app.rt.j,
    restart:async()=>{await app.close();app=null;await start();}};
}
