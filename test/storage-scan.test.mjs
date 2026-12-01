import test from 'node:test';import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,rmSync,statSync} from 'node:fs';import {tmpdir} from 'node:os';import {join} from 'node:path';
import {storageBytes} from '../src/journal.mjs';
test('an atomic-rename observation failure restarts the whole count instead of returning a partial sum',t=>{
 const root=mkdtempSync(join(tmpdir(),'hapa-scan-'));t.after(()=>rmSync(root,{recursive:true,force:true}));writeFileSync(join(root,'a'),'123');writeFileSync(join(root,'b'),'12345');let calls=0;
 const bytes=storageBytes(root,{stat:path=>{if(++calls===2)throw Object.assign(Error('private path must not leak'),{code:'ENOENT'});return statSync(path);}});assert.equal(bytes,8);assert.equal(calls,4);
});
test('continued churn and inaccessible storage report unknown with a bounded typed failure, never zero or raw paths',()=>{
 const directory=()=>[{name:'private-file',isDirectory:()=>false,isFile:()=>true}];let calls=0;
 assert.throws(()=>storageBytes('/private/secret-root',{readDirectory:directory,stat:()=>{calls++;throw Object.assign(Error('/private/secret-root/private-file'),{code:'ENOENT'});}}),e=>e.code==='storage_measurement_unavailable'&&e.status===503&&!e.message.includes('secret-root'));assert.equal(calls,2);
 assert.throws(()=>storageBytes('/private/secret-root',{readDirectory:()=>{throw Object.assign(Error('private OS error'),{code:'EACCES'});}}),{code:'storage_measurement_unavailable'});
});
