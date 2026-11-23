import test from 'node:test';import assert from 'node:assert/strict';import {routeTurn} from '../src/routing.mjs';
const config={profiles:{nano:{},mini:{},deep:{}},worker:{profile_id:'deep'},routing:{default_profile:'mini',retrieval_profile:'mini',deep_profile:'deep'}};
test('direct local routes preserve explicit choice, bypass model chains and refuse missing destinations',()=>{
 const route=(input,kind='chat',c=config)=>routeTurn({input,kind,config:c});
 assert.equal(route({text:'Hello'}).profile_id,'mini');assert.equal(route({text:'Analyze this design'}).profile_id,'deep');
 assert.equal(route({text:'Read relevant sources',intent:'retrieval'}).profile_id,'mini');
 assert.equal(route({text:'Hello',profile_id:'nano'}).profile_id,'nano');
 assert.equal(route({text:'Create the result',profile_id:'nano'},'worker').profile_id,'deep');
 const r=route({text:'Analyze carefully'});assert.equal(r.router_model_calls,0);assert.equal(r.maximum_profile_dispatches,1);assert.equal(r.fast_final_eligible,false);
 assert.throws(()=>route({text:'Hello',profile_id:'paid-alias'}),{code:'route_profile_unavailable'});
 assert.throws(()=>route({text:'Analyze a problem'},'chat',{...config,routing:{default_profile:'mini'}}),{code:'route_profile_unavailable'});
 assert.throws(()=>route({text:'Hello',intent:'fast-final'}),{code:'route_intent_invalid'});
 assert.throws(()=>route({text:'Hello'},'chat',{profiles:config.profiles}),{code:'automatic_route_unconfigured'});
});
