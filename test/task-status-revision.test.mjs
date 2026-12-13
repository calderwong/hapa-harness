import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const ui=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
const apply=runInNewContext(ui.slice(ui.indexOf('function applyTaskStatus('),ui.indexOf('async function refresh('))+'\napplyTaskStatus');
test('a delayed detail response cannot overwrite a newer task card',()=>{
  const badge={textContent:'latest'}, pre={textContent:'original snapshot'};
  const details={dataset:{generation:'4'},open:false,parentElement:{querySelector:()=>badge},querySelector:()=>pre};
  const result={id:'task-a',generation:5,state:'running',canonical_sync:{status:'pending'}};
  for(const payload of [{...result,generation:3},{...result,id:'task-b'},{...result,generation:'5'}]){
    assert.equal(apply(details,'task-a',payload),false);
    assert.equal(badge.textContent,'latest');
    assert.equal(pre.textContent,'original snapshot');
    assert.equal(details.open,false);
  }
  assert.equal(apply(details,'task-a',result),true);
  assert.equal(details.dataset.generation,'5');
  assert.equal(details.open,true);
  assert.deepEqual(JSON.parse(pre.textContent),result);
  assert.equal(apply(details,'task-a',{...result,generation:4}),false);
});
