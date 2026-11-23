"""Create only the disposable owner-schema fixture selected by the test parent."""
import json
import os
from pathlib import Path
import sqlite3
import sys

assert os.environ.get('HAPA_CAPTURE_TEST_CHILD') == '1'
root = Path(sys.argv[1])
script = Path(sys.argv[2])
assert root.is_dir() and root.name.startswith('hapa-harness-capture-')
db = root / 'owner.db'
assert not db.exists()
with sqlite3.connect(db) as con:
    con.execute('CREATE TABLE agent_notes(note_id TEXT PRIMARY KEY,target_type TEXT,target_id TEXT,agent_name TEXT,note_type TEXT,body_md TEXT,confidence REAL,provenance_json TEXT,created_at TEXT)')
binding = {'contract': 'hapa.harness-capture-access/v1', 'epoch': 'test-1', 'principal_id': 'fixture-host',
           'trust_domain_id': 'fixture-domain', 'namespace_id': 'fixture-namespace-red', 'owner_avatar_id': 'fixture-avatar-red',
           'producer_kind': 'fixture', 'harness_id': 'hapa-harness', 'harness_revision': 'test', 'executor_node_id': 'fixture-node',
           'permissions': {'read': True, 'append': True}, 'max_capture_bytes': 1048576}
access = root / 'access.json'
access.write_text(json.dumps(binding)); access.chmod(0o600)
config = {'python': '/usr/bin/python3', 'script': str(script), 'db': str(db), 'accessFile': str(access),
          'namespaceId': binding['namespace_id'], 'principalId': binding['principal_id'], 'integration': 'disposable-owner'}
service = root / 'service.json'
service.write_text(json.dumps(config)); service.chmod(0o600)
