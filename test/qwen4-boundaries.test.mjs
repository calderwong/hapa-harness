import test from 'node:test';
import assert from 'node:assert/strict';
import {RoleGameDecision} from '../src/game-role-decision.mjs';
import {evaluationBoundary} from '../src/optimizer-native-evaluation.mjs';
import {createNativeOptimizerHost} from '../src/optimizer-native-host.mjs';
import {ModelContext} from '../src/model-context.mjs';

const id='qwen4-35b-a3b-4bit';
const profile={id,modelId:id,contextWindow:12288,maxTokens:512};

test('manual chat registration cannot become a role-aware game profile',()=>{
 const game={config:{role_context:{profile_id:id,context_window:12288},provider:{model:id,max_tokens:512}}};
 assert.throws(()=>new RoleGameDecision({game}),{code:'game_role_profile_mismatch'});
});

test('manual chat cannot qualify an evaluation or start a reviewer',async()=>{
 assert.throws(()=>evaluationBoundary({profile}),{code:'evaluation_profile_changed'});
 for(const role of ['reviewerProfile','evaluationProfile'])
  await assert.rejects(createNativeOptimizerHost({[role]:profile}),{code:'manual_conversation_only'});
});

test('tool and review packets fail before any tokenizer or worker is started',async()=>{
 const namespace={owner_avatar_id:'test',namespace_id:'test-namespace'};
 const options={request:'synthetic',profileId:id,mount:{avatar_id:'test',namespace_id:namespace.namespace_id,policy_revision:'v1'},
  owner:{namespace,access_policy:{digest:'v1',view:{mode:'author'}}}};
 const reviewPacket={job_id:'sample-job',target:'context-selection',evidence:[{kind:'fixture'}]};
 const host={config:{profiles:{[id]:profile}}};
 for(const extra of [{toolGrants:['read']},{reviewPacket}])
  await assert.rejects(ModelContext.prototype.compile.call(host,{...options,...extra}),{code:'manual_conversation_only'});
});
