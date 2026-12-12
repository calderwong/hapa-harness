import {createBackup,createLiveBackup,inspectBackup,restoreBackup,recoverBackup,activateRestore,planBackupRetirement,retireBackup} from '../src/state-backup.mjs';
import {inspectStateOwnership} from '../src/state-guard.mjs';
import {startServer} from '../src/server.mjs';
const actions={create:createBackup,'create-live':createLiveBackup,inspect:inspectBackup,restore:restoreBackup,recover:recoverBackup,activate:activateRestore,'retire-plan':planBackupRetirement,retire:retireBackup};
try{
 const action=process.argv[2],input=JSON.parse(process.argv[3]??'{}');
 if(action==='inspect-ownership'){
  console.log(JSON.stringify(inspectStateOwnership(input)));
 }else if(action==='serve-recovery'){
  const {root,port=0,captureConfig=null,avatarConfig=null,ownerConfig=null}=input;
  const server=await startServer({root,port,recoveryOnly:true,captureConfig,avatarConfig,ownerConfig});
  console.log(JSON.stringify({ok:true,url:server.url,mode:'reconciliation-only',automatic_work:false}));
  for(const sig of ['SIGINT','SIGTERM'])process.once(sig,()=>server.close().then(()=>process.exit(0)));
 }else{
  if(!actions[action])throw Error('state_action_required');const result=await actions[action](input);const {manifest,...report}=result;console.log(JSON.stringify({ok:true,...report}));
 }
}catch(e){console.error(JSON.stringify({ok:false,error:e.code??e.message}));process.exitCode=1;}
