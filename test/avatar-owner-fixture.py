"""Finite disposable owner namespace fixture, not live memory provisioning."""
import json
import os
from pathlib import Path
import sqlite3
import sys
assert os.environ.get('HAPA_AVATAR_TEST_CHILD')=='1'
root=Path(sys.argv[1]);script=Path(sys.argv[2]);url=sys.argv[3]
assert root.is_dir() and root.name.startswith('hapa-harness-avatar-')
sys.path.insert(0,str(script.parent))
import avatar_memory as owner
db=root/'owner.db';assert not db.exists()
with sqlite3.connect(db) as con:
    con.execute('CREATE TABLE agent_notes(note_id TEXT PRIMARY KEY,target_type TEXT,target_id TEXT,agent_name TEXT,note_type TEXT,body_md TEXT,confidence REAL,provenance_json TEXT,created_at TEXT)')
na={'status':'not_applicable','reason':'fixture host'}
binding={'contract':owner.ACCESS,'epoch':'test1','trust_domain_id':'fixture-domain','principal_id':'fixture-host','human_principal_id':'fixture-human',
         'acting_avatar_id':'red-reaper','actor_instance_id':'fixture-actor','write_avatar_ids':['red-reaper'],'canon_write_avatar_ids':[],
         'private_read_avatar_ids':[],'excluded_namespace_ids':[],'excluded_record_ids':[],
         'view':{'mode':'author','project_id':None,'match_id':None,'role':None},
         'producer':{'origin':'fixture','model_profile':na,'worker':na,'tool':na,'harness':na,'executor_node':na},'max_namespace_bytes':1048576}
owner.run('provision',{'namespace_id':'avatar:red-reaper','avatar_id':'red-reaper','operation_id':'fixture-provision',
                     'sources':[{'owner':'fixture-builder','id':'red-reaper','revision':'1'}],'reason':'Disposable owner integration fixture'},binding,db,True)
access=root/'access.json';access.write_text(json.dumps(binding));access.chmod(0o600)
config={'python':'/usr/bin/python3','script':str(script),'accessFile':str(access),'db':str(db),
        'namespaceId':'avatar:red-reaper','principalId':'fixture-host','integration':'disposable-owner',
        'avatarId':'red-reaper','builderUrl':url,'builderOffset':0}
service=root/'service.json';service.write_text(json.dumps(config));service.chmod(0o600)
