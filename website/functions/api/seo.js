// Pages Functions. Global fetch at the Cloudflare edge enforces destination
// restrictions at connection time. Never run this handler via a local fetch proxy.
export const reply=(data,status=200)=>Response.json(data,{status,headers:{'cache-control':'no-store','x-content-type-options':'nosniff'}});
function requireThat(ok,message,status=400){
 if(!ok) throw Object.assign(Error(message),{status});
}
export async function readBody(r,limit){
 const reader=r.body?.getReader();
 requireThat(reader,'Missing content');
 const decoder=new TextDecoder('utf8',{fatal:true});
 let size=0,text='';
 try{
  for(;;){
   const {value,done}=await reader.read();
   if(done)break;
   size+=value.length;
   requireThat(size<=limit,'Size limit exceeded',413);
   text+=decoder.decode(value,{stream:true});
  }
  return {size,text:text+decoder.decode()};
 }finally{reader.cancel().catch(()=>{});}
}
async function digest(value){
 const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value));
 return btoa(String.fromCharCode(...new Uint8Array(bytes)));
}
export async function guard(request,env){
 requireThat(request.method==='POST','POST required',405);
 requireThat(request.headers.get('origin')===new URL(request.url).origin,'Invalid origin',403);
 requireThat(request.headers.get('content-type')?.split(';')[0]==='application/json','JSON required',415);
 requireThat(env.DB&&env.TURNSTILE_SECRET,'Service unavailable',503);
 const now=Date.now(), minute=Math.floor(now/60000);
 const bucket=await digest([env.TURNSTILE_SECRET,minute,request.headers.get('cf-connecting-ip')].join('|'));
 const row=await env.DB.prepare('INSERT INTO request_window VALUES (?,1,?) ON CONFLICT(bucket) DO UPDATE SET hits=hits+1 WHERE hits<40 RETURNING hits').bind(bucket,now+120000).first();
 requireThat(row,'Too many requests. Retry next minute.',429);
 if(row.hits===1)await env.DB.prepare('DELETE FROM request_window WHERE expires<?').bind(now).run();
 try{return JSON.parse((await readBody(request,65536)).text)}catch(e){if(e.status)throw e;throw Object.assign(Error('Invalid JSON'),{status:400})}
}
export async function verify(token,request,env,action){
 requireThat(typeof token==='string'&&token.length>0&&token.length<=2048,'Complete the verification',400);
 const response=await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify',{method:'POST',redirect:'manual',signal:AbortSignal.timeout(5000),body:new URLSearchParams({secret:env.TURNSTILE_SECRET,response:token})});
 const v=await response.json();
 requireThat(response.ok&&v.success&&v.hostname===new URL(request.url).hostname&&v.action===action,'Verification failed',403);
}
export function target(raw,origin){
 requireThat(typeof raw==='string'&&raw.length<=768&&!/[\\%?#@\s]/.test(raw),'Use a public HTTPS URL without credentials, query or encoded characters.');
 let u;
 try{u=new URL(raw,origin)}catch{throw Object.assign(Error('Invalid URL'),{status:400})}
 const h=u.hostname;
 requireThat(u.protocol==='https:'&&!u.port&&!u.username&&!u.password&&(!origin||u.origin===origin)
  &&/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(h)
  &&!/(^|\.)(localhost|internal|local|lan|home|onion|invalid|test|arpa|corp|intranet|localdomain|alt)$/.test(h)
  &&!u.pathname.includes('%')&&u.href.length<=768,'Only public HTTPS websites on the same origin are supported.');
 return u;
}
export function routable(ip){
 if(ip.includes(':'))return /^[23][0-9a-f]{3}:/i.test(ip)&&!/^2(001:(0{0,3}[0-1]?[0-9a-f]{0,2}|db8):|002:|fff:)/i.test(ip);
 const [a,b,c,d]=ip.split('.').map(Number);
 return [a,b,c,d].every(n=>Number.isInteger(n)&&n>=0&&n<256)&&a>0&&a<224&&
 ![10,127].includes(a)&&!(a===100&&b>=64&&b<=127)&&!(a===169&&b===254)&&!(a===172&&b>=16&&b<32)&&
 !(a===192&&(b===168||b===0||b===88&&c===99))&&!(a===198&&(b===18||b===19||b===51&&c===100))&&!(a===203&&b===0&&c===113);
}
async function dnsCheck(host){
 const ips=[];
 for(const type of ['A','AAAA']){
  const r=await fetch('https://cloudflare-dns.com/dns-query?name='+host+'&type='+type,{headers:{accept:'application/dns-json'},redirect:'manual',signal:AbortSignal.timeout(5000)});
  requireThat(r.ok,'DNS check failed',422);
  const data=JSON.parse((await readBody(r,32768)).text);
  requireThat(data.Status===0,'No public DNS result',422);
  for(const a of data.Answer||[])if([1,28].includes(a.type))ips.push(a.data);
 }
 requireThat(ips.length&&ips.every(routable),'Non-public destination',403);
}
// Use the most restrictive matching group. Prefix matching before wildcards
// may skip additional pages. Do not attempt to override a disallow with allow.
export function permitted(text,path){
 let agents=[],directives=false;
 for(const line of text.split(/[\r\n]+/)){
  const rule=line.split('#')[0].trim();
  if(!rule)continue;
  const i=rule.indexOf(':');
  if(i<1)return false;
  const key=rule.slice(0,i).trim().toLowerCase(), value=rule.slice(i+1).trim();
  if(key==='user-agent'){
   if(directives)agents=[];
   agents.push(value.toLowerCase());directives=false;continue;
  }
  if(!['allow','disallow','crawl-delay'].includes(key))continue;
  directives=true;
  if(agents.length&&!agents.some(a=>a==='*'||'call-a-crawl'.includes(a)))continue;
  if(key==='crawl-delay'&&!(Number(value)<=2))return false;
  if(key==='disallow'&&value){
   try{if(path.startsWith(decodeURIComponent(value.split(/[*$]/)[0])))return false}catch{return false}
  }
 }
 return true;
}
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function remote(url,robots=false){
 const r=await fetch(url.href,{redirect:'manual',signal:AbortSignal.timeout(10000),headers:{'user-agent':'Call-a-Crawl/0.9.2 (Webline Cloud; +https://crawl.webline.cloud/)','accept':robots?'text/plain':'text/html'}});
 requireThat(!r.headers.has('cf-mitigated')&&![401,403,407,429].includes(r.status),'Access restricted by website',403);
 requireThat(r.status<300||r.status>=400,'Redirect refused. Enter the final HTTPS address.',422);
 if(robots&&r.status===404)return {text:''};
 requireThat(r.status===200,'Website returned HTTP '+r.status,422);
 requireThat((r.headers.get('content-type')||'').split(';')[0].trim().toLowerCase()===(robots?'text/plain':'text/html'),'Unsupported response format',422);
 const data=await readBody(r,robots?65536:1048576);
 requireThat(!/captcha-delivery|<title[^>]*>\s*(just a moment|access denied|verify you are human|attention required)|cf-chl-|challenge-platform/i.test(data.text),'Website challenge detected',403);
 return {...data,headers:r.headers,status:r.status};
}
export async function scan(request,env){
 requireThat(env.PUBLIC_SCAN_ENABLED==='true','Live scanning is paused. Paste HTML for a local report.',503);
 const input=await guard(request,env);
 let state;
 if(input.cursor){
  requireThat(typeof input.cursor==='string','Invalid cursor');
  const row=await env.DB.prepare('DELETE FROM scan_cursor WHERE digest=? AND ready<=? AND expires>? RETURNING ready').bind(await digest(input.cursor),Date.now(),Date.now()).first();
  requireThat(row,'Expired or already used scan step',409);
  state=JSON.parse(input.cursor);
  state.limit=Math.min(state.limit,25); // Also cap cursors issued before the limit changed.
 }else{
  const u=target(input.url);
  requireThat(['seo','crawl'].includes(input.mode),'Invalid mode');
  // Saved examples can never initiate network activity or reserve a scan.
  if(['isitfree.webline.cloud','webline.cloud','whoisnavneet.com','example.com'].includes(u.hostname)){
   const saved=new URL('/reports/'+u.hostname+'.json',request.url);
   const response=await env.ASSETS.fetch(new Request(saved.href));
   requireThat(response.ok,'Example report unavailable. No scan was used.',503);
   const report=await response.json();
   requireThat(report.host===u.hostname&&report.pages?.length,'Saved report unavailable',503);
   const pages=input.mode==='crawl'?report.pages.slice(0,25):report.pages.filter(m=>new URL(m.url).pathname===u.pathname).slice(0,1);
   requireThat(pages.length,'Page absent from the saved report. Choose the homepage. No scan was used.',404);
   return {saved:true,savedAt:report.savedAt,pages,page:pages[0],count:pages.length,cursor:null};
  }
  await verify(input.token,request,env,'scan');
  const day=new Date().toISOString().slice(0,10);
  const slot=await env.DB.prepare('INSERT INTO global_daily_quota(day,used) VALUES (?,1) ON CONFLICT(day) DO UPDATE SET used=used+1 WHERE used<5 RETURNING used').bind(day).first();
  requireThat(slot,'All five daily scans have been used. Try again at 00:00 UTC.',429);
  await env.DB.prepare('DELETE FROM scan_cursor WHERE expires<=?').bind(Date.now()).run();
  state={origin:u.origin,queue:[[u.pathname,0]],index:0,limit:input.mode==='seo'?1:25,remaining:5-slot.used,nonce:crypto.randomUUID(),day};
 }
 requireThat(state.index<state.limit&&state.day===new Date().toISOString().slice(0,10),'Scan ended',409);
 const [path,depth]=state.queue[state.index++];
 const u=target(state.origin+path,state.origin);
 await dnsCheck(u.hostname);
 const rules=await remote(new URL('/robots.txt',u),true);
 let page={url:u.href};
 if(!permitted(rules.text,path)) page.error='Restricted by robots.txt';
 else{
  await pause(2000);
  const start=Date.now();
  try{
   const result=await remote(u);
   page=await inspect(u,result,Date.now()-start,href=>{
    if(depth>=3||state.queue.length>=state.limit||!href)return;
    try{
     const link=target(new URL(href.split('#')[0],u).href,u.origin);
     if(!state.queue.some(([p])=>p===link.pathname))state.queue.push([link.pathname,depth+1]);
    }catch{}
   });
  }catch(e){if(!e.status||e.status===403)throw e;page.error=e.message}
 }
 let cursor=null;
 if(state.index<state.queue.length&&state.index<state.limit){
  cursor=JSON.stringify(state);
  await env.DB.prepare('INSERT INTO scan_cursor VALUES (?,?,?)').bind(await digest(cursor),Date.now()+2000,Date.now()+300000).run();
 }
 return {page,cursor,remaining:state.remaining,count:state.index};
}
export function failure(e){return e.status?reply({error:e.message},e.status):reply({error:'Unable to complete this request safely.'},503)}
export async function onRequestPost({request,env,waitUntil}){
 let result,outcome;
 try{
  const data=await scan(request,env);
  result=reply(data);
  outcome=data.saved?null:data.page.error?'skipped':data.page.status===200?'analyzed':'unavailable';
 }catch(e){
  result=failure(e);
  if(result.status>=500||result.status===422)outcome='failed_'+result.status;
 }
 // Count outcomes only. Never record target URLs, identities or page contents.
 if(outcome&&env.DB&&waitUntil){
  const day=new Date().toISOString().slice(0,10);
  waitUntil(env.DB.prepare('INSERT INTO scan_logs VALUES (?,?,1) ON CONFLICT(day,outcome) DO UPDATE SET total=total+1').bind(day,outcome).run().catch(()=>{}));
 }
 return result;
}
async function inspect(u,{headers,text,size,status},ms,enqueue){
 const m={url:u.href,status,size,ms,title:'',meta:Object.create(null),canonical:'',lang:'',headings:[0,0,0],skipped:false,words:0,images:0,missing:0,internal:0,external:0,structured:0,invalid:0,robots:headers.get('x-robots-tag')||'',security:{}};
 for(const k of ['content-security-policy','strict-transport-security','x-content-type-options','referrer-policy','permissions-policy'])m.security[k]=headers.has(k);
 let prev=0,block='',base=false,ignore=0;
 const parser=new HTMLRewriter()
  .on('title',{text(t){m.title=(m.title+t.text).slice(0,512)}})
  .on('html',{element(e){m.lang=e.getAttribute('lang')||''}})
  .on('base[href]',{element(){base=true}})
  .on('meta',{element(e){const k=(e.getAttribute('name')||e.getAttribute('property')||'').toLowerCase();if(/^(description|robots|googlebot|viewport|og:title|og:description|twitter:card)$/.test(k))m.meta[k]=(e.getAttribute('content')||'').slice(0,768)}})
  .on('link[rel="canonical"]',{element(e){m.canonical=(e.getAttribute('href')||'').slice(0,768)}})
  .on('h1,h2,h3',{element(e){const n=Number(e.tagName[1]);m.headings[n-1]++;if(n>prev+1)m.skipped=true;prev=n}})
  .on('script,style,noscript,template',{element(e){ignore++;e.onEndTag(()=>{ignore--})}})
  .on('body',{text(t){if(!ignore)m.words+=(t.text.match(/\S+/g)||[]).length}})
  .on('img',{element(e){m.images++;if(!e.hasAttribute('alt'))m.missing++}})
  .on('a[href]',{element(e){if(base)return;const href=e.getAttribute('href');try{const link=new URL(href,u);if(link.origin===u.origin){m.internal++;enqueue(href)}else if(/^https?:$/.test(link.protocol))m.external++}catch{}}})
  .on('script[type="application/ld+json"]',{element(e){block='';e.onEndTag(()=>{m.structured++;try{const j=JSON.parse(block);if(!j||typeof j!=='object')m.invalid++}catch{m.invalid++}})},text(t){block+=t.text}});
 await parser.transform(new Response(text,{headers:{'content-type':'text/html;charset=utf-8'}})).arrayBuffer();
 if(base)m.internal=m.external=null;
 return m;
}
