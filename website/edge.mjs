// Real workerd HTMLRewriter and D1 emulation, with deterministic synthetic
// destinations. Accelerate delays only in the isolated test bundle.
import {Miniflare} from 'miniflare';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const code=readFileSync('../worker.mjs','utf8')
 .replace('pause(2000)','pause(0)').replace('Date.now()+2000','Date.now()')
 .replace('hits<40','hits<90');
const origin='https://crawl.webline.cloud';
const links=Array.from({length:65},(_,i)=>'<a href="/item/'+i+'">link</a>').join('');
const fixture='<html lang="en"><head><title>Example</title><script type="application/ld+json">{"@type":"Article"}</script></head><body><h1>Test</h1><a href="https://sub.example.org/external">external</a><a href="/private">excluded</a>'+links+'</body></html>';
const seen=[];
const mf=new Miniflare({
 modules:true,script:code,compatibilityDate:'2026-01-01',compatibilityFlags:['global_fetch_strictly_public'],
 bindings:{TURNSTILE_SECRET:'test',PUBLIC_SCAN_ENABLED:'true'},d1Databases:['DB'],
 outboundService:async request=>{
  const u=new URL(request.url);
  if(u.hostname==='challenges.cloudflare.com')return Response.json({success:true,action:'scan',hostname:'crawl.webline.cloud'});
  if(u.hostname==='cloudflare-dns.com')return Response.json({Status:0,Answer:[{type:1,data:'8.8.8.8'}]});
  seen.push(u.href);
  if(u.pathname==='/robots.txt')return new Response('User-agent: *\nDisallow: /private',{headers:{'content-type':'text/plain'}});
  return new Response(fixture,{headers:{'content-type':'text/html'}});
 }
});
try{
 const db=await mf.getD1Database('DB');
 await db.exec(readFileSync('schema.sql','utf8'));
 const post=async body=>mf.dispatchFetch(origin+'/api/seo',{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify(body)});
 const click=await mf.dispatchFetch(origin+'/api/download-click',{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify({source:'home',kind:'download-link'})});
 assert.equal(click.status,200);assert.deepEqual(await click.json(),{ok:true});
 assert.equal((await db.prepare('SELECT clicks FROM download_button_clicks').first()).clicks,1);
 const start={url:'https://example.org/',mode:'crawl',token:'test'};
 let res=await post(start);
 for(let i=1;i<=25;i++){
  const data=await res.json();
  assert.equal(res.status,200,JSON.stringify(data).slice(0,200));
  assert.equal(data.count,i);
  if(i===2)assert.match(data.page.error,/robots/);
  else{
   assert.equal(data.page.title,'Example');
   assert.equal(data.page.structured,1);
   assert.equal(data.page.invalid,0);
   assert.equal(data.page.external,1);
  }
  if(i===25){assert.equal(data.cursor,null);break}
  assert.ok(data.cursor);
  res=await post({cursor:data.cursor});
  if(i===1)assert.equal((await post({cursor:data.cursor})).status,409);
 }
 assert.equal(seen.filter(u=>!u.endsWith('robots.txt')).length,24);
 assert.ok(seen.every(u=>new URL(u).hostname==='example.org'&&!u.endsWith('/private')));
 const seo=await (await post({...start,mode:'seo'})).json();
 assert.equal(seo.cursor,null);
 assert.equal(seo.remaining,3);
 console.log('25 steps, 1 robots refusal, 24 page fetches, same origin, replay denied, SEO stopped at one page');
}finally{await mf.dispose()}
