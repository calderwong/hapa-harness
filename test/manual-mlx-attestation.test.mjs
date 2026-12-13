import assert from 'node:assert/strict';
import test from 'node:test';
import {projectManualMlxAttestation as attest} from '../src/manual-mlx-attestation.mjs';

const pin={manual_only:true,served_id:'fixture-chat',revision:'a'.repeat(40),
  runtime_commit:'b'.repeat(40),context_window:8192};
const observed={model:pin.served_id,revision:pin.revision,runtime_commit:pin.runtime_commit,
  context_window:8192,verified:true,loaded:true,peak_memory_bytes:1234};

test('marks only the exact manual conversation fixture loaded, without echoing diagnostics',()=>{
  const result=attest(pin,{...observed,path:'synthetic-private-path',capabilities:['vision']});
  assert.equal(result.residency,'loaded');assert.equal(result.context_compatible,true);
  assert.equal(result.memory.peak_device_allocated_bytes,1234);
  assert.equal(result.capability_scope,'conversation_only');
  assert.doesNotMatch(JSON.stringify(result), /synthetic-private|vision/);
});

test('identity, context or availability mismatch never reports loaded',()=>{
  for(const override of [{model:'other'},{revision:'bad'},{runtime_commit:'bad'},
    {context_window:4096},{verified:1},{loaded:false}]){
    const result=attest(pin,{...observed,...override});
    assert.equal(result.residency,'unknown');assert.equal(result.context_limit,null);
  }
  assert.equal(attest(pin,Object.create(observed)).residency,'unknown');
  assert.equal(attest({...pin,manual_only:false},observed).reason,'invalid_manual_pin');
});

test('invalid memory remains unknown; a reported zero is preserved',()=>{
  for(const n of [-1,Infinity,'0']) assert.equal(attest(pin,{...observed,peak_memory_bytes:n}).memory.peak_device_allocated_bytes,null);
  assert.equal(attest(pin,{...observed,peak_memory_bytes:0}).memory.peak_device_allocated_bytes,0);
});
