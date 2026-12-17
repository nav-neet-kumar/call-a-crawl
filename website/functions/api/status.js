export async function onRequestGet({env}){
 try{
  const day=new Date().toISOString().slice(0,10);
  const row=await env.DB.prepare('SELECT used FROM global_daily_quota WHERE day=?').bind(day).first();
  return Response.json({online:env.PUBLIC_SCAN_ENABLED==='true'&&!!env.TURNSTILE_SECRET,remaining:5-(row?.used||0),day},{headers:{'cache-control':'no-store'}});
 }catch{return Response.json({online:false},{status:503})}
}
