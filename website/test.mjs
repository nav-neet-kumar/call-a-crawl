import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {target,routable,permitted,readBody,onRequestPost} from './functions/api/seo.js';
import {onRequestPost as download} from './functions/api/signup.js';
import {onRequestPost as downloadClick} from './functions/api/download-click.js';
test('origin, protocol, literal addresses and reserved networks',()=>{
 for(const url of ['file:///etc','http://example.org','https://127.1','https://[::1]','https://0x7f000001','https://localhost','https://x.local','https://x.internal','https://user@example.org','https://example.org:444','https://example.org/%2f','https://example.org/?s=1'])assert.throws(()=>target(url));
 assert.throws(()=>target('https://a.example.org','https://example.org'));
 for(const ip of ['::1','::ffff:127.0.0.1','fe80::1','fc00::3','64:ff9b::1','2001:db8::1','169.254.169.254','127.0.0.1','192.168.1.1','100.64.1.1','172.16.1.1','10.1.2.3'])assert.equal(routable(ip),false,ip);
 assert.ok(routable('8.8.8.8')&&routable('2606:4700:4700::1111'));
});
test('robots and streaming cap',async()=>{
 assert.ok(permitted('User-agent: *\nDisallow: /admin','/'));
 for(const r of ['User-agent: *\nDisallow: /','User-agent: Call-a-Crawl\nDisallow: /*secret','Crawl-delay: 8','<html>'])assert.equal(permitted(r,'/secret'),false);
 await assert.rejects(readBody(new Response('12345'),4));
});
test('SQLite quota, cursor replay, mixed DNS, bot checks and email deduplication',async t=>{
 const db=new DatabaseSync(':memory:');db.exec(readFileSync('schema.sql','utf8'));
 const DB={prepare:sql=>({bind:(...v)=>({first:async()=>db.prepare(sql).get(...v),run:async()=>db.prepare(sql).run(...v)})}),batch:qs=>Promise.all(qs.map(q=>q.run()))};
 const env={DB,TURNSTILE_SECRET:'fixture',PUBLIC_SCAN_ENABLED:'true'};
 const origin='https://crawl.webline.cloud', input={url:'https://example.org',token:'valid',mode:'crawl'};
 const call=(body=input,fn=onRequestPost)=>fn({request:new Request(origin+'/api/seo',{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify(body)}),env});
 let mixed=true,action='scan',pageCount=0;
 t.mock.method(globalThis,'fetch',async(url,opts)=>{
  assert.equal(opts.redirect,'manual');
  if(url.includes('siteverify'))return Response.json({success:opts.body.get('response')==='valid',hostname:'crawl.webline.cloud',action});
  if(url.includes('dns-query'))return Response.json({Status:0,Answer:[{type:1,data:'8.8.8.8'},...(mixed?[{type:28,data:'::1'}]:[])]});
  if(url.endsWith('robots.txt'))return new Response('User-agent: *\nDisallow: /private');
  pageCount++;return Response.redirect('https://other.example.org');
 });
 env.PUBLIC_SCAN_ENABLED='false';assert.equal((await call()).status,503);env.PUBLIC_SCAN_ENABLED='true';
 assert.equal((await call({...input,token:'bad'})).status,403);
 assert.equal((await call()).status,403);assert.equal(pageCount,0);
 mixed=false;
 const results=await Promise.all(Array.from({length:9},()=>call()));
 assert.equal(results.filter(r=>r.status===429).length,5);
 assert.equal(pageCount,4);
 env.ASSETS={fetch:async request=>{
  const host=new URL(request.url).pathname.split('/').pop().slice(0,-5);
  return Response.json({host,savedAt:new Date().toISOString(),pages:Array.from({length:30},(_,i)=>({url:'https://'+host+'/'+(i||'')}))});
 }};
 for(const host of ['isitfree.webline.cloud','webline.cloud','whoisnavneet.com','example.com']){
  for(const mode of ['seo','crawl']){
   const res=await call({url:'https://'+host+'/',mode});
   const report=await res.json();assert.equal(report.saved,true,host);assert.equal(report.pages.length,mode==='seo'?1:25);
  }
 }
 assert.equal(db.prepare('SELECT used FROM global_daily_quota').get().used,5);
 for(const host of ['example.com.other.org','sub.example.com','other.webline.cloud'])assert.equal((await call({...input,url:'https://'+host})).status,429);
 assert.equal(pageCount,4);
 assert.match((await results.find(r=>r.ok).json()).page.error,/Redirect/);
 assert.equal((await call({cursor:'forged'})).status,409);
 action='download';for(let i=0;i<2;i++)assert.ok((await call({email:'User@example.org',consent:true,edition:'Standard',token:'valid'},download)).ok);
 assert.equal(db.prepare('SELECT count(*) AS n FROM download_interest').get().n,1);
 assert.equal(db.prepare('SELECT clicks FROM download_counts').get().clicks,2);
 db.close();
});

test('download clicks are private aggregate counts, separate from verified ZIP requests',async()=>{
 const db=new DatabaseSync(':memory:');db.exec(readFileSync('schema.sql','utf8'));
 const DB={prepare:sql=>({bind:(...v)=>({first:async()=>db.prepare(sql).get(...v),run:async()=>db.prepare(sql).run(...v)})})};
 const env={DB,TURNSTILE_SECRET:'fixture'};
 const origin='https://crawl.webline.cloud';
 const call=(body,requestOrigin=origin)=>downloadClick({request:new Request(origin+'/api/download-click',{method:'POST',headers:{origin:requestOrigin,'content-type':'application/json'},body:JSON.stringify(body)}),env});
 try{
  for(const source of ['home','docs','404','download']){
   const kind=source==='download'?'zip-button':'download-link';
   const r=await call({source,kind});assert.equal(r.status,200);assert.deepEqual(await r.json(),{ok:true});
  }
  assert.equal((await call({source:'home',kind:'download-link'})).status,200);
  assert.equal((await call({source:'home',kind:'github-release'})).status,200);
  assert.equal((await call({source:'private/abc',kind:'download-link'})).status,400);
  assert.equal((await call({source:'home',kind:'download-link',email:'test@example.org'})).status,400);
  assert.equal((await call({source:'home',kind:'download-link'},'https://elsewhere.example')).status,403);
  assert.equal(db.prepare('SELECT sum(clicks) AS n FROM download_button_clicks').get().n,6);
  assert.equal(db.prepare("SELECT clicks FROM download_button_clicks WHERE source='home' AND kind='download-link'").get().clicks,2);
  assert.equal(db.prepare('SELECT count(*) AS n FROM download_counts').get().n,0);
  assert.equal(db.prepare('SELECT count(*) AS n FROM global_daily_quota').get().n,0);
 }finally{db.close()}
});
