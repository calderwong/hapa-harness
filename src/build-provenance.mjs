import {createHash} from 'node:crypto';
import {readdirSync,openSync,closeSync,fstatSync,readFileSync,constants} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import {hash,fail,VERSION} from './contract.mjs';

// A bounded startup observation, not a trusted-build signature. No Git process,
// private config, memory, dependency tree or source-body copies are collected.
export function sourceManifest(root,paths){
 if(!Array.isArray(paths)||paths.length>128||new Set(paths).size!==paths.length)fail('build_inventory_bound');
 let bytes=0;const files=paths.toSorted().map(path=>{
  if(!/^[a-zA-Z0-9_./-]+$/.test(path)||path.startsWith('/')||path.split('/').includes('..'))fail('build_path_invalid');
  const fd=openSync(join(root,path),constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
  try{const st=fstatSync(fd);if(!st.isFile()||st.size>1048576||(bytes+=st.size)>4194304)fail('build_source_bound');
   const body=readFileSync(fd);if(body.length!==st.size)fail('build_source_changed');return Object.freeze({path,bytes:body.length,sha256:createHash('sha256').update(body).digest('hex')});
  }finally{closeSync(fd);}
 });
 return Object.freeze({schema:'hapa.source-manifest/v1',digest:hash(files),bytes,files:Object.freeze(files)});
}
const root=fileURLToPath(new URL('../',import.meta.url));
const paths=['package.json','scripts/pack-context.py','profiles/local.json',...readdirSync(join(root,'src')).filter(n=>n.endsWith('.mjs')).map(n=>'src/'+n)];
export const SOURCE_BUILD=sourceManifest(root,paths);
export const BUILD_REFERENCE=Object.freeze({schema:SOURCE_BUILD.schema,digest:SOURCE_BUILD.digest,contract_version:VERSION,node_version:process.version,scope:'Harness source and context entrypoint observed at module initialization; dependencies and UI excluded',attestation:'local host observation; not a signed build'});
export function assertContextEntrypoint(){
 const path='scripts/pack-context.py',current=sourceManifest(root,[path]).files[0],pinned=SOURCE_BUILD.files.find(f=>f.path===path);
 if(current.sha256!==pinned.sha256)fail('context_program_changed','Restart the supervisor after reviewing the changed context compiler.',409);
 return current;
}
