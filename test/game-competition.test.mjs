// Participant-game v2 (explained decisions) and completed-game reviews for the Versus AI
// competition (docs/GAME_PARTICIPANT.md). Fixture provider only: no model is called.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {randomUUID} from 'node:crypto';
import {Runtime} from '../src/runtime.mjs';
import {Application} from '../src/application.mjs';
import {GameParticipant,explainedSchema,reviewSchema,EXPLAINED_POLICY,REVIEW_POLICY} from '../src/game-participant.mjs';
import {hash} from '../src/contract.mjs';

async function provider(handler){
 const seen=[];
 const server=createServer(async(req,res)=>{if(req.method==='GET'){res.writeHead(200,{'Content-Type':'application/json'});res.end('{"data":[]}');return;}let b='';for await(const c of req)b+=c;const body=JSON.parse(b);seen.push(body);await handler(body,res);});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 return {url:`http://127.0.0.1:${server.address().port}/v1/chat/completions`,seen,close:()=>new Promise(r=>{server.closeAllConnections();server.close(r);})};
}
const reply=(res,content)=>{res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({model:'served-model-id',system_fingerprint:'fp-1',choices:[{message:{content},finish_reason:'stop'}],usage:{prompt_tokens:120,completion_tokens:60}}));};
const AGENT_HASH='a'.repeat(64);

function v2(over={}){
 const view={seat:'A',tick:4,my_parties:[{piece:'Knight',at:'R3C2'}]};
 const decisions=[{id:'d1',subject:'Knight at R3C2',options:[{key:'hold',text:'no new destination'},{key:'o1',text:'move to R5C2'}]}];
 return {schema:'hapa.versus.decision-request/v2',view,decisions,ref:{run_id:'run-1',match_id:'match-1',session_epoch:1,seat:'A',controller_binding_revision:'model-assisted-shortlist.0.2.0',participant_id:'versus-competitor',participant_revision:'alpha-1',agent_instance_id:'agent-alpha-1',agent_config_hash:AGENT_HASH,
  tick:4,phase_id:'plan',kind:'plan',request_id:randomUUID(),choice_id:null,decision_state_hash:'abcdef0123456789',input_hash:hash({view,decisions}),...over}};
}
function review(over={}){
 const evidence={seat:'A',verified_result:{result:'win',winner:'A'},your_decisions:[{ref:'D-T4-A',summary:'advance'}],events:[{ref:'E-12',type:'contact'}]};
 const citations=['D-T4-A','E-12'];
 return {schema:'hapa.versus.game-review-request/v1',evidence,citations,ref:{run_id:'run-1',match_id:'match-1',seat:'A',participant_id:'versus-competitor',participant_revision:'alpha-1',agent_instance_id:'agent-alpha-1',agent_config_hash:AGENT_HASH,
  review_id:randomUUID(),evidence_hash:hash(evidence),verified_final_fingerprint:'sha256:'+'b'.repeat(64),verified_result:'win:A',...over}};
}
const goodReview={strategy:'press the left',outcome:'I won',decisive_moments:[{ref:'E-12',note:'first contact'}],worked:[{claim:'early advance',refs:['D-T4-A']}],failed:[],expectation_gaps:[],changes:[{change:'screen the Commander',assumption:'same opening',refs:['E-12']}],axioms:[{claim:'contact early',when:'open lane',action:'advance the Knight',refs:['D-T4-A']}],uncertainties:['one game']};

async function setup(t,handler,participants=['versus-competitor']){
 const root=mkdtempSync(join(tmpdir(),'hapa-harness-comp-'));const rt=new Runtime(root);
 const p=await provider(handler);
 const cfg=join(root,'game.json');writeFileSync(cfg,JSON.stringify({provider:{kind:'openai-compatible',url:p.url,model:'local-test-model',reasoning_effort:'none',max_tokens:200,explained_max_tokens:700,review_max_tokens:1500},avatars:['red-reaper'],participants}),{mode:0o600});
 const app=new Application(rt);app.game=new GameParticipant(cfg,rt);
 t.after(async()=>{await p.close();rt.close();rmSync(root,{recursive:true,force:true});});
 return {app,rt,p};
}

test('v2: one request with declared reasons per choice, exact agent/profile identity in the receipt',async t=>{
 const {app,p}=await setup(t,(b,res)=>reply(res,JSON.stringify({summary:'advance on the left',choices:[{decision:'d1',option:'o1',why:'reach the lane first',expect:'contact on my terms',risk:'exposed flank'}],alternative:'hold and fund Supply'})));
 const req=v2();
 const out=await app.execute('game-decision',{request:req,deadline_ms:60000});
 assert.equal(out.receipt.outcome,'proposal');assert.equal(out.proposal.choices[0].why,'reach the lane first');
 const r=out.receipt;
 assert.equal(r.schema,'hapa.game-decision-receipt/v2');
 assert.deepEqual([r.participant_id,r.agent_instance_id,r.agent_config_hash,r.run_id],['versus-competitor','agent-alpha-1',AGENT_HASH,'run-1']);
 assert.equal(r.policy_hash,hash(EXPLAINED_POLICY));assert.equal(r.output_schema_hash,hash(explainedSchema(req)));
 assert.deepEqual(r.served,{model:'served-model-id',system_fingerprint:'fp-1',finish_reason:'stop'});
 assert.equal(r.sampling.max_tokens,700);assert.equal(r.model_requests,1);
 const sent=p.seen[0];assert.equal(sent.response_format.json_schema.strict,true);
 assert.deepEqual(sent.response_format.json_schema.schema.properties.choices.items.properties.option.enum,['hold','o1']);
 assert.deepEqual(Object.keys(JSON.parse(sent.messages[1].content)).sort(),['decisions','kind','seat','tick','view'],'a competition participant is not sent as an Avatar and carries no memory or history');
 const st=await app.execute('game-status');
 assert.ok(st.operations['game-decision'].schemas.includes('hapa.versus.decision-request/v2'));assert.ok(st.operations['game-review']);assert.deepEqual(st.participants,['versus-competitor']);
});

test('v2: refusals keep the view bounded; v1 is unchanged',async t=>{
 const {app,p}=await setup(t,(b,res)=>reply(res,JSON.stringify({summary:'',choices:[],alternative:''})),[]);
 await assert.rejects(app.execute('game-decision',{request:v2(),deadline_ms:5000}),e=>e.code==='participant_avatar_not_admitted');
 const memory=v2();memory.view={...memory.view,memory:['x']};memory.ref.input_hash=hash({view:memory.view,decisions:memory.decisions});
 await assert.rejects(app.execute('game-decision',{request:memory,deadline_ms:5000}),e=>e.code==='participant_view_exceeded'||e.code==='participant_avatar_not_admitted');
 await assert.rejects(app.execute('game-decision',{request:v2(),deadline_ms:200000}),e=>e.code==='decision_deadline_invalid');
 assert.equal(p.seen.length,0,'nothing reached the model');
});

test('review: a strict cited schema; references outside the pack are invalid output; one consumption per review',async t=>{
 let content=JSON.stringify(goodReview);
 const {app,p}=await setup(t,(b,res)=>reply(res,content));
 const req=review();
 const out=await app.execute('game-review',{request:req,deadline_ms:120000});
 assert.equal(out.receipt.outcome,'review');assert.equal(out.review.axioms[0].claim,'contact early');
 assert.equal(out.receipt.match_authority,'none');assert.equal(out.receipt.policy_hash,hash(REVIEW_POLICY));assert.equal(out.receipt.output_schema_hash,hash(reviewSchema(req)));
 const schema=p.seen[0].response_format.json_schema.schema;
 assert.deepEqual(schema.properties.decisive_moments.items.properties.ref.enum,['D-T4-A','E-12']);
 assert.equal(p.seen[0].max_tokens,1500);
 await assert.rejects(app.execute('game-review',{request:req,deadline_ms:120000}),e=>e.code==='review_duplicate');
 content=JSON.stringify({...goodReview,worked:[{claim:'invented',refs:['E-999']}]});
 const bad=await app.execute('game-review',{request:review(),deadline_ms:120000});
 assert.equal(bad.receipt.outcome,'invalid_output');assert.equal(bad.review,null);
});

test('review: the evidence pack is bound by hash, bounded, memory-free and admitted',async t=>{
 const {app,p}=await setup(t,(b,res)=>reply(res,JSON.stringify(goodReview)));
 const tampered=review();tampered.evidence={...tampered.evidence,extra:1};
 await assert.rejects(app.execute('game-review',{request:tampered,deadline_ms:60000}),e=>e.code==='review_evidence_hash_mismatch');
 const mem=review();mem.evidence={...mem.evidence,memory:['owner note']};mem.ref.evidence_hash=hash(mem.evidence);
 await assert.rejects(app.execute('game-review',{request:mem,deadline_ms:60000}),e=>e.code==='participant_view_exceeded');
 const foreign=review({participant_id:'someone-else'});
 await assert.rejects(app.execute('game-review',{request:foreign,deadline_ms:60000}),e=>e.code==='participant_avatar_not_admitted');
 const big=review();big.evidence={...big.evidence,pad:'x'.repeat(30000)};big.ref.evidence_hash=hash(big.evidence);
 await assert.rejects(app.execute('game-review',{request:big,deadline_ms:60000}),e=>e.code==='review_evidence_limit');
 assert.equal(p.seen.length,0);
});
