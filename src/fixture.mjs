import {resolveStatePath} from './state-guard.mjs';
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join,dirname } from 'node:path';
import { canonical, hash, fail } from './contract.mjs';
// A separate durable receiver: losing a supervisor receipt never repeats an effect.
// No model, shell, network, child, worker thread or arbitrary path access.
export class FixtureWorker {
 constructor(root) {this.root=join(root,'fixture');mkdirSync(this.root,{recursive:true,mode:0o700});this.db=new DatabaseSync(join(this.root,'worker.db'));this.db.exec("PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA busy_timeout=3000; CREATE TABLE IF NOT EXISTS jobs(id TEXT PRIMARY KEY, digest TEXT, body TEXT);");}
 get(id){const r=this.db.prepare('SELECT body FROM jobs WHERE id=?').get(id);return r?JSON.parse(r.body):null;}
 save(j){this.db.prepare('UPDATE jobs SET body=? WHERE id=?').run(canonical(j),j.id);return j;}
 start(run,now){const digest=hash({objective:run.objective,generation:run.generation,mode:run.mode});const prior=this.db.prepare('SELECT * FROM jobs WHERE id=?').get(run.id);if(prior){if(prior.digest!==digest)fail('worker_id_conflict',undefined,409);return JSON.parse(prior.body);}const j={id:run.id,operation_id:run.operation_id,objective:run.objective,generation:run.generation,mode:run.mode,stage:0,state:'running',events:[],due:now+(run.mode==='delayed'?5000:150)};this.db.prepare('INSERT INTO jobs VALUES(?,?,?)').run(j.id,digest,canonical(j));return j;}
 advance(id,now){const j=this.get(id);if(!j||j.state!=='running'||now<j.due)return j;
  j.stage++;j.due=now+150;
  const emit=(type,payload)=>j.events.push({id:`${id}:${j.stage}`,type,payload,observed_at:now});
  if(j.stage===1)emit('progress',{text:'Fixture worker accepted the objective.'});
  if(j.stage===2){
   if(j.mode==='unknown'){j.state='outcome-unknown';emit('unknown',{reason:'Injected loss of authoritative effect outcome.'});}
   else if(j.mode==='false-success')emit('progress',{text:'Fixture reports success without producing an artifact.'});
   else {const body=canonical({schema:'hapa.fixture.artifact.v1',operation_id:j.operation_id,objective:j.objective,generation:j.generation});const artifact=join(this.root,`${j.operation_id}.json`);const actual=j.mode==='bad-artifact'?body+'corrupted':body;
    if(existsSync(artifact)){if(readFileSync(artifact,'utf8')!==actual)fail('effect_conflict');}else writeFileSync(artifact,actual,{flag:'wx',mode:0o600});
    emit('effect',{operation_id:j.operation_id,artifact,digest:hash(body),bytes:Buffer.byteLength(body)});
   }
  }
  if(j.stage===3){j.state='worker-finished';emit('finished',{claim:'Fixture worker finished.'});}
  if(j.mode==='duplicate'&&j.events.length)j.events.push({...j.events.at(-1)});
  return this.save(j);
 }
 inspect(id){return this.get(id);}
 cancel(id){const j=this.get(id);if(!j)return {state:'not-started',events:[]};if(j.state==='running'){j.state='cancelled';j.events.push({id:`${id}:cancel`,type:'cancelled',payload:{quiescent:true},observed_at:Date.now()});this.save(j);}return j;}
 verify(run,receipt){if(!receipt)return {ok:false,reason:'missing_effect_receipt'};const allowed=join(this.root,`${run.operation_id}.json`);if(resolveStatePath(dirname(this.root),receipt.artifact)!==allowed||receipt.operation_id!==run.operation_id)return {ok:false,reason:'artifact_scope_mismatch'};try {const b=readFileSync(allowed,'utf8');const expected=canonical({schema:'hapa.fixture.artifact.v1',operation_id:run.operation_id,objective:run.objective,generation:run.generation});return {ok:b===expected&&hash(b)===receipt.digest,digest:hash(b),expected_digest:hash(expected),artifact:allowed,verifier:'host:fixture-exact-content/v1'};}catch{return {ok:false,reason:'artifact_unavailable'};}}
 close(){this.db.close();}
}
