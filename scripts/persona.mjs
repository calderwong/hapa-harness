// Offline assessment only. No model, network, child, service or owner operation.
// Fixed <=1MiB inputs and output; preserves existing reports by exclusive create.
import {readFileSync,lstatSync,writeFileSync,openSync,closeSync,fsyncSync} from 'node:fs';
import {assessPersona,verifyPersona} from '../benchmarks/persona.mjs';
const [rubricPath,observationsPath,outputPath]=process.argv.slice(2);
try{
 if(!rubricPath||!observationsPath||!outputPath||process.argv.length!==5)throw Error('usage: node scripts/persona.mjs RUBRIC_JSON OBSERVATIONS_JSON NEW_REPORT_JSON');
 const read=path=>{const s=lstatSync(path);if(!s.isFile()||s.isSymbolicLink()||s.size>1048576)throw Error('persona_input_bound');return JSON.parse(readFileSync(path,'utf8'));};
 const rubric=verifyPersona(read(rubricPath)),report=assessPersona(rubric,read(observationsPath)),body=JSON.stringify(report,null,2)+'\n';
 if(Buffer.byteLength(body)>1048576)throw Error('persona_report_bound');
 writeFileSync(outputPath,body,{flag:'wx',mode:0o600});const fd=openSync(outputPath,'r');try{fsyncSync(fd);}finally{closeSync(fd);}
 console.log(JSON.stringify({ok:true,qualified:report.qualified,counts:report.counts,profiles:report.profiles,report:outputPath}));
}catch(e){console.error(JSON.stringify({ok:false,error:e.code??e.message}));process.exitCode=1;}
