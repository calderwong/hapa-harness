"""One disposable owner DB, bounded fixture, no processes/network/media."""
import json, os, sqlite3, sys
from pathlib import Path
assert os.environ.get('HAPA_GAME_MEMORY_TEST_ROLE') == 'setup'
root, owner_root = map(Path, sys.argv[1:3])
assert root.is_dir() and root.name.startswith('hapa-game-memory-')
sys.path.insert(0, str(owner_root))
import avatar_memory as owner
db = root / 'owner.db'
assert not db.exists()
with sqlite3.connect(db) as con:
    con.execute('CREATE TABLE agent_notes(note_id TEXT PRIMARY KEY,target_type TEXT,target_id TEXT,agent_name TEXT,note_type TEXT,body_md TEXT,confidence REAL,provenance_json TEXT,created_at TEXT)')
na = {'status':'not_applicable','reason':'disposable fixture'}
b = {'contract':owner.ACCESS,'epoch':'game-fixture','trust_domain_id':'fixture','principal_id':'fixture-host','human_principal_id':'fixture-human','acting_avatar_id':'red-reaper','actor_instance_id':'fixture-actor','write_avatar_ids':['red-reaper'],'canon_write_avatar_ids':[],'private_read_avatar_ids':[],'excluded_namespace_ids':[],'excluded_record_ids':[],'view':{'mode':'author','project_id':None,'match_id':None,'role':None},'producer':{'origin':'fixture','model_profile':na,'worker':na,'tool':na,'harness':na,'executor_node':na},'max_namespace_bytes':1048576}
owner.run('provision',{'namespace_id':'avatar:red-reaper','avatar_id':'red-reaper','operation_id':'fixture-provision','sources':[{'owner':'fixture-builder','id':'red-reaper','revision':'1'}],'reason':'Disposable game memory integration'},b,db,True)
def save(name,value):
    p=root/name;p.write_text(json.dumps(value));p.chmod(0o600)
save('avatar-access.json',b)
base={'python':'/usr/bin/python3','script':str(owner_root/'avatar_memory.py'),'accessFile':str(root/'avatar-access.json'),'db':str(db),'namespaceId':'avatar:red-reaper','principalId':'fixture-host','integration':'disposable-owner','avatarId':'red-reaper'}
save('writer.json',base)
save('reader.json',{**base,'builderUrl':'http://127.0.0.1:9','builderOffset':0})
c={'contract':'hapa.harness-capture-access/v1','epoch':'game-fixture','principal_id':'fixture-host','trust_domain_id':'fixture','namespace_id':'avatar:red-reaper','owner_avatar_id':'red-reaper','producer_kind':'imported','harness_id':'hapa-harness','harness_revision':'test','executor_node_id':'fixture-node','permissions':{'read':True,'append':True},'max_capture_bytes':1048576}
save('capture-access.json',c)
save('capture.json',{k:v for k,v in {**base,'script':str(owner_root/'harness_capture.py'),'accessFile':str(root/'capture-access.json')}.items() if k!='avatarId'})
