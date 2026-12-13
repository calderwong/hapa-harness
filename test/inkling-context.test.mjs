import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {Conversation} from '../src/conversation.mjs';
import {ModelContext} from '../src/model-context.mjs';

const profileId='inkling-2-mini-4bit',config=process.env.HAPA_MINI_TEST_CONFIG;
const registry=JSON.parse(readFileSync(new URL('../profiles/local.json',import.meta.url)));
const profile=registry.context_only.find(p=>p.id===profileId);
test('Mini context binding is not a dispatch route',t=>{
 assert.equal(registry.profiles.some(p=>p.id===profileId),false);
 const root=mkdtempSync(join(tmpdir(),'hh-mini-'));
 t.after(()=>rmSync(root,{recursive:true,force:true}));
 const path=join(root,'native.json');
 writeFileSync(path,JSON.stringify({profiles:{[profileId]:{id:profileId,modelId:profileId,
  baseUrl:'http://127.0.0.1/v1',contextWindow:8192,maxTokens:512}}}),{mode:0o600});
 assert.throws(()=>new Conversation(null,null,null,path),{code:'native_profile_binding_mismatch'});
});

test('pinned Mini response opening counts in preparation, selection and final wire limits',{skip:!config},async t=>{
 const compiler=new ModelContext(config);
 t.after(()=>compiler.close());
 const artifact_directory=compiler.config.profiles[profileId].artifactDirectory;
 const request='Which fictional bird says hello?';
 const fixture={profile,artifact_directory,policy:'The imaginary blue finch says hello. Answer in one sentence.',
  request,envelope:{mandatory_records:[]},instructions:[],candidates:[]};
 const base=await compiler.invoke(JSON.stringify(fixture));
 assert.equal(base.input_tokens,66);assert.equal(base.context_tokens,59);
 assert.equal(base.response_boundary_tokens,2);
 assert.equal(base.inference_performed,false);
 await assert.rejects(compiler.invoke(JSON.stringify({...fixture,profile:{...profile,context_budget:58}})),
  {code:'mandatory_context_overflow'});
 await assert.rejects(compiler.invoke(JSON.stringify({operation:'measure-wire',profile:{...profile,context_window:129},
  artifact_directory,messages:base.messages,tools:[],max_tokens:64})),{code:'native_context_budget'});
 const mount={avatar_id:'paper',namespace_id:'avatar:paper',actor_instance:'trial',policy_revision:'v1',identity:{avatar_id:'paper'}};
 const owner={namespace:{owner_avatar_id:'paper',namespace_id:mount.namespace_id},access_policy:{digest:'v1',view:{mode:'author'}},
  owner_revision:{sequence:1},source_watermark:{sequence:1},mandatory_records:[{record_id:'m1',owner_avatar_id:'paper',
  classification:'commitment',digest:'a'.repeat(64),sequence:1,content:{text:'Keep the paper bird blue.'}}],records:[]};
 const ctx=await compiler.compile({mount,owner,request,profileId});
 assert.equal(ctx.mandatory_count,1);
 assert.match(ctx.messages[0].content,/Keep the paper bird blue/);
 const wire=await compiler.measure({profileId,messages:ctx.messages,maxTokens:64});
 assert.equal(wire.input_tokens,ctx.input_tokens);
 assert.equal(wire.wire_normalization,'inkling-visible/v1');
 assert.equal(wire.tokenizer_process.cache_hit,true);
 assert.equal(wire.tokenizer_process.pid,base.tokenizer_process.pid);
 await assert.rejects(compiler.measure({profileId,messages:ctx.messages,tools:[{}],maxTokens:64}),{code:'offline_context_only'});
 t.diagnostic(JSON.stringify({fixture:base.input_tokens,prepared:ctx.input_tokens,wire:wire.input_tokens,
  peak_rss_bytes:wire.tokenizer_process.peak_rss_bytes,model_dispatch:false}));
});
