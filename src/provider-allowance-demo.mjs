import {exact,fail} from './contract.mjs';

// Fixed fictional reports, with distinct native units and UTC reset windows.
// An observation expires after a minute, or sooner at the reported reset.
// Checking, switching and returning never refreshes the supplied observation.
const allowanceFixtures=new Map([
 ['demo-orbit',{unit:'requests',window_minutes:60,limit:20,remaining:7}],
 ['demo-tide',{unit:'tokens',window_minutes:1440,limit:8000,remaining:3200}]
]);
const epochMs=value=>Number.isSafeInteger(value)&&value>=0&&value<=8640000000000000;
export function providerAllowance(input,now=Date.now()){
 exact(input,['provider_id','observed_at']);
 const provider_id=input.provider_id,report=allowanceFixtures.get(provider_id);
 if(!Object.hasOwn(input,'provider_id')||!report)fail('allowance_demo_provider_required');
 const observed_at=Object.hasOwn(input,'observed_at')?input.observed_at:null;
 if(!epochMs(now)||(observed_at!==null&&(!epochMs(observed_at)||observed_at===8640000000000000)))
  fail('allowance_timestamp_invalid');
 const {unit,window_minutes}=report;
 const snapshot={schema:'hapa.provider-allowance/v1',synthetic:true,provider_id,unit,window_minutes,
  observed_at,age_ms:null,reset_at:null,expires_at:null,status:'unknown',reason:'not_observed',
  stale:true,limit:null,remaining:null,automatic_refresh:false,dispatch_authority:false};
 if(observed_at===null)return snapshot;
 if(observed_at>now)return {...snapshot,reason:'future_observation'};
 const windowMs=window_minutes*60000;
 const reset_at=(Math.floor(observed_at/windowMs)+1)*windowMs;
 const expires_at=Math.min(reset_at,observed_at+60000);
 const timed={...snapshot,age_ms:now-observed_at,reset_at,expires_at};
 if(now>=expires_at)return {...timed,status:'expired',reason:now>=reset_at?'window_reset':'observation_expired'};
 return {...timed,status:'current',reason:null,stale:false,limit:report.limit,remaining:report.remaining};
}
