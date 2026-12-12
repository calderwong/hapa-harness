import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,rmSync,writeFileSync,readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {join,dirname} from 'node:path';
import {tmpdir} from 'node:os';
import {buildPackage} from '../src/release-package.mjs';

test('new builds require an explicit source inventory and refuse embedded private references',t=>{
 const source=fileURLToPath(new URL('../',import.meta.url));
 const pack=buildPackage(source);
 const files=JSON.parse(pack.body).files;
 const pkg=JSON.parse(readFileSync(join(source,'package.json')));
 assert.deepEqual(files.map(f=>f.path),pkg.files);
 assert(pkg.private);
 assert(!pkg.files.some(p=>/(?:^|\/)(evidence|work|\.runtime|test|logs?|\.env|operator\.token)(?:\/|$)/.test(p)));
 const root=mkdtempSync(join(tmpdir(),'hapa-private-package-'));
 t.after(()=>rmSync(root,{recursive:true,force:true}));
 for(const file of files){
  const p=join(root,file.path);
  mkdirSync(dirname(p),{recursive:true,mode:0o700});
  writeFileSync(p,Buffer.from(file.body,'base64'),{mode:0o600});
 }
 for(const p of ['docs/notes.md','profiles/mine.json','src/notes.mjs','local.log']){
  writeFileSync(join(root,p),'PRIVATE CANARY',{mode:0o600});
 }
 assert.equal(buildPackage(root).sha256,pack.sha256);
 for(const content of ['/Users/'+'fiction/work','http://127.0.0.1:'+39142+'/private']){
  writeFileSync(join(root,'README.md'),content);
  assert.throws(()=>buildPackage(root),{code:'release_private_reference'});
 }
 writeFileSync(join(root,'README.md'),'sk-proj-'+'PRIVATE-CANARY'.repeat(3));
 assert.throws(()=>buildPackage(root),{code:'credential_content_excluded'});
 writeFileSync(join(root,'package.json'),JSON.stringify({...pkg,files:[...pkg.files,'**/*']}));
 assert.throws(()=>buildPackage(root),{code:'release_inventory_bound'});
});
