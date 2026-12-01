import {Runtime} from '../../src/runtime.mjs';
import {GameParticipant} from '../../src/game-participant.mjs';
import {gameInput} from './game-recovery-fixture.mjs';
import {join} from 'node:path';
import {writeSync} from 'node:fs';
if(process.env.HAPA_GAME_KILL_ROLE!=='worker'||process.env.NODE_OPTIONS)throw Error('worker role required');
const [root,kind]=process.argv.slice(2),rt=new Runtime(root);
try{
 const g=new GameParticipant(join(root,'game.json'),rt,{fetchImpl:async()=>{writeSync(1,'durable-admission-kill\n');process.kill(process.pid,'SIGKILL');await new Promise(()=>{});}});
 await g[kind==='decision'?'decide':'review'](gameInput(kind));
 throw Error('Expected kill or duplicate');
}catch(e){if(e.code!==`${kind}_duplicate`)throw e;process.stdout.write('durable-duplicate\n');}finally{rt.close();}
