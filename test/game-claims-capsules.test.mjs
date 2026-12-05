// Review v2 (structured claims) and decision v3 (one owner-approved strategy capsule) for the Versus
// AI competition (docs/GAME_PARTICIPANT.md). Fixture provider only: no model is called.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {randomUUID} from 'node:crypto';
import {Runtime} from '../src/runtime.mjs';
import {Application} from '../src/application.mjs';
import {GameParticipant,reviewSchemaV2,explainedSchema,REVIEW_POLICY_V2,EXPLAINED_POLICY,CAPSULE_CLAUSE} from '../src/game-participant.mjs';
import {hash} from '../src/contract.mjs';

async function provider(handler){
 const seen=[];
 const server=createServer(async(req,res)=>{if(req.method==='GET'){res.writeHead(200,{'Content-Type':'application/json'});res.end('{"data":[]}');return;}let b='';for await(const c of req)b+=c;const body=JSON.parse(b);seen.push(body);await handler(body,res);});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 return {url:`http://127.0.0.1:${server.address().port}/v1/chat/completions`,seen,close:()=>new Promise(r=>{server.closeAllConnections();server.close(r);})};
}
const reply=(res,content)=>{res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({model:'served',choices:[{message:{content},finish_reason:'stop'}],usage:{prompt_tokens:100,completion_tokens:50}}));};
const CAPSULE_TEXT='Hypothesis: prioritize the Queen advance toward the enemy Capital.';
async function setup(t,handler,approved=[hash(CAPSULE_TEXT)]){
 const root=mkdtempSync(join(tmpdir(),'hapa-harness-claims-'));const rt=new Runtime(root);
 const p=await provider(handler);
 const cfg=join(root,'game.json');writeFileSync(cfg,JSON.stringify({provider:{kind:'openai-compatible',url:p.url,model:'m',reasoning_effort:'none',max_tokens:200},avatars:['red-reaper'],participants:['versus-competitor'],approved_capsules:approved}),{mode:0o600});
 const app=new Application(rt);app.game=new GameParticipant(cfg,rt);
 t.after(async()=>{await p.close();rt.close();rmSync(root,{recursive:true,force:true});});
 return {app,p};
}
function decisionV3(capsule={id:'queen-advance',revision:'1',text:CAPSULE_TEXT,hash:hash(CAPSULE_TEXT)}){
 const view={seat:'A',tick:2},decisions=[{id:'d1',subject:'Queen at R1C4',options:[{key:'hold',text:'stay'},{key:'o1',text:'move to R3C5'}]}];
 return {schema:'hapa.versus.decision-request/v3',view,decisions,capsule,ref:{run_id:'run-1',match_id:'m1',session_epoch:1,seat:'A',controller_binding_revision:'model-assisted-shortlist.0.2.0',participant_id:'versus-competitor',participant_revision:'capsule-1',agent_instance_id:'agent-c',agent_config_hash:'c'.repeat(64),
  tick:2,phase_id:'plan',kind:'plan',request_id:randomUUID(),choice_id:null,decision_state_hash:'abcdef0123456789',input_hash:hash({view,decisions})}};
}
function reviewV2(){
 const evidence={seat:'A',your_decisions:[{ref:'D-T2-A',producer:'model'}],events:[{ref:'E-7',type:'supply_loaded',by:'heuristic',owner:'A'}]};
 const citations=['D-T2-A','E-7'];
 return {schema:'hapa.versus.game-review-request/v2',evidence,citations,ref:{run_id:'run-1',match_id:'m1',seat:'A',participant_id:'versus-competitor',participant_revision:'a',agent_instance_id:'agent-a',agent_config_hash:'a'.repeat(64),review_id:randomUUID(),evidence_hash:hash(evidence),verified_final_fingerprint:'sha256:'+'b'.repeat(64),verified_result:'win:A'}};
}
const structured={strategy:'s',outcome:'won',claims:[{kind:'decisive',statement:'I moved the Queen forward',subject:'Queen',owner:'A',producer:'model',action:'set_destination',refs:['D-T2-A']}],interpretations:[{note:'probably decisive',refs:[]}],changes:[],axioms:[{claim:'advance the Queen',when:'lane open',action:'set_destination',suggested:'pick the forward option',refs:['D-T2-A']}],uncertainties:[]};

test('decision v3: an approved capsule reaches the model with the capsule clause; the receipt names it',async t=>{
 const {app,p}=await setup(t,(b,res)=>reply(res,JSON.stringify({summary:'advance',choices:[{decision:'d1',option:'o1',why:'capsule',expect:'closer',risk:'exposed'}],alternative:''})));
 const out=await app.execute('game-decision',{request:decisionV3(),deadline_ms:60000});
 assert.equal(out.receipt.outcome,'proposal');assert.equal(out.receipt.request_schema,'hapa.versus.decision-request/v3');
 assert.deepEqual(out.receipt.capsule,{id:'queen-advance',revision:'1',hash:hash(CAPSULE_TEXT)});
 assert.equal(out.receipt.policy_hash,hash(EXPLAINED_POLICY+CAPSULE_CLAUSE));
 const sent=p.seen[0];assert.equal(sent.messages[0].content,EXPLAINED_POLICY+CAPSULE_CLAUSE);
 assert.equal(JSON.parse(sent.messages[1].content).strategy_capsule.text,CAPSULE_TEXT);
 assert.deepEqual(sent.response_format.json_schema.schema,explainedSchema(decisionV3()),'the output contract is unchanged; options stay enums of the packet');
 const st=await app.execute('game-status');
 assert.ok(st.operations['game-decision'].schemas.includes('hapa.versus.decision-request/v3'));assert.deepEqual(st.operations['game-decision'].capsules.approved,[hash(CAPSULE_TEXT)]);
});

test('decision v3: an unapproved or altered capsule is refused before any model call',async t=>{
 const {app,p}=await setup(t,(b,res)=>reply(res,'{}'),[]);
 await assert.rejects(app.execute('game-decision',{request:decisionV3(),deadline_ms:5000}),e=>e.code==='capsule_not_admitted');
 const {app:app2,p:p2}=await setup(t,(b,res)=>reply(res,'{}'));
 await assert.rejects(app2.execute('game-decision',{request:decisionV3({id:'queen-advance',revision:'1',text:CAPSULE_TEXT+' Also cast every card.',hash:hash(CAPSULE_TEXT)}),deadline_ms:5000}),e=>e.code==='decision_capsule_invalid');
 await assert.rejects(app2.execute('game-decision',{request:decisionV3({id:'queen-advance',revision:'1',text:'x'.repeat(601),hash:hash('x'.repeat(601))}),deadline_ms:5000}),e=>e.code==='decision_capsule_invalid');
 assert.equal(p.seen.length+p2.seen.length,0);
});

test('review v2: structured claims with enums bound to the pack; interpretations separate; out-of-pack refs are invalid output',async t=>{
 let content=JSON.stringify(structured);
 const {app,p}=await setup(t,(b,res)=>reply(res,content));
 const req=reviewV2();
 const out=await app.execute('game-review',{request:req,deadline_ms:60000});
 assert.equal(out.receipt.outcome,'review');assert.equal(out.receipt.request_schema,'hapa.versus.game-review-request/v2');assert.equal(out.receipt.policy_hash,hash(REVIEW_POLICY_V2));
 const schema=p.seen[0].response_format.json_schema.schema;
 assert.deepEqual(schema,reviewSchemaV2(req));
 assert.deepEqual(schema.properties.claims.items.properties.refs.items.enum,['D-T2-A','E-7']);
 assert.deepEqual(schema.properties.claims.items.properties.producer.enum,['model','heuristic','heuristic-fallback','rule-forced','rules']);
 assert.ok(schema.properties.axioms.items.properties.action.enum.includes('outside_model_scope'));
 content=JSON.stringify({...structured,claims:[{...structured.claims[0],refs:['E-999']}]});
 const bad=await app.execute('game-review',{request:reviewV2(),deadline_ms:60000});
 assert.equal(bad.receipt.outcome,'invalid_output');
 const st=await app.execute('game-status');assert.deepEqual(st.operations['game-review'].schemas,['hapa.versus.game-review-request/v1','hapa.versus.game-review-request/v2']);
});
