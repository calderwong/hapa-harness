import {Journal} from '../src/journal.mjs';
import {CaptureOwner} from '../src/capture-owner.mjs';
import {CaptureSync} from '../src/capture-sync.mjs';
if(process.env.HAPA_CAPTURE_TEST_CHILD!=='1')throw Error('test child role required');
const journal=new Journal(process.argv[2]);
const owner=new CaptureOwner(process.argv[3]);
const sync=new CaptureSync(journal,owner,{fault:point=>{if(point==='after_owner_commit')process.kill(process.pid,'SIGKILL');}});
try{await sync.step();throw Error('Expected crash seam was not reached');}finally{await owner.close();journal.close();}
