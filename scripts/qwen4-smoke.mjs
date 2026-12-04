// Explicit live test. Synthetic owner, real compiler, Pi, loopback inference and vision adapter.
// One temporary journal, one tokenizer child, no production bindings or sync.
import assert from 'node:assert/strict';
import {readFileSync,mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,isAbsolute} from 'node:path';
import {createHash} from 'node:crypto';
import {Runtime} from '../src/runtime.mjs';
import {ModelContext} from '../src/model-context.mjs';
import {ModelStatus} from '../src/model-status.mjs';
import {Conversation} from '../src/conversation.mjs';
import {Vision} from '../src/vision.mjs';

const [bindings,python,imagePath,mode='all']=process.argv.slice(2);
assert(isAbsolute(python));
const b=JSON.parse(readFileSync(bindings)),id=b.vision_entry.id,url=b.native_entry[id].baseUrl;
assert.match(url,/^http:\/\/127\.0\.0\.1:\d+\/v1$/);
const root=mkdtempSync(join(tmpdir(),'hapa-qwen4-'));
function config(file,value){const path=join(root,file);writeFileSync(path,JSON.stringify(value),{mode:0o600});return path;}
const log=o=>console.log(JSON.stringify(o));
let rt,compiler,chat,status;
try{
 if(['all','chat'].includes(mode)){
  status=new ModelStatus(b.native_entry);
  const row=(await status.refresh()).profiles[0];log(row);assert.equal(row.residency,'loaded');
  compiler=new ModelContext(config('context.json',{python,profiles:b.context_entry}));
  rt=new Runtime(join(root,'state'));
  const mount={id:'test-mount',avatar_id:'red-test',identity:{avatar_id:'red-test'},namespace_id:'avatar:red-test',actor_instance:'synthetic',policy_revision:'test-policy',fixture:false};
  rt.j.put('mount',mount);
  const owned={namespace:{owner_avatar_id:mount.avatar_id,namespace_id:mount.namespace_id},access_policy:{digest:mount.policy_revision,view:{mode:'author'}},source_watermark:{sequence:1,digest:'a'},owner_revision:{sequence:1,digest:'a'},mandatory_records:[{record_id:'test-fact',authored_by:'synthetic',classification:'fixture',sequence:1,digest:'fixture',sources:[],content:'The observatory access word in this fictional exercise is ORBIT.'}],records:[]};
  const owner={config:{avatarId:mount.avatar_id},context:async()=>owned,page:async()=>owned};
  chat=new Conversation(rt,owner,compiler,config('native.json',{profiles:b.native_entry}));
  const turn=chat.admit({request_id:'qwen4-proof',mount_id:mount.id,profile_id:id,text:'What is the observatory word in the supplied fictional exercise? Return only that single word, without punctuation.'});
  await chat.pump();
  const done=chat.inspect(turn.turn_id);
  log({consumer:'Harness Conversation with synthetic owner and native Pi',route:turn.route.mode,state:done.state,answer:done.response,reason:done.reason});
  assert.equal(done.state,'answered');assert.equal(done.response.trim(),'ORBIT');
 }
 if(['all','vision'].includes(mode)){
  mkdirSync(join(root,'private'),{recursive:true});
  config('private/vision.json',{profiles:[b.vision_entry]});
  const bytes=readFileSync(imagePath);
  const result=await new Vision(root).analyze({profile_id:id,source_revision:createHash('sha256').update(bytes).digest('hex'),image:'data:image/png;base64,'+bytes.toString('base64')});
  log({consumer:'Harness Vision',model:result.returned_model,structure:result.structure_ok,description:result.parsed?.description,usage:result.usage});
  assert.equal(result.returned_model,id);assert(result.structure_ok);
 }
}finally{
 await chat?.close();await compiler?.close();await status?.close();rt?.close();
 rmSync(root,{recursive:true,force:true});
}
