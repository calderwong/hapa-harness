import {fileURLToPath} from 'node:url';
import {writePackage,installPackage,rollbackInstallation,inspectInstallation,recoverInstallation,runInstallation} from '../src/release-package.mjs';
try{
 const action=process.argv[2],input=JSON.parse(process.argv[3]??'{}');let result;
 if(action==='pack')result=writePackage(input.source??fileURLToPath(new URL('../',import.meta.url)),input.output);
 else if(action==='install')result=installPackage(input);
 else if(action==='rollback')result=rollbackInstallation(input);
 else if(action==='inspect')result=inspectInstallation(input.root);
 else if(action==='recover')result=recoverInstallation(input.root);
 else if(action==='run'){
  if(process.env.NODE_OPTIONS)throw Error('Inherited NODE_OPTIONS is not permitted');
  const app=await runInstallation(input);app.server.once('quiesced',()=>process.exit(0));result={ok:true,url:app.url,state_root:app.root,mode:Object.keys(input.bindings??{}).length?'configured':'fixture'};
  for(const signal of ['SIGINT','SIGTERM'])process.once(signal,()=>app.close().then(()=>process.exit(0)));
 }else throw Error('Use pack, install, inspect, rollback, recover or run with one JSON argument.');
 console.log(JSON.stringify(result));
}catch(e){console.error(JSON.stringify({ok:false,error:e.code??e.message}));process.exitCode=1;}
