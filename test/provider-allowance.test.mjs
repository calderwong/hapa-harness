import test from 'node:test';
import assert from 'node:assert/strict';
import {providerAllowance} from '../src/provider-allowance-demo.mjs';

const observed_at=Date.parse('2026-01-02T08:15:00Z');
const orbit=Object.freeze({provider_id:'demo-orbit',observed_at});
const tide=Object.freeze({provider_id:'demo-tide',observed_at});

function unavailable(row,status,reason){
 assert.equal(row.status,status);
 assert.equal(row.reason,reason);
 assert.equal(row.stale,true);
 assert.equal(row.limit,null);
 assert.equal(row.remaining,null);
 assert.equal(row.dispatch_authority,false);
 assert.equal(row.automatic_refresh,false);
}

test('switching keeps the exact fictional provider units, windows and timestamps separate',()=>{
 const first=providerAllowance(orbit,observed_at+20);
 assert.deepEqual(first,{schema:'hapa.provider-allowance/v1',synthetic:true,provider_id:'demo-orbit',
  unit:'requests',window_minutes:60,observed_at,age_ms:20,expires_at:observed_at+60000,
  reset_at:Date.parse('2026-01-02T09:00:00Z'),status:'current',reason:null,stale:false,
  limit:20,remaining:7,automatic_refresh:false,dispatch_authority:false});
 const second=providerAllowance(tide,observed_at+1000);
 assert.equal(second.provider_id,'demo-tide');
 assert.equal(second.synthetic,true);
 assert.deepEqual([second.unit,second.window_minutes,second.limit,second.remaining],['tokens',1440,8000,3200]);
 assert.equal(second.reset_at,Date.parse('2026-01-03T00:00:00Z'));
 assert.equal(second.age_ms,1000);
 second.remaining=0;
 assert.equal(providerAllowance(tide,observed_at+2000).remaining,3200);
 assert.equal(providerAllowance(orbit,observed_at+59999).remaining,7);
 const expired=providerAllowance(orbit,observed_at+60000);
 unavailable(expired,'expired','observation_expired');
 assert.equal(expired.observed_at,first.observed_at);
 assert.equal(expired.expires_at,first.expires_at);
 assert.equal(expired.reset_at,first.reset_at);
});

test('an earlier reset invalidates the report without assuming a refill',()=>{
 const reset=Date.parse('2026-01-02T09:00:00Z');
 const before={...orbit,observed_at:reset-1};
 assert.equal(providerAllowance(before,reset-1).expires_at,reset);
 unavailable(providerAllowance(before,reset),'expired','window_reset');
 unavailable(providerAllowance(before,reset+3600000),'expired','window_reset');
 assert.equal(providerAllowance({...tide,observed_at:reset-1},reset).status,'current');
 assert.equal(providerAllowance({...orbit,observed_at:reset},reset).reset_at,reset+3600000);
});

test('missing and future readings show no headroom and cannot inherit a previous provider',()=>{
 for(const input of [{provider_id:orbit.provider_id},{...tide,observed_at:null}]){
  const row=providerAllowance(input,observed_at);
  unavailable(row,'unknown','not_observed');
  assert.deepEqual([row.observed_at,row.age_ms,row.expires_at,row.reset_at],[null,null,null,null]);
 }
 const future=providerAllowance(orbit,observed_at-1);
 unavailable(future,'unknown','future_observation');
 assert.equal(future.age_ms,null);
 assert.equal(providerAllowance({...orbit,observed_at:0},0).age_ms,0);
});

test('only the two demo selectors and valid timestamps are accepted',()=>{
 for(const provider_id of ['live-owner','__proto__','DEMO-TIDE',1,null])
  assert.throws(()=>providerAllowance({provider_id},observed_at),{code:'allowance_demo_provider_required'});
 for(const value of [-1,0.2,Infinity,NaN,String(observed_at),Number.MAX_SAFE_INTEGER]){
  assert.throws(()=>providerAllowance({...orbit,observed_at:value},observed_at),{code:'allowance_timestamp_invalid'});
  assert.throws(()=>providerAllowance(orbit,value),{code:'allowance_timestamp_invalid'});
 }
 for(const field of ['account','url','token','limit','remaining','window_minutes','reset_at','expires_at','now'])
  assert.throws(()=>providerAllowance({...orbit,[field]:'not allowed'},observed_at),{code:'invalid_fields'});
});
