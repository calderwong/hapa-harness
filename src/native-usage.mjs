// Pi initializes usage counters to zero even when no provider usage arrived.
// A nonempty native request cannot establish zero input from that placeholder.
// Preserve raw SDK events separately; only complete, nonzero-input reports can
// settle accounting. An interrupted/unreported call keeps the total unknown.
const fields=['input','output','cacheRead','cacheWrite','totalTokens'];
const costs=['input','output','cacheRead','cacheWrite','total'];
export function nativeUsage(messages,requestCount){
 const replies=messages.filter(m=>m.role==='assistant');
 const calls=Array.from({length:requestCount},(_,i)=>{
  const message=replies[i],u=message?.usage;
  const known=message&&!['aborted','error'].includes(message.stopReason)&&u&&fields.every(k=>Number.isSafeInteger(u[k])&&u[k]>=0)&&u.input+u.cacheRead+u.cacheWrite>0;
  return {request:i+1,status:known?'reported':'unknown',usage:known?u:null};
 });
 const reported=calls.filter(c=>c.usage);
 const total=reported.length?Object.fromEntries(fields.map(k=>[k,reported.reduce((n,c)=>n+c.usage[k],0)])):null;
 if(total&&reported.every(c=>costs.every(k=>Number.isFinite(c.usage.cost?.[k])&&c.usage.cost[k]>=0)))total.cost=Object.fromEntries(costs.map(k=>[k,reported.reduce((n,c)=>n+c.usage.cost[k],0)]));
 const complete=requestCount>0&&reported.length===requestCount&&replies.length===requestCount;
 return {usage:complete?total:null,usage_status:!requestCount?'not_dispatched':complete?'reported':reported.length?'partial':'unknown',known_usage:total,usage_calls:calls};
}
