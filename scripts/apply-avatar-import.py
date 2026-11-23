"""Finite resumable Builder import via the installed Second Brain owner contract.

No shell, network, model, service restart or implicit retry. --apply is explicit.
One unchanged source plan/binding produces stable operations and original receipts.
"""
import argparse
import hashlib
import json
import os
from pathlib import Path
import sys
import time


def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('--owner',required=True);p.add_argument('--db',required=True);p.add_argument('--plan',required=True);p.add_argument('--access',required=True);p.add_argument('--checkpoint-manifest',required=True);p.add_argument('--journal',required=True);p.add_argument('--apply',action='store_true');a=p.parse_args()
    sys.path.insert(0,str(Path(a.owner).resolve()));import avatar_memory as owner
    plan=owner.bounded_json(a.plan,8*1024**2,private=True);b=owner.access(a.access)
    checkpoint=owner.bounded_json(a.checkpoint_manifest,16384,private=True)
    if checkpoint['status']!='verified' or checkpoint['source']!=str(Path(a.db).resolve()):raise ValueError('verified_owner_checkpoint_required')
    point=Path(checkpoint['checkpoint'])
    if not point.is_file() or point.stat().st_size!=checkpoint['bytes']:raise ValueError('checkpoint_unavailable')
    source=Path(plan['source_file'])
    if source.stat().st_size>8*1024**2 or hashlib.sha256(source.read_bytes()).hexdigest()!=plan['source_sha256']:raise ValueError('source_changed')
    pack=json.loads(source.read_text());mind=pack['mind']
    if pack['avatarCardId']!=plan['avatar_id'] or owner.digest(mind)!=plan['mind_sha256']:raise ValueError('source_identity_changed')
    items=plan['items'];ids=[i['record_id'] for i in items]
    if len(items)>2000 or len(set(ids))!=len(ids):raise ValueError('duplicate_or_oversized_import')
    # Prove full field coverage with exact JSON pointers, without copying the
    # corpus into another DB. Every leaf is represented once by an ancestor.
    pointers=[i['pointer'] for i in items]
    def leaves(value,pointer):
        if isinstance(value,dict) and value:
            return [v for k,x in value.items() for v in leaves(x,pointer+'/'+k.replace('~','~0').replace('/','~1'))]
        if isinstance(value,list) and value:return [v for k,x in enumerate(value) for v in leaves(x,pointer+'/'+str(k))]
        return [pointer]
    for leaf in leaves(mind,'/mind'):
        if sum(leaf==ptr or leaf.startswith(ptr+'/') for ptr in pointers)!=1:raise ValueError('import_coverage_gap')
    for item in items:
        value=pack
        for part in item['pointer'].strip('/').split('/'):
            key=part.replace('~1','/').replace('~0','~');value=value[int(key)] if isinstance(value,list) else value[key]
        if value!=item['content']['legacy_value']:raise ValueError('import_value_changed')
        owner.sources([item['source']]);owner.visibility(item['visibility'])
        if item['classification']=='hard_canon' and plan['avatar_id'] not in b['canon_write_avatar_ids']:raise ValueError('canon_preservation_grant_required')
    base={'namespace_id':plan['namespace_id'],'avatar_id':plan['avatar_id'],'operation_id':'builder-import-provision:'+plan['avatar_id'],
          'sources':[{'owner':'hapa-avatar-builder','id':plan['avatar_id'],'revision':plan['source_revision'],'digest':plan['source_sha256']}],
          'reason':'User-authorized Hapa Harness persistent Red implementation; source-backed migration preserves legacy ownership, privacy, IDs and existing canon; Builder visual ownership unchanged'}
    if not a.apply:
        owner.run('provision',base,b,a.db,False)
        print(json.dumps({'status':'validated_dry_run','records':len(items),'coverage':'all normalized mind fields exactly once','private_or_unspecified':sum(not i['visibility']['shared'] for i in items),'tombstones':sum(i['tombstoned'] for i in items)}));return
    owner.run('provision',base,b,a.db,True)
    journal=Path(a.journal)
    if journal.is_symlink() or (journal.exists() and (journal.stat().st_size>2*1024**2 or journal.stat().st_mode&0o077)):raise ValueError('private_bounded_intent_journal_required')
    intents={}
    if journal.exists():
        for line in journal.read_text().splitlines():
            intent=json.loads(line);intents[intent['operation_id']]=intent
    started=time.monotonic();committed=0;reused=0
    for index,item in enumerate(items):
        for change in (['append','tombstone'] if item['tombstoned'] else ['append']):
            if time.monotonic()-started>180:raise ValueError('import_execution_budget_exhausted; resume unchanged plan')
            op='builder-import:'+plan['source_sha256'][:16]+':'+item['record_id'].split(':')[-1]+':'+change
            intent=intents.get(op)
            if intent:current={'sequence':intent['sequence'],'digest':intent['digest']}
            else:
                with owner.database(a.db) as con:current=owner.head(con,plan['namespace_id'])
            request={'namespace_id':plan['namespace_id'],'operation_id':op,'expected_sequence':current['sequence'],'expected_digest':current['digest'],
                     'record_id':item['record_id'],'change_type':change,'classification':item['classification'],
                     'content':{} if change=='tombstone' else item['content'],'sources':[item['source']],
                     'reason':'Preserve existing Builder source '+('tombstone' if change=='tombstone' else 'assertion and original source identity')+'; original author/producer remain unknown',
                     'related_records':[item['record_id']] if change=='tombstone' else [],'visibility':item['visibility'],
                     'occurred_at':None,'task_id':None,'run_id':None,'turn_id':None,'parent_event_ids':[],
                     'about_entity_ids':[plan['avatar_id']],'for_principal_ids':[b['human_principal_id']],'claimed_author':None}
            request_hash=owner.digest({'request':request,'binding':b})
            if intent and intent['request_digest']!=request_hash:raise ValueError('prepared_import_intent_changed')
            if not intent:
                intent={'operation_id':op,**current,'request_digest':request_hash}
                encoded=(json.dumps(intent)+'\n').encode()
                if (journal.stat().st_size if journal.exists() else 0)+len(encoded)>2*1024**2:raise ValueError('import_journal_full')
                fd=os.open(journal,os.O_CREAT|os.O_APPEND|os.O_WRONLY|os.O_NOFOLLOW,0o600)
                try:os.write(fd,encoded);os.fsync(fd)
                finally:os.close(fd)
                intents[op]=intent
            result=owner.run('append',request,b,a.db,True)
            if result['status']=='already_committed':reused+=1
            else:committed+=1
        if (index+1)%100==0:print(json.dumps({'processed':index+1,'committed':committed,'reused':reused}),flush=True)
    with owner.database(a.db) as con:current=owner.head(con,plan['namespace_id'])
    print(json.dumps({'status':'committed','records':len(items),'source_sha256':plan['source_sha256'],'committed_operations':committed,'reused_operations':reused,'head':current,'seconds':time.monotonic()-started}))

if __name__=='__main__':main()
