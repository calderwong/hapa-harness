import {createBackup,restoreBackup,retireBackup} from '../src/state-backup.mjs';
if(process.env.HAPA_STATE_BACKUP_CHILD!=='1')throw Error('Explicit proof-child role required');
const [action,input]=process.argv.slice(2),args=JSON.parse(input);
if(action==='create')createBackup({...args,fault:point=>{if(point==='object_committed')process.kill(process.pid,'SIGKILL');}});
else if(action==='restore')restoreBackup({...args,fault:point=>{if(point==='file_restored')process.kill(process.pid,'SIGKILL');}});
else if(action==='retire')retireBackup({...args,fault:point=>{if(point==='retirement_object_removed')process.kill(process.pid,'SIGKILL');}});
else throw Error('Unknown proof action');
