import {spawn} from 'node:child_process';
import {setTimeout as wait} from 'node:timers/promises';
const child=spawn(process.argv[2]||process.execPath,['dist/cli.js','serve','--port','3001','--db',process.env.RUNNER_TEMP+'/smoke.db'],{stdio:'inherit'});
try{
 let ready=false;
 for(let i=0;i<40&&child.exitCode===null;i++){
  await wait(250);
  const response=await fetch('http://127.0.0.1:3001/api/health').catch(()=>null);
  if(response?.ok&&(await response.json()).version==='0.9.1'){ready=true;break}
 }
 if(!ready)throw Error('Startup failed');
}finally{child.kill()}
