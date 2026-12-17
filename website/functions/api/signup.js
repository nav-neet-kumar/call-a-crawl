import {guard,verify,reply,failure} from './seo.js';
export async function onRequestPost({request,env}){
 try{
  const {email,consent,token,edition}=await guard(request,env);
  if(!/^(Standard|(?:Windows-x64|Linux-(?:x64|arm64)|macOS-(?:x64|arm64))-Standalone)$/.test(edition))return reply({error:'Invalid edition'},400);
  const address=typeof email==='string'?email.trim().toLowerCase():'';
  if(email&&(!address||consent!==true||address.length>254||!/^[-a-z0-9._+%]{1,64}@[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,63}$/.test(address)||address.includes('..')))return reply({error:'Check email and consent'},400);
  await verify(token,request,env,'download');
  const now=new Date().toISOString();
  const queries=[env.DB.prepare('INSERT INTO download_counts VALUES (?,?,1) ON CONFLICT(day,edition) DO UPDATE SET clicks=clicks+1').bind(now.slice(0,10),edition)];
  if(address)queries.push(env.DB.prepare('INSERT OR IGNORE INTO download_interest(email,created_at) VALUES (?,?)').bind(address,now));
  await env.DB.batch(queries);
  return reply({ok:true});
 }catch(e){return failure(e)}
}
