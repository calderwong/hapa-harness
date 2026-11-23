"""One bounded, consistent SQLite rollback point for the existing owner.

Read-only source. No service launch, retry loop, deletion, restore or live schema
mutation. The destination is private task recovery storage, never publication.
"""
import argparse
import fcntl
import hashlib
import json
import os
from pathlib import Path
import sqlite3
import time

CAP = 16 * 1024**3

def sha(path):
    h=hashlib.sha256()
    with path.open('rb') as stream:
        for block in iter(lambda:stream.read(8*1024**2),b''):h.update(block)
    return h.hexdigest()

def checkpoint(source,root,seconds=180):
    source=Path(source);root=Path(root)
    if source.is_symlink() or not source.is_file():raise ValueError('existing_regular_owner_required')
    if root.is_symlink():raise ValueError('private_recovery_root_required')
    root.mkdir(mode=0o700,parents=True,exist_ok=True)
    if root.stat().st_mode & 0o077:raise ValueError('private_recovery_root_required')
    started=time.monotonic();deadline=started+seconds
    with (root/'checkpoint.lock').open('a') as lock:
        fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
        manifest=root/'manifest.json';target=root/'owner-prechange.sqlite'
        if manifest.exists():
            prior=json.loads(manifest.read_text())
            if prior['source']!=str(source.resolve()) or prior['status']!='verified' or not target.is_file() or target.stat().st_size!=prior['bytes']:
                raise ValueError('existing_checkpoint_requires_reconciliation')
            return {**prior,'reused':True}
        if target.exists():raise ValueError('incomplete_checkpoint_requires_reconciliation')
        if source.stat().st_size>CAP:raise ValueError('owner_checkpoint_capacity_exceeded')
        con=sqlite3.connect(source.resolve().as_uri()+'?mode=ro',uri=True,timeout=3)
        con.execute('PRAGMA query_only=ON')
        if not con.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='agent_notes'").fetchone():raise ValueError('owner_schema_required')
        page_size=con.execute('PRAGMA page_size').fetchone()[0]
        def budget(status,remaining,total):
            if total*page_size>CAP or time.monotonic()>deadline:raise ValueError('checkpoint_budget_exhausted')
        fd=os.open(target,os.O_CREAT|os.O_EXCL|os.O_WRONLY,0o600);os.close(fd)
        dest=sqlite3.connect(target,timeout=3)
        try:
            con.backup(dest,pages=2048,progress=budget,sleep=0.05)
            dest.set_progress_handler(lambda:int(time.monotonic()>deadline),100000)
            checked=dest.execute('PRAGMA quick_check').fetchall()
            if checked!=[('ok',)]:raise ValueError('checkpoint_integrity_failed')
            schema=dest.execute("SELECT name,sql FROM sqlite_master WHERE type='table' ORDER BY name").fetchall()
            if not any(row[0]=='agent_notes' for row in schema):raise ValueError('checkpoint_owner_schema_missing')
        finally:dest.close();con.close()
        digest=sha(target)
        result={'schema':'hapa.owner-checkpoint/v1','status':'verified','source':str(source.resolve()),'checkpoint':str(target.resolve()),
                'bytes':target.stat().st_size,'sha256':digest,'schema_sha256':hashlib.sha256(json.dumps(schema).encode()).hexdigest(),
                'created_unix':time.time(),'duration_seconds':time.monotonic()-started,'max_bytes':CAP,
                'scope':'complete owner SQLite database; referenced external artifacts unchanged and not copied',
                'protection':'same-volume reversible migration point, not independent disk-failure backup',
                'restore':'stop owner writers and validate current post-checkpoint writes before explicit SQLite restoration; never overwrite live DB automatically'}
        tmp=root/'manifest.pending.json';tmp.write_text(json.dumps(result,indent=2)+'\n');os.chmod(tmp,0o600)
        with target.open('rb') as stream:os.fsync(stream.fileno())
        with tmp.open('rb') as stream:os.fsync(stream.fileno())
        tmp.replace(manifest)
        directory=os.open(root,os.O_RDONLY)
        try:os.fsync(directory)
        finally:os.close(directory)
        return result

if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__);parser.add_argument('source');parser.add_argument('destination');args=parser.parse_args()
    print(json.dumps(checkpoint(args.source,args.destination)))
