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

# A second, disposable namespace owned by its own fixture actor. Red's binding
# remains unchanged; default shared reads never grant Blue write authority.
blue=json.loads(json.dumps(binding));blue['acting_avatar_id']='fixture-blue';blue['write_avatar_ids']=['fixture-blue']
owner.run('provision',{'namespace_id':'avatar:fixture-blue','avatar_id':'fixture-blue','operation_id':'blue-provision','sources':[{'owner':'fixture-builder','id':'fixture-blue','revision':'1'}],'reason':'Disposable cross-Avatar fixture'},blue,db,True)
head={'sequence':0,'digest':None}
for rid,shared,body in [('blue-public',True,'Blue observed a cobalt comet.'),('blue-private',False,'PRIVATE BLUE OBSERVATION')]:
    result=owner.run('append',{'namespace_id':'avatar:fixture-blue','operation_id':'append-'+rid,'expected_sequence':head['sequence'],'expected_digest':head['digest'],'record_id':rid,'change_type':'append','classification':'observation','content':{'text':body},'sources':[{'owner':'fixture','id':rid,'revision':'1'}],'reason':'Fixture shared/private separation','related_records':[],'visibility':{'shared':shared,'excluded_avatar_ids':[],'project_id':None,'match_id':None,'allowed_roles':[]},'occurred_at':None,'task_id':None,'run_id':None,'turn_id':None,'parent_event_ids':[],'about_entity_ids':[],'for_principal_ids':[],'claimed_author':None},blue,db,True)
    head=result['head']

# A distinct writer for this disposable namespace. No change to the reader.
blue_access=root/'blue-fixture-access.json'
blue_access.write_text(json.dumps(blue))
blue_access.chmod(0o600)
