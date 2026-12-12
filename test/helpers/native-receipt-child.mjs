import {mkdirSync,writeFileSync,realpathSync} from 'node:fs';
import {basename,dirname,join} from 'node:path';
import {tmpdir} from 'node:os';
import {Runtime} from '../../src/runtime.mjs';
import {Conversation} from '../../src/conversation.mjs';
import {writeNativeResult} from '../../src/native-effects.mjs';
import {hash} from '../../src/contract.mjs';

export const body='A small paper bridge.\n';
export function fixture(root){
 if(dirname(root)!==realpathSync(tmpdir())||!/^hapa-receipt-[A-Za-z0-9]{6}$/.test(basename(root)))
  throw Error('Disposable receipt fixture required');
 const config=join(root,'config.json'),source=join(root,'source.txt');
 const owner={config:{avatarId:'guide',namespaceId:'avatar:guide',principalId:'fixture-operator'},
  context:async()=>({}),page:async()=>({access_policy:{digest:'owner-policy'},source_watermark:{sequence:3}}),
  sharedPage:async()=>({access_policy:{digest:'shared-policy'},source_watermark:{sequence:2}})};
 const compiler={compile:async()=>({messages_digest:hash('fixture'),owner_revision:'r3',
  source_watermark:{sequence:3},policy_digest:'owner-policy',input_tokens:12,
  shared_sources:[{namespace_id:'avatar:visitor',policy_digest:'shared-policy',source_watermark:{sequence:2}}]})};
 const rt=new Runtime(root,{maxBytes:36*1024*1024});
 if(!rt.j.get('mount','guide')){
  writeFileSync(source,'paper',{mode:0o600,flag:'wx'});
  writeFileSync(config,JSON.stringify({profiles:{'raon-nano':{id:'raon-nano',modelId:'KRAFTON/Raon-1-nano-mlx',
   baseUrl:'http://127.0.0.1:1/v1',contextWindow:16384,maxTokens:128}},worker:{profile_id:'raon-nano',
   skill_ids:['paper'],source:{id:'paper',path:source,sha256:hash('paper')}}}),{mode:0o600,flag:'wx'});
  rt.j.put('mount',{id:'guide',avatar_id:'guide',namespace_id:'avatar:guide',actor_instance:'fixture',
   policy_revision:'owner-policy',fixture:false});
 }
 const controller=new Conversation(rt,owner,compiler,config);
 let dispatches=0;
 // Replace only SDK dispatch. Exercise admission, intent and journal capture
 // through the real controller. No SDK, model, transport or external owner.
 controller.worker.run=()=>{dispatches++;throw Error('Unexpected dispatch');};
 return {rt,owner,controller,dispatches:()=>dispatches,async close(){await controller.close();rt.close();}};
}

// Only this file-based child can self-terminate. No subprocesses, workers,
// services, shell, inherited launch flags, process retries or open handles.
if(import.meta.main){
 if(process.env.HAPA_NATIVE_RECEIPT_CHILD!=='1'||process.execArgv.length||process.argv.length!==3)
  throw Error('Explicit receipt crash role and argument required');
 const {controller}=fixture(process.argv[2]);
 controller.worker.run=({runId})=>{
  const dir=join(controller.worker.root,runId);
  mkdirSync(dir,{mode:0o700});
  writeNativeResult(dir,dir,{runId,callId:'paper',text:body},(type,payload)=>{
   controller.capture(runId,type,payload);
   if(type==='tool_effect_published')process.kill(process.pid,'SIGKILL');
  });
 };
 controller.admit({mount_id:'guide',request_id:'paper',shared_namespace_ids:['avatar:visitor'],text:'Make a paper bridge.'},'worker');
 await controller.pump();
 throw Error('Crash boundary not reached');
}
