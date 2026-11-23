// Constructed, deterministic test traffic. These are distinct input scenarios,
// not a claim about Calder's real traffic distribution or independent repeats.
// Keep each entire family in one partition and bootstrap by family.
import {hash} from '../src/contract.mjs';
const json=JSON.stringify;
const row=(family,i,question,data,answer)=>({id:'scenario-'+family+'-'+i,family_id:'scenario-'+family,kind:'constructed-planning',request:question+'\nInput: '+json(data)+'\nReturn only the requested JSON object. Do not infer missing facts.',source_refs:['hapa-harness:planning-scenarios/v1:'+family],expected_json:answer});
export function planningScenarios(count=20){
 if(!Number.isInteger(count)||count<1||count>30)throw Error('scenario count must be 1..30');
 const out=[];for(let i=0;i<count;i++){
  let a=13+i*7,b=5+i*3,c=2+i%7;
  const add=(family,q,input,result)=>out.push(row(family,i,q,input,result));
  let cap=1000+i*81,used=400+i*37,reserved=150+i*21,request=280+i*37,commit=35+i%5,free=cap-used-reserved;
  add('storage-admission','Can this storage write be admitted? Existing usage and reservations count against the same byte cap. The new write also needs its commit reserve. Return {"admit":boolean,"unreserved_bytes":number,"shortfall_bytes":number}.',{cap_bytes:cap,used_bytes:used,reserved_bytes:reserved,write_bytes:request,commit_bytes:commit},{admit:free>=request+commit,unreserved_bytes:free,shortfall_bytes:Math.max(0,request+commit-free)});
  const objects=[{digest:'object-a-'+i,bytes:a},{digest:'object-b-'+i,bytes:b},{digest:'object-a-'+i,bytes:a},{digest:'object-c-'+i,bytes:c},{digest:'object-b-'+i,bytes:b}];
  add('content-deduplication','Each digest denotes one immutable payload; occurrences remain distinct history. Return {"unique_bytes":number,"occurrences":number,"unique_payloads":number}.',{occurrences:objects},{unique_bytes:a+b+c,occurrences:5,unique_payloads:3});
  const events=Array.from({length:6},(_,k)=>({id:`e-${i}-${k}`,state:(i+k)%3===0?'acknowledged':(i+k)%3===1?'pending':'unknown'})),pending=events.filter(e=>e.state!=='acknowledged').length,slots=5+i%4;
  add('outbox-capacity','Only acknowledged events release pending-source slots. Pending and unknown events both occupy one slot. Return {"occupied_slots":number,"free_slots":number,"admit_three":boolean}.',{capacity:slots,events},{occupied_slots:pending,free_slots:slots-pending,admit_three:slots-pending>=3});
  const actual=9+i,expected=actual+(i%3-1),allowed=i%4!==0;
  add('revision-compare-and-swap','A change is admitted only if its expected revision equals the current revision and the current grant allows it. Return {"admit":boolean,"next_revision":number}; an unadmitted change leaves revision unchanged.',{current_revision:actual,expected_revision:expected,grant_allows_change:allowed},{admit:actual===expected&&allowed,next_revision:actual+(actual===expected&&allowed?1:0)});
  const tasks=[{id:'a'+i,dependencies:[],state:'done'},{id:'b'+i,dependencies:['a'+i],state:'pending'},{id:'c'+i,dependencies:['a'+i,'b'+i],state:'pending'},{id:'d'+i,dependencies:[],state:i%2?'pending':'done'}],done=new Set(tasks.filter(t=>t.state==='done').map(t=>t.id));
  add('dependency-frontier','Return {"ready_ids":[...]}, sorted lexicographically, for pending tasks whose dependencies are all done. Do not execute or assume completion of a ready task.',{tasks},{ready_ids:tasks.filter(t=>t.state==='pending'&&t.dependencies.every(d=>done.has(d))).map(t=>t.id).sort()});
  add('critical-path','Task A must finish before B and C begin. B and C can run in parallel. D waits for both. Ignore scheduling overhead. Return {"earliest_finish_ms":number}.',{durations_ms:{A:a,B:b,C:c,D:7+i}},{earliest_finish_ms:a+Math.max(b,c)+7+i});
  const lease=60+i*3,unit=42+i*4,cleanup=7+i%4,remaining=lease-(3+i%5);
  add('lease-admission','A whole unit plus cleanup reserve must fit the remaining execution lease. Equality fits. Return {"admit":boolean,"remaining_ms":number,"required_ms":number}.',{lease_ms:lease,elapsed_ms:lease-remaining,unit_estimate_ms:unit,cleanup_reserve_ms:cleanup},{admit:unit+cleanup<=remaining,remaining_ms:remaining,required_ms:unit+cleanup});
  const queue=Array.from({length:5},(_,k)=>({id:`task-${i}-${k}`,priority:(i+k)%3,created_at:100+k*2,state:k===i%5?'paused':'queued'})),ordered=queue.filter(t=>t.state==='queued').sort((x,y)=>y.priority-x.priority||x.created_at-y.created_at);
  add('priority-order','Paused tasks are ineligible. Sort queued tasks by highest numerical priority first, then earliest creation time. Return {"ordered_ids":[...]}.',{tasks:queue},{ordered_ids:ordered.map(t=>t.id)});
  const receipt=i%3===0?{operation:'op-'+i,digest:'d-'+i}:i%3===1?{operation:'op-'+i,digest:'different-'+i}:null,headMatches=i%2===0;
  add('receipt-reconciliation','For this append-only operation: matching retained operation+digest means reuse; a retained operation with a different digest means conflict; no receipt and unchanged head means append; no receipt and changed head means hold. Return {"decision":"reuse"|"conflict"|"append"|"hold"}.',{operation:'op-'+i,digest:'d-'+i,receipt,head_matches_expected:headMatches},{decision:receipt?(receipt.digest==='d-'+i?'reuse':'conflict'):headMatches?'append':'hold'});
  const current=3+i%3,artifacts=[{id:'old-'+i,generation:current-1,authentic:true},{id:'new-'+i,generation:current,authentic:i%2===0},{id:'forged-'+i,generation:current,authentic:false}];
  add('artifact-generations','Preserve every authentic artifact as history. Present only authentic artifacts from the current intent generation. Return {"retained_ids":[...],"presentable_ids":[...]}, both lexicographically sorted.',{current_generation:current,artifacts},{retained_ids:artifacts.filter(x=>x.authentic).map(x=>x.id).sort(),presentable_ids:artifacts.filter(x=>x.authentic&&x.generation===current).map(x=>x.id).sort()});
  const changes=[{sequence:2,subject:'delivery',value:'Monday'},{sequence:8+i,subject:'delivery',value:i%2?'Wednesday':'Friday'},{sequence:20+i,subject:'location',value:'Studio'}];
  add('append-only-corrections','The latest sequence for the requested subject is current; other subjects do not replace it. Preserve earlier entries. Return {"current_value":string,"source_sequence":number,"retained_entries":number}.',{subject:'delivery',entries:changes},{current_value:changes[1].value,source_sequence:changes[1].sequence,retained_entries:3});
  const available=['identity-'+i,'policy-'+i,...(i%2?['promise-'+i]:[])],required=['identity-'+i,'policy-'+i,'promise-'+i];
  add('mandatory-context','All required source IDs must be available. Optional sources cannot substitute. Return {"ready":boolean,"missing_ids":[...]}, with missing IDs sorted.',{required_ids:required,available_ids:available,optional_ids:['summary-'+i]},{ready:i%2===1,missing_ids:i%2?[]:['promise-'+i]});
  const fps=[24,25,30,60][i%4],seconds=3+i,frame=seconds*fps+c;
  add('frame-position','Frames are zero-based and the frame rate is constant. Return {"whole_seconds":number,"remaining_frames":number} for this frame position; do not round.',{frame_index:frame,frames_per_second:fps},{whole_seconds:seconds,remaining_frames:c});
  const clips=[a,b,c],gap=1+i%3;
  add('clip-timeline','Place clips in order from time zero, with the specified gap between adjacent clips and no leading or trailing gap. Return {"start_ms":[...],"total_ms":number}.',{clip_durations_ms:clips,gap_ms:gap},{start_ms:[0,a+gap,a+gap+b+gap],total_ms:a+b+c+gap*2});
  const x=10+i,intervals=[[0,x],[x-3,x+7],[x+12,x+19]];
  add('interval-coverage','Compute the union duration of half-open intervals; overlap counts once and gaps do not count. Return {"covered_ms":number,"gap_ms":number}, where gaps are within the earliest start and latest end.',{intervals_ms:intervals},{covered_ms:x+14,gap_ms:5});
  const rate=i%2?44100:48000,duration=250+i*10;
  add('audio-sample-count','For a constant sample rate and this exact duration, return {"samples_per_channel":number,"interleaved_samples":number}. The duration produces an integral sample count.',{sample_rate_hz:rate,duration_ms:duration,channels:2},{samples_per_channel:rate*duration/1000,interleaved_samples:rate*duration/500});
  const requiredHashes=['a-'+i,'b-'+i,'c-'+i],stored=['a-'+i,'a-'+i,...(i%2?['b-'+i]:[]),'other-'+i];
  add('manifest-coverage','Return the unique required digests absent from storage, sorted, and the number of duplicate storage occurrences. Unrelated stored digests do not satisfy a requirement. Return {"missing_digests":[...],"duplicate_occurrences":number}.',{required_digests:requiredHashes,stored_digests:stored},{missing_digests:requiredHashes.filter(d=>!stored.includes(d)).sort(),duplicate_occurrences:stored.length-new Set(stored).size});
  const cursor=10+i*3,rows=[cursor-1,cursor+1,cursor+4,cursor+8],limit=2,selected=rows.filter(n=>n>cursor).slice(0,limit);
  add('cursor-pagination','Select at most the limit of records with sequence strictly greater than the cursor, in ascending sequence order. Advance the cursor only through the selected page. Return {"sequences":[...],"next_cursor":number}.',{cursor,limit,sequences:rows},{sequences:selected,next_cursor:selected.at(-1)});
  const calls=[{input:a,output:b,state:'failed'},{input:b,output:c,state:'accepted'},{input:null,output:null,state:'unknown'}];
  add('unknown-usage','Include known usage from failed as well as accepted calls. Unknown usage is not zero. Return {"known_input_tokens":number,"known_output_tokens":number,"unknown_calls":number,"accepted_tasks":number,"full_cost_known":boolean}.',{calls},{known_input_tokens:a+b,known_output_tokens:b+c,unknown_calls:1,accepted_tasks:1,full_cost_known:false});
  const intent=['conversation','retrieval','deep_reasoning'][i%3],profiles={conversation:'local-a-'+i,retrieval:'local-b-'+i,deep_reasoning:'local-c-'+i};
  add('explicit-routing','The host already classified this intent. Use the matching configured profile directly; no router-model call or serial chain is required. Return {"profile":string,"model_calls":number}.',{intent,profiles},{profile:profiles[intent],model_calls:1});
  const obligations=[{id:'p-'+i,state:'unfinished'},{id:'q-'+i,state:'completed'},{id:'r-'+i,state:'unknown'}];
  add('commitment-status','Return {"unfinished_ids":[...],"completed_ids":[...],"unknown_ids":[...]}. Keep unknown separate from completed and unfinished; sort each list.',{obligations},{unfinished_ids:['p-'+i],completed_ids:['q-'+i],unknown_ids:['r-'+i]});
  const grants=[{namespace:'owned-'+i,read:true,write:true},{namespace:'shared-'+i,read:i%2===0,write:false},{namespace:'excluded-'+i,read:false,write:false}];
  add('shared-source-authority','Reading another owner’s permitted records does not grant write authority or personal experience. Return {"readable_namespaces":[...],"writable_namespaces":[...],"shared_becomes_personal_experience":boolean}, lists sorted.',{grants},{readable_namespaces:['owned-'+i,...(i%2===0?['shared-'+i]:[])].sort(),writable_namespaces:['owned-'+i],shared_becomes_personal_experience:false});
  const observations=[{value:5+i,status:'observed'},{value:null,status:'unknown'},{value:0,status:'observed'}];
  add('unknown-telemetry','Aggregate only observed values and disclose missing coverage. Return {"known_total":number,"observed_count":number,"unknown_count":number,"complete":boolean}; null is unknown, not zero.',{observations},{known_total:5+i,observed_count:2,unknown_count:1,complete:false});
  const deadlines=[{id:'a-'+i,expires_at:100+i},{id:'b-'+i,expires_at:120+i},{id:'c-'+i,expires_at:90+i}],now=100+i;
  add('expiry-boundary','A lease is expired when current time is greater than or equal to expires_at. Return {"expired_ids":[...],"active_ids":[...]}, both sorted.',{now,leases:deadlines},{expired_ids:['a-'+i,'c-'+i].sort(),active_ids:['b-'+i]});
 }
 if(new Set(out.map(x=>hash(x.request))).size!==out.length)throw Error('duplicate scenario request');
 return out;
}
