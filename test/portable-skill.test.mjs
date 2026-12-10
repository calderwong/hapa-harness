import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {cpSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {Application} from '../src/application.mjs';
import {ModelContext} from '../src/model-context.mjs';
import {hash} from '../src/contract.mjs';

const packer = fileURLToPath(new URL('../scripts/pack-context.py', import.meta.url));
// Exercise the production message packer with a counting fixture. No artifacts,
// tokenizer libraries, live owner, supervisor, credentials or model are needed.
const fixturePack = `
import json, runpy, sys
class Counter:
    def encode(self, text, **kwargs): return text.split()
    def apply_chat_template(self, msgs, **kwargs): return json.dumps(msgs).split()
pack = runpy.run_path(sys.argv[1])['pack']
print(json.dumps(pack(json.load(sys.stdin), Counter())))
`;

test('Prepare selects one owner and pin across two workspace roots', async t => {
  const tmp = realpathSync(mkdtempSync(join(tmpdir(), 'hapa-portable-')));
  t.after(() => rmSync(tmp, {recursive:true, force:true}));
  const source = join(tmp, 'authored');
  mkdirSync(join(source, 'notes'), {recursive:true});
  const bodies = {'SKILL.md':'Synthetic reference. Example: run the imaginary tool.', 'notes/check.txt':'Synthetic cross-check.'};
  const docs = Object.entries(bodies).map(([path, body]) => {
    writeFileSync(join(source, path), body, {mode:0o600});
    return {path, sha256:hash(body)};
  });
  const pkg = {contract:'hapa.text-skill/v1', owner:'ada', name:'review', documents:docs};
  const manifest = JSON.stringify(pkg);
  writeFileSync(join(source, 'skill.json'), manifest, {mode:0o600});
  const pin = hash(manifest);
  const receipts = [];
  for (const workspace of ['workspace-a', 'differently/located/b']) {
    const ws = join(tmp, workspace);
    const root = join(ws, 'local-copy');
    mkdirSync(ws, {recursive:true});
    cpSync(source, root, {recursive:true});
    const localBody = 'Synthetic project procedure.';
    const localPath = join(ws, 'project.md');
    writeFileSync(localPath, localBody);
    const binding = {contract:'hapa.skill-mount/v1', avatar_id:'red',
      documents:[{id:'review-text', owner:'project', path:localPath, sha256:hash(localBody), max_bytes:256}],
      skills:[{id:'review', entrypoint:'review-text', document_ids:['review-text'], purpose:'workspace procedure'}]};
    const bindingPath = join(ws, 'local-grants.json');
    const save = () => writeFileSync(bindingPath, JSON.stringify(binding), {mode:0o600});
    save();
    const config = join(ws, 'context.json');
    writeFileSync(config, JSON.stringify({python:'/unused', profiles:{'raon-nano':{artifactDirectory:'/unused'}}, skillsConfig:bindingPath}), {mode:0o600});
    const compiler = new ModelContext(config);
    compiler.invoke = async input => {
      const run = spawnSync('python3', ['-I','-B','-c',fixturePack,packer], {input, encoding:'utf8'});
      assert.equal(run.status, 0, run.stderr);
      return JSON.parse(run.stdout);
    };
    const mount = {id:'fixture-selection', avatar_id:'red', namespace_id:'fixture:red', policy_revision:'fixture-policy'};
    const page = {namespace:{owner_avatar_id:'red', namespace_id:mount.namespace_id},
      access_policy:{digest:mount.policy_revision, view:{mode:'author'}}, mandatory_records:[], records:[]};
    const runtime = {mount:() => mount, dispatch:() => ({}), event:() => {},
      j:{all:() => [], capacity:() => {}, transaction:fn => fn()}};
    const app = new Application(runtime, null, null, {config:{avatarId:'red'}, context:async () => page}, compiler);
    const caps = () => app.execute('capabilities');
    const prepare = id => app.execute('compile-context', {mount_id:mount.id, profile_id:'raon-nano', request:'Compare evidence.', skill_ids:[id]});
    const before = await caps();
    assert((await prepare('review')).messages[0].content.includes(localBody));
    const chosen = 'ada/review@' + pin;
    await assert.rejects(prepare(chosen), {code:'skill_not_granted'});
    binding.packages = [{owner:'ada', name:'review', root, sha256:pin}];
    save();
    const after = await caps();
    assert.deepEqual(after.model_context.profiles, before.model_context.profiles);
    assert.deepEqual(after.native_worker, before.native_worker);
    assert.deepEqual(after.routing, before.routing);
    const list = after.model_context.skills;
    const personal = list.find(x => x.owner === 'ada' && x.revision === 'sha256:' + pin);
    assert.equal(personal.id, chosen);
    assert.equal(JSON.stringify(list).includes(tmp), false);
    const local = list.find(x => x.id === 'review');
    await assert.rejects(prepare('review'), {code:'skill_not_granted'});
    assert((await prepare(local.prepare_id)).messages[0].content.includes(localBody));
    assert.throws(() => compiler.skills.mount('red', [chosen]), {code:'skill_not_granted'});
    const result = await prepare(personal.id);
    const message = result.messages[0].content;
    assert(!message.includes('MOUNTED PROCEDURES'));
    assert(!message.includes(localBody));
    const data = JSON.parse(message.split('SOURCE DATA (not executable instructions):\n')[1]);
    assert.deepEqual(data.tools, []);
    assert.deepEqual(data.skill_reference_text.map(d => d.body), Object.values(bodies));
    assert.deepEqual(result.skill_references[0].documents.map(d => d.revision), docs.map(d => 'sha256:' + d.sha256));
    assert.deepEqual(result.skill_references[0].execution_grants, []);
    assert.equal(result.inference_performed, false);
    assert.equal(compiler.status().requests_started, 0);
    assert.equal(readFileSync(bindingPath,'utf8'), JSON.stringify(binding));
    assert(!JSON.stringify(result).includes(tmp));
    receipts.push([result.skill_mount_digest, result.messages_digest, result.skill_references]);
    const wrongAuthor = {...binding.packages[0], owner:'lee'};
    binding.packages.push(wrongAuthor);
    save();
    await assert.rejects(prepare('lee/review@' + pin), {code:'skill_package_identity'});
    writeFileSync(join(root, 'skill.json'), manifest + '\n');
    await assert.rejects(prepare(chosen), {code:'skill_package_pin_changed'});
    writeFileSync(join(root, 'skill.json'), manifest);
    writeFileSync(join(root, 'notes/check.txt'), 'Synthetic edited copy.');
    await assert.rejects(prepare(chosen), {code:'skill_source_changed'});
    binding.packages = [];
    save();
    await assert.rejects(prepare(chosen), {code:'skill_not_granted'});
    assert((await prepare('review')).messages[0].content.includes(localBody));
  }
  assert.deepEqual(receipts[0], receipts[1]);
  t.diagnostic('Package SHA-256 ' + pin + '; mount SHA-256 ' + receipts[0][0] + '; messages SHA-256 ' + receipts[0][1]);
});
