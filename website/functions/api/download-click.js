import {guard,reply,failure} from './seo.js';
// Best-effort aggregate click counts, not unique users or verified ZIP transfers.
const downloadClickSources=new Set(['home','crawler','tools','features','docs','download','compare','get-started','troubleshooting','privacy','terms','about','changelog','status','case-study','faq','404']);
const downloadClickKinds=new Set(['download-link','zip-button','github-release']);
export async function onRequestPost({request,env}){
 try{
  const body=await guard(request,env);
  if(!body||typeof body!=='object'||!downloadClickSources.has(body.source)||!downloadClickKinds.has(body.kind)||Object.keys(body).length!==2)return reply({error:'Invalid click event'},400);
  await env.DB.prepare('INSERT INTO download_button_clicks(day,source,kind,clicks) VALUES (?,?,?,1) ON CONFLICT(day,source,kind) DO UPDATE SET clicks=clicks+1').bind(new Date().toISOString().slice(0,10),body.source,body.kind).run();
  return reply({ok:true});
 }catch(e){return failure(e)}
}
