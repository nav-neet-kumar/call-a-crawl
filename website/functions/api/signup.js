export async function onRequestPost({request,env}) {
  const json=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store'}});
  if(request.headers.get('Origin')!==new URL(request.url).origin) return json({error:'Invalid origin'},403);
  if(!env.DB||!env.TURNSTILE_SECRET) return json({error:'Registration not configured'},503);
  try {
    const raw=await request.text(); if(raw.length>8192)return json({error:'Request too large'},413);
    const {email,consent,token}=JSON.parse(raw); const address=String(email||'').trim().toLowerCase();
    if(!consent||address.length>254||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)||typeof token!=='string')return json({error:'Email, consent and verification required'},400);
    const check=await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify',{method:'POST',body:new URLSearchParams({secret:env.TURNSTILE_SECRET,response:token})});
    const verified=await check.json(); if(!verified.success||verified.hostname!==new URL(request.url).hostname)return json({error:'Verification failed'},403);
    await env.DB.prepare('INSERT OR IGNORE INTO download_interest(email,created_at) VALUES (?,?)').bind(address,new Date().toISOString()).run();
    return json({ok:true,message:'Email recorded. Continue to downloads.'});
  }catch{return json({error:'Registration unavailable'},503);}
}
