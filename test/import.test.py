import contextlib
import importlib.util
import io
import json
from pathlib import Path
import sqlite3
import sys
import os
import tempfile
import unittest

ROOT=Path(__file__).resolve().parents[1]
OWNER=Path(os.environ['HAPA_SECOND_BRAIN_ROOT']) if os.environ.get('HAPA_SECOND_BRAIN_ROOT') else None
if OWNER:
    if not OWNER.is_absolute(): raise ValueError('absolute owner path required')
    sys.path.insert(0,str(OWNER))
    import avatar_memory as owner
    if Path(owner.__file__).resolve() != (OWNER/'avatar_memory.py').resolve(): raise ValueError('owner module mismatch')

def module(name,path):
    spec=importlib.util.spec_from_file_location(name,path);m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);return m
prepare=module('prepare',ROOT/'scripts/prepare-avatar-import.py')
apply=module('apply',ROOT/'scripts/apply-avatar-import.py')
checkpoint=module('checkpoint',ROOT/'scripts/owner-checkpoint.py')

@unittest.skipUnless(OWNER, 'Set HAPA_SECOND_BRAIN_ROOT to the reviewed owner module directory')
class ImportTests(unittest.TestCase):
    def test_repeated_commit_ack_losses_and_tombstone_resume(self):
        with tempfile.TemporaryDirectory(prefix='hapa-import-test-') as d:
            root=Path(d);db=root/'owner.db'
            with sqlite3.connect(db) as c:c.execute('CREATE TABLE agent_notes(note_id TEXT PRIMARY KEY,target_type TEXT,target_id TEXT,agent_name TEXT,note_type TEXT,body_md TEXT,confidence REAL,provenance_json TEXT,created_at TEXT)')
            checkpoint.checkpoint(db,root/'recovery')
            source=root/'source.json';source.write_text(json.dumps({'schemaVersion':'hapa.avatar-mind-pack.v1','avatarCardId':'red','mind':{'updatedAt':'revision1','selfKnowledge':[{'id':'one','classification':'soft_canon','visibility':'shared','value':'source'},{'id':'two','classification':'tombstone','status':'tombstoned','visibility':'private'}]}}))
            plan=root/'plan.json';plan.write_text(json.dumps(prepare.plan(source,'red','revision1')));plan.chmod(0o600)
            na={'status':'not_applicable','reason':'fixture'}
            binding={'contract':owner.ACCESS,'epoch':'test','trust_domain_id':'fixture-domain','principal_id':'fixture-host','human_principal_id':'fixture-human','acting_avatar_id':'red','actor_instance_id':'fixture-import','write_avatar_ids':['red'],'canon_write_avatar_ids':[],'private_read_avatar_ids':[],'excluded_namespace_ids':[],'excluded_record_ids':[],'view':{'mode':'author','project_id':None,'match_id':None,'role':None},'producer':{'origin':'fixture','model_profile':na,'worker':na,'tool':na,'harness':na,'executor_node':na},'max_namespace_bytes':1048576}
            access=root/'access.json';access.write_text(json.dumps(binding));access.chmod(0o600)
            args=['import','--owner',str(OWNER),'--db',str(db),'--plan',str(plan),'--access',str(access),'--checkpoint-manifest',str(root/'recovery/manifest.json'),'--journal',str(root/'intent.ndjson'),'--apply']
            original=owner.run;saved=sys.argv
            try:
                for crash_number in (1,2):
                    def interrupted(command,*args,**kwargs):
                        result=original(command,*args,**kwargs)
                        if command=='append' and result['status']=='committed':raise RuntimeError('ack lost after committed source')
                        return result
                    owner.run=interrupted;sys.argv=args
                    with self.assertRaisesRegex(RuntimeError,'ack lost'),contextlib.redirect_stdout(io.StringIO()):apply.main()
                owner.run=original
                with contextlib.redirect_stdout(io.StringIO()):apply.main();apply.main()
                with owner.database(db) as con:self.assertEqual(owner.head(con,'avatar:red')['sequence'],4)
                records=owner.run('mount',{'namespace_id':'avatar:red','after_sequence':0,'limit':50},binding,db)['records']
                self.assertEqual(len(records),2) # revision scalar + live source; tombstone hidden
                self.assertEqual(len((root/'intent.ndjson').read_text().splitlines()),4)
            finally:owner.run=original;sys.argv=saved

if __name__=='__main__':unittest.main()
