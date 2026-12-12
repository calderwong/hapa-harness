"""Append two fictional Builder perspectives to a fresh NPC recall fixture."""
import json
import os
from pathlib import Path
import sys


def require(ok, message):
    if not ok:
        raise SystemExit(message)


require(os.environ.get('HAPA_NPC_TEST_CHILD') == '1' and len(sys.argv) == 3,
        'npc test child required')
root, script = map(Path, sys.argv[1:])
require(root.is_absolute() and root.name.startswith('hapa-harness-npc-')
        and root.is_dir() and not root.is_symlink() and root.stat().st_uid == os.getuid()
        and not root.stat().st_mode & 0o077, 'private NPC scratch required')
builder_script = script.with_name('builder_memory.py')
require(script.is_absolute() and script.name == 'avatar_memory.py'
        and script.is_file() and builder_script.is_file(), 'explicit owner modules required')

os.umask(0o077)
sys.dont_write_bytecode = True
sys.path.insert(0, str(script.parent))
import avatar_memory as owner
import builder_memory as builder

require(Path(owner.__file__).resolve() == script.resolve()
        and Path(builder.__file__).resolve() == builder_script.resolve()
        and builder.m is owner, 'owner module mismatch')


def private_file(name, limit):
    path = root / name
    st = path.lstat()
    require(not path.is_symlink() and path.is_file() and st.st_nlink == 1
            and st.st_uid == os.getuid() and not st.st_mode & 0o077 and 0 < st.st_size <= limit,
            'private NPC fixture file required')
    return path


db = private_file('owner.db', 2 * 1024 * 1024)
require(not any((root / ('owner.db' + suffix)).is_symlink() for suffix in ('-journal', '-wal', '-shm')),
        'unsafe fixture database')
actors = {'sun': ('rain', 6, 1, 4), 'rain': ('sun', -2, 3, 0)}
na = {'status': 'not_applicable', 'reason': 'fixture host'}
readers = {}
for actor in actors:
    # Reconstruct the dummy binding, never derive authority from a file.
    reader = {
        'contract': owner.ACCESS, 'epoch': 'fixture-1', 'trust_domain_id': 'fixture-domain',
        'principal_id': 'fixture-host-' + actor, 'human_principal_id': 'fixture-human',
        'acting_avatar_id': actor, 'actor_instance_id': 'fixture-actor-' + actor,
        'write_avatar_ids': [], 'canon_write_avatar_ids': [], 'private_read_avatar_ids': [],
        'excluded_namespace_ids': [], 'excluded_record_ids': [], 'max_namespace_bytes': 1048576,
        'view': {'mode': 'author', 'project_id': None, 'match_id': None, 'role': None},
        'producer': {'origin': 'fixture', 'model_profile': na, 'worker': na,
                     'tool': na, 'harness': na, 'executor_node': na},
    }
    access = private_file('access-' + actor + '.json', 4096)
    config = json.loads(private_file(actor + '.json', 8192).read_text(encoding='utf-8'))
    require(owner.access(access) == reader and config['integration'] == 'disposable-owner'
            and config['db'] == str(db) and config['script'] == str(script)
            and config['accessFile'] == str(access) and config['avatarId'] == actor
            and config['namespaceId'] == 'avatar:' + actor
            and config['principalId'] == reader['principal_id'], 'fixture binding mismatch')
    readers[actor] = reader

# Both original namespaces must still match the one-shot disposable seed.
# Reject an existing Builder projection before attempting either replacement.
with owner.database(db) as con:
    tables = {r[0] for r in con.execute("SELECT name FROM sqlite_master WHERE type='table'")}
    require(tables == {'agent_notes', owner.NAMESPACES, owner.RECORDS}
            and not con.execute('SELECT 1 FROM agent_notes LIMIT 1').fetchone()
            and con.execute(f'SELECT count(*) FROM {owner.NAMESPACES}').fetchone()[0] == 2
            and con.execute(f'SELECT count(*) FROM {owner.RECORDS}').fetchone()[0] == 7,
            'fresh recall fixture required')
    for actor, reader in readers.items():
        ns = owner.namespace(con, 'avatar:' + actor, reader)
        require(ns['owner_avatar_id'] == actor and ns['operation_id'] == 'provision-' + actor
                and ns['reason'] == 'Disposable NPC recall fixture'
                and ns['sources'] == [{'owner': 'fixture-builder', 'id': actor, 'revision': '1'}],
                'fixture namespace mismatch')

pins = {}
for actor, (target, trust, tension, loyalty) in actors.items():
    reader = readers[actor]
    ref = {'namespace_id': 'avatar:' + actor, 'avatar_id': actor}
    before = builder.run('snapshot', ref, reader, db)
    head = before['owner']['revision']
    require(before['mind'] == {} and head['sequence'] == (6 if actor == 'sun' else 1),
            'fixture projection already populated')
    relationship = {
        'id': actor + '-to-' + target, 'targetAvatarId': target, 'relationLabel': 'teammate',
        'trust': trust, 'tension': tension, 'loyalty': loyalty, 'classification': 'perspective',
        'status': 'active', 'visibility': 'private', 'reason': 'PRIVATE_REASON_CANARY',
        'extra': {'note': 'PRIVATE_NESTED_CANARY'},
    }
    mind = {'relationships': [relationship], 'selfKnowledge': [{
        'id': actor + '-fact', 'label': 'Unrelated', 'value': 'PRIVATE_FACT_CANARY',
        'classification': 'observation', 'status': 'active', 'visibility': 'private',
    }]}
    result = builder.run('replace', {
        **ref, 'operation_id': 'fixture-perspective-' + actor, 'expected_revision': head,
        'mind': mind, 'occurred_at': '2026-01-01T00:00:00Z',
    }, {**reader, 'write_avatar_ids': [actor]}, db)
    snapshot = builder.run('snapshot', ref, reader, db)
    receipt = result['receipt']
    require(result['status'] == 'committed' and receipt['changed_records'] == 2
            and snapshot['mind'] == mind and snapshot['owner']['receipt_digest'] == receipt['digest']
            and snapshot['owner']['revision'] == receipt['owner_revision'], 'Builder readback mismatch')
    # The snapshot's head includes the unrelated fact. Return only the exact
    # relationship record's own revision and digest from the canonical owner.
    page = owner.run('query', {'namespace_id': ref['namespace_id'],
                               'after_sequence': head['sequence'], 'limit': 2}, reader, db)
    record, = [r for r in page['records'] if receipt['layout'].get(r['record_id']) == '/mind/relationships/0']
    require(record['content']['legacy_value'] == relationship and record['classification'] == 'inference'
            and record['visibility']['shared'] is False and page['owner_revision'] == receipt['owner_revision'],
            'relationship pin mismatch')
    pins[actor] = {k: record[k] for k in ('record_id', 'sequence', 'digest')}

print(json.dumps(pins))
