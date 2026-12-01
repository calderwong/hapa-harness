import test from 'node:test';import assert from 'node:assert/strict';import {nativeUsage} from '../src/native-usage.mjs';
const message=(input,output,stopReason='stop',cacheRead=0)=>({role:'assistant',stopReason,usage:{input,output,cacheRead,cacheWrite:0,totalTokens:input+output+cacheRead,cost:{input:0,output:0,cacheRead:0,cacheWrite:0,total:0}}});
test('native accounting keeps SDK zero placeholders and interrupted totals unknown',()=>{
 for(const m of [message(0,0,'aborted'),message(0,0),message(10,2,'aborted'),{role:'assistant',stopReason:'error'}]){const r=nativeUsage([m],1);assert.equal(r.usage,null);assert.equal(r.usage_status,'unknown');}
 const partial=nativeUsage([message(100,20),message(0,0,'aborted')],2);assert.equal(partial.usage,null);assert.equal(partial.usage_status,'partial');assert.equal(partial.known_usage.input,100);assert.equal(partial.usage_calls[1].usage,null);
 assert.equal(nativeUsage([],1).usage_status,'unknown');assert.equal(nativeUsage([],0).usage_status,'not_dispatched');
});
test('native accounting totals every reported call including fully cached input',()=>{
 const r=nativeUsage([message(100,20),{role:'toolResult'},message(0,3,'stop',110)],2);assert.equal(r.usage_status,'reported');assert.deepEqual(r.usage,{input:100,output:23,cacheRead:110,cacheWrite:0,totalTokens:233,cost:{input:0,output:0,cacheRead:0,cacheWrite:0,total:0}});
 assert.equal(nativeUsage([message(100,20),message(200,30)],1).usage,null,'unmatched replies cannot prove a complete attempt total');
});
