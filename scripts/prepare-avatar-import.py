"""Prepare bounded, source-preserving Builder mind import requests; no owner writes."""
import hashlib
import json
from pathlib import Path
import sys

MAX_SOURCE=8*1024**2
MAX_CONTENT=60000

def canonical(value):return json.dumps(value,ensure_ascii=False,sort_keys=True,separators=(',',':'),allow_nan=False)
def digest(value):return hashlib.sha256(canonical(value).encode()).hexdigest()

def plan(source,avatar,revision):
    path=Path(source)
    if path.is_symlink() or path.stat().st_size>MAX_SOURCE:raise ValueError('source_boundary')
    raw=path.read_bytes();pack=json.loads(raw)
    if pack.get('schemaVersion')!='hapa.avatar-mind-pack.v1' or pack.get('avatarCardId')!=avatar:raise ValueError('exact_builder_identity_required')
    mind=pack['mind']
    if mind.get('updatedAt')!=revision:raise ValueError('exact_mind_revision_required')
    source_hash=hashlib.sha256(raw).hexdigest();items=[]
    def add(pointer,value):
        content={'legacy_pointer':pointer,'legacy_value':value,'migration':'preserved source assertion, not independently verified truth'}
        if len(canonical(content).encode())>MAX_CONTENT:
            if isinstance(value,dict):
                for key,item in value.items():add(pointer+'/'+key.replace('~','~0').replace('/','~1'),item)
            elif isinstance(value,list):
                for index,item in enumerate(value):add(pointer+'/'+str(index),item)
            else:raise ValueError('individual_source_value_exceeds_bound')
            return
        obj=value if isinstance(value,dict) else {}
        original_id=obj.get('id') or obj.get('memoryId')
        shared=obj.get('visibility')=='shared'
        legacy_class=obj.get('classification')
        classes={'observation','inference','preference','commitment','fictional_lore','hard_canon','soft_canon','dispute','generated_proposal','correction'}
        mapped={'generated':'generated_proposal','perspective':'inference','disputed':'dispute'}
        classification=legacy_class if legacy_class in classes else mapped.get(legacy_class,'fictional_lore')
        record_key={'collection':pointer.rsplit('/',1)[0],'source_id':original_id} if original_id else {'pointer':pointer}
        record_id='builder:'+avatar+':'+digest(record_key)[:32]
        items.append({'record_id':record_id,'pointer':pointer,'original_id':original_id,'classification':classification,
                      'content':content,'visibility':{'shared':shared,'excluded_avatar_ids':[],'project_id':None,'match_id':None,'allowed_roles':[]},
                      'source':{'owner':'hapa-avatar-builder','id':original_id or avatar+pointer,'revision':revision,'digest':source_hash,'uri':'http://127.0.0.1:8797/api/avatars/'+avatar+'/mind','pointer':pointer},
                      'tombstoned':obj.get('status')=='tombstoned' or legacy_class=='tombstone'})
    for key,value in mind.items():
        pointer='/mind/'+key
        if isinstance(value,list):
            if not value:add(pointer,value)
            for index,item in enumerate(value):add(pointer+'/'+str(index),item)
        else:add(pointer,value)
    if len(items)>2000:raise ValueError('import_record_cap')
    return {'schema':'hapa.builder-memory-import-plan/v1','avatar_id':avatar,'namespace_id':'avatar:'+avatar,'source_file':str(path.resolve()),
            'source_sha256':source_hash,'source_revision':revision,'mind_sha256':digest(mind),'items':items,
            'coverage':'every normalized mind field; summary duplicate excluded; Builder visual assets remain at their owner',
            'privacy':'retain explicit shared; private or absent remains private; tombstones appended and excluded from reads',
            'ownership_change':'Builder legacy mind assertions become source-backed Second Brain owned records; Builder source remains unchanged'}

if __name__=='__main__':
    source,avatar,revision,dest=sys.argv[1:]
    result=plan(source,avatar,revision);path=Path(dest);path.write_text(canonical(result)+'\n');path.chmod(0o600)
    print(json.dumps({'records':len(result['items']),'shared':sum(i['visibility']['shared'] for i in result['items']),
                      'tombstones':sum(i['tombstoned'] for i in result['items']),'source_sha256':result['source_sha256'],
                      'hard_canon':sum(i['classification']=='hard_canon' for i in result['items']),'plan_bytes':path.stat().st_size}))
