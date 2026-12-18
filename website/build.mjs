// Single-module Pages deployment for Direct Upload. Source handlers also work
// independently with the conventional Pages Functions directory layout.
import {readFileSync,writeFileSync} from 'node:fs';
const handler=(name,method)=>readFileSync('functions/api/'+name+'.js','utf8')
 .replace(/^import .*$/gm,'').replaceAll('export ','').replace('function onRequest'+method,'function '+name+'Handler');
writeFileSync('../worker.mjs',[handler('seo','Post'),handler('signup','Post'),handler('status','Get'),handler('download-click','Post').replace('function download-clickHandler','function downloadClickHandler'),`
export default {async fetch(request,env,ctx){
 const path=new URL(request.url).pathname;
 const context={request,env,waitUntil:task=>ctx.waitUntil(task)};
 if(path==='/api/status'&&request.method==='GET')return statusHandler(context);
 if(path==='/api/seo'&&request.method==='POST')return seoHandler(context);
 if(path==='/api/signup'&&request.method==='POST')return signupHandler(context);
 if(path==='/api/download-click'&&request.method==='POST')return downloadClickHandler(context);
 if(path.startsWith('/api/'))return reply({error:'Unknown route or method'},404);
 return env.ASSETS.fetch(request);
}};`].join('\n'));
