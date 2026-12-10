import {openSync, closeSync, constants, fstatSync, lstatSync, readSync, realpathSync} from 'node:fs';
import {isAbsolute, join} from 'node:path';
import {exact, fail, hash} from './contract.mjs';

const component = /^[a-z0-9][a-z0-9_-]{0,47}$/;
const digest = /^[a-f0-9]{64}$/;
const scope = 'Prepare context · reference text only';

export function portableGrant(grant) {
  exact(grant, ['owner', 'name', 'root', 'sha256']);
  const {owner, name, root, sha256} = grant;
  if (![owner, name].every(x => typeof x === 'string' && component.test(x)) ||
      typeof root !== 'string' || !isAbsolute(root) || root === '/' ||
      typeof sha256 !== 'string' || !digest.test(sha256)) fail('skill_package_grant');
  return {id: owner + '/' + name + '@' + sha256, owner, name, revision: 'sha256:' + sha256, scope};
}

// Only ordinary same-user files below the selected, canonical root. Check the
// opened inode as well as the path before consuming bytes. No directory scan.
function readPackageText(root, relative, limit) {
  const parts = relative.split('/');
  const path = join(root, relative);
  function verifyOrigin() {
    if (realpathSync(root) !== root || realpathSync(path) !== path) fail('skill_package_origin');
    let dir = root;
    for (const part of parts) {
      const stat = lstatSync(dir);
      if (!stat.isDirectory() || stat.uid !== process.getuid() || (stat.mode & 0o022)) fail('skill_package_origin');
      dir = join(dir, part);
    }
    return lstatSync(path);
  }
  verifyOrigin();
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = fstatSync(fd);
    const origin = verifyOrigin();
    if (origin.ino !== stat.ino || origin.dev !== stat.dev || !stat.isFile() ||
        stat.uid !== process.getuid() || stat.nlink !== 1 || (stat.mode & 0o133) ||
        stat.size < 1 || stat.size > limit) fail('skill_package_origin');
    const buffer = Buffer.alloc(stat.size + 1);
    let size = 0;
    while (size < buffer.length) {
      const n = readSync(fd, buffer, size, buffer.length - size, null);
      if (!n) break;
      size += n;
    }
    if (size !== stat.size) fail('skill_source_changed');
    const bytes = buffer.subarray(0, size);
    const body = bytes.toString('utf8');
    if (body.includes('\0') || !Buffer.from(body).equals(bytes)) fail('skill_utf8_required');
    return body;
  } finally {
    closeSync(fd);
  }
}

export function readPortableSkill(grant, remainingBytes) {
  try {
    return readPinnedPackage(grant, remainingBytes);
  } catch (error) {
    if (error.status) throw error;
    // Filesystem and JSON errors may include local paths or source text.
    fail('skill_package_unavailable', 'Could not read the pinned text package at its local binding.', 409);
  }
}

function readPinnedPackage(grant, remainingBytes) {
  const identity = portableGrant(grant);
  const raw = readPackageText(grant.root, 'skill.json', 32768);
  if (hash(raw) !== grant.sha256) fail('skill_package_pin_changed');
  const pkg = JSON.parse(raw);
  exact(pkg, ['contract', 'owner', 'name', 'documents']);
  if (pkg.contract !== 'hapa.text-skill/v1' || pkg.owner !== grant.owner || pkg.name !== grant.name)
    fail('skill_package_identity');
  if (!Array.isArray(pkg.documents) || !pkg.documents.length || pkg.documents.length > 32)
    fail('skill_package_documents');
  const paths = new Set();
  const documents = [];
  let bytes = 0;
  for (const doc of pkg.documents) {
    exact(doc, ['path', 'sha256']);
    if (typeof doc.path !== 'string' || doc.path.length > 240 || paths.has(doc.path) ||
        !doc.path.split('/').every(p => /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(p)) ||
        !/\.(md|txt)$/.test(doc.path) || typeof doc.sha256 !== 'string' || !digest.test(doc.sha256))
      fail('skill_package_document');
    paths.add(doc.path);
    const body = readPackageText(grant.root, doc.path, 131072);
    if (hash(body) !== doc.sha256) fail('skill_source_changed');
    const length = Buffer.byteLength(body);
    bytes += length;
    if (bytes > remainingBytes) fail('skill_aggregate_bound');
    documents.push({id: identity.id + '/' + doc.path, owner: identity.owner, revision: 'sha256:' + doc.sha256, bytes: length, body});
  }
  const metadata = {...identity, entrypoint: documents[0].id, documents: documents.map(({body, ...d}) => d),
    status: 'pinned_reference_text', execution_grants: []};
  return {documents, metadata, bytes};
}
