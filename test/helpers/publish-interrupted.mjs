// Disposable writer used only by native-recovery.test.mjs. Exit immediately
// after the real publisher links the artifact, before it writes a worker receipt.
import {mkdirSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {Runtime} from '../../src/runtime.mjs';
import {Conversation} from '../../src/conversation.mjs';
import {writeNativeResult} from '../../src/native-effects.mjs';
import {hash} from '../../src/contract.mjs';

if(process.env.HAPA_SYNTHETIC_PUBLISH_CHILD!=='1')throw Error('Synthetic child role required');
const [root]=process.argv.slice(2);
const rt=new Runtime(root),pages=JSON.parse(readFileSync(join(root,'pages.json')));
const own=pages['avatar:red'],shared=pages['avatar:blue'];
const owner={config:{avatarId:'red'},context:async()=>own};
const compiler={compile:async({request})=>{
 const messages=[{role:'system',content:'Disposable fixture.'},{role:'user',content:request}];
 return {messages,messages_digest:hash(messages),input_tokens:12,owner_revision:own.source_watermark,
  policy_digest:own.access_policy.digest,shared_sources:[{namespace_id:'avatar:blue',owner_avatar_id:'blue',
   policy_digest:shared.access_policy.digest,source_watermark:shared.source_watermark}]};
}};
rt.j.put('mount',{id:'synthetic-mount',avatar_id:'red',actor_instance:'fixture-actor',namespace_id:'avatar:red',
 fixture:false,policy_revision:own.access_policy.digest});
const chat=new Conversation(rt,owner,compiler,join(root,'native.json'));
chat.admit({request_id:'original-task',mount_id:'synthetic-mount',text:'Write the disposable result.',shared_namespace_ids:['avatar:blue']},'worker');
chat.worker.run=async({runId})=>{
 const runRoot=join(root,'native',runId);mkdirSync(runRoot,{mode:0o700});
 writeNativeResult(runRoot,runRoot,{runId,callId:'synthetic-call',text:'Original result π\n'},(type,payload)=>{
  chat.capture(runId,type,payload);
  if(type==='tool_effect_published')process.exit(73);
 });
};
await chat.pump();
throw Error('Synthetic interruption did not reach publication');
