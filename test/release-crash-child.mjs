// Invoked only by release-package.test.mjs; no descendants or retry.
import {installPackage} from '../src/release-package.mjs';
if(process.env.HAPA_RELEASE_PROOF_CHILD!=='1'||process.env.NODE_OPTIONS||process.execArgv.length)throw Error('release proof role');
const {input,stage}=JSON.parse(process.argv[2]);
installPackage(input,{checkpoint:point=>{if(point===stage)process.kill(process.pid,'SIGKILL');}});
throw Error('Expected crash boundary was not reached');
