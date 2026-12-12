"""Seed two fictional actors once. The parent owns the disposable directory."""
from contextlib import closing
import json
import os
from pathlib import Path
import re
import sqlite3
import sys

if os.environ.get('HAPA_NPC_TEST_CHILD') != '1' or len(sys.argv) != 4:
    raise SystemExit('npc test child required')
root, script, url = Path(sys.argv[1]), Path(sys.argv[2]), sys.argv[3]
if (not root.is_absolute() or not root.name.startswith('hapa-harness-npc-')
        or root.is_symlink() or not root.is_dir() or root.stat().st_uid != os.getuid()
        or root.stat().st_mode & 0o077 or any(root.iterdir())):
    raise SystemExit('fresh private NPC scratch required')
if (not script.is_absolute() or script.name != 'avatar_memory.py' or not script.is_file()
        or not re.fullmatch(r'http://127\.0\.0\.1:[0-9]{1,5}/?', url)):
    raise SystemExit('explicit owner script and fixture Builder required')
request = json.loads(sys.stdin.buffer.read(4097))
roles = request['roles']
if (set(request) != {'roles'} or set(roles) != {'sun1', 'sun2', 'rain1'}
        or not all(isinstance(v, str) and 0 < len(v) <= 180 for v in roles.values())
        or len(set(roles.values()) | {'author-only'}) != 4):
    raise SystemExit('distinct fixture roles required')

sys.dont_write_bytecode = True
sys.path.insert(0, str(script.parent))
import avatar_memory as owner
if Path(owner.__file__).resolve() != script.resolve():
    raise SystemExit('owner module mismatch')

os.umask(0o077)
db = root / 'owner.db'
db.touch(mode=0o600, exist_ok=False)
with closing(sqlite3.connect(db)) as con:
    con.execute('CREATE TABLE agent_notes(note_id TEXT PRIMARY KEY,target_type TEXT,'
                'target_id TEXT,agent_name TEXT,note_type TEXT,body_md TEXT,'
                'confidence REAL,provenance_json TEXT,created_at TEXT)')

def save(name, data):
    path = root / name
    with path.open('x', encoding='utf-8') as stream:
        json.dump(data, stream)
    return str(path)


# Same game and role family. The distinct owner role codes are supplied by
# Harness. Incorrect recipient and unscoped records test its additional filter.
rows = {
    'sun': [
        ('sun-note-1', 'player-1', roles['sun1'], []),
        ('sun-note-2', 'player-2', roles['sun2'], []),
        ('hidden-note', 'player-1', 'author-only', []),
        ('derived-note', 'player-1', roles['sun1'], ['sun-note-1']),
        ('misaddressed-note', 'player-2', roles['sun1'], []),
        ('unscoped-note', None, None, []),
    ],
    'rain': [('rain-note-1', 'player-1', roles['rain1'], [])],
}
na = {'status': 'not_applicable', 'reason': 'fixture host'}
pins, records = {}, []
for offset, (actor, notes) in enumerate(rows.items()):
    namespace = 'avatar:' + actor
    binding = {
        'contract': owner.ACCESS, 'epoch': 'fixture-1', 'trust_domain_id': 'fixture-domain',
        'principal_id': 'fixture-host-' + actor, 'human_principal_id': 'fixture-human',
        'acting_avatar_id': actor, 'actor_instance_id': 'fixture-actor-' + actor,
        'write_avatar_ids': [actor], 'canon_write_avatar_ids': [], 'private_read_avatar_ids': [],
        'excluded_namespace_ids': [], 'excluded_record_ids': [], 'max_namespace_bytes': 1048576,
        'view': {'mode': 'author', 'project_id': None, 'match_id': None, 'role': None},
        'producer': {'origin': 'fixture', 'model_profile': na, 'worker': na,
                     'tool': na, 'harness': na, 'executor_node': na},
    }
    provision = owner.run('provision', {
        'namespace_id': namespace, 'avatar_id': actor, 'operation_id': 'provision-' + actor,
        'sources': [{'owner': 'fixture-builder', 'id': actor, 'revision': '1'}],
        'reason': 'Disposable NPC recall fixture',
    }, binding, db, True)
    pins[actor] = provision['namespace']['digest']
    head = {'sequence': 0, 'digest': None}
    for rid, player, role, related in notes:
        result = owner.run('append', {
            'namespace_id': namespace, 'operation_id': 'append-' + rid, 'record_id': rid,
            'expected_sequence': head['sequence'], 'expected_digest': head['digest'],
            'change_type': 'append', 'classification': 'observation',
            'content': {'text': 'Fictional meeting ' + rid},
            'sources': [{'owner': 'hapa-versus', 'id': 'event-' + rid, 'revision': '1'}],
            'reason': 'NPC recall isolation', 'related_records': related,
            'visibility': {'shared': False, 'excluded_avatar_ids': [], 'project_id': 'hapa-versus',
                           'match_id': 'encounter-1', 'allowed_roles': [role] if role else []},
            'for_principal_ids': [player] if player else [], 'about_entity_ids': [],
            'occurred_at': None, 'task_id': None, 'run_id': None, 'turn_id': None,
            'parent_event_ids': [], 'claimed_author': None,
        }, binding, db, True)
        head = result['head']
        records.append({k: result['record'][k] for k in ('record_id', 'sequence', 'digest')})
    access = save('access-' + actor + '.json', {**binding, 'write_avatar_ids': []})
    save(actor + '.json', {
        'python': sys.executable, 'script': str(script), 'accessFile': access, 'db': str(db),
        'namespaceId': namespace, 'principalId': binding['principal_id'],
        'integration': 'disposable-owner', 'avatarId': actor, 'builderUrl': url,
        'builderOffset': offset,
    })
print(json.dumps({'pins': pins, 'records': records}))
