const reply=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
const agent='Call-a-Crawl/0.9 (+https://crawl.webline.cloud)';
async function read(response,limit){
 const reader=response.body.getReader();let size=0;const decoder=new TextDecoder();let text='';
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>limit)throw Error('Response exceeds size limit');text+=decoder.decode(value,{stream:true});}return {text:text+decoder.decode(),size};}finally{await reader.cancel();}
}
export async function onRequestPost({request,env}){
 // Preview only: explicit operator-controlled hosts; never enable arbitrary public targets without verified egress protection.
 if(env.SEO_PREVIEW_ENABLED!=='true'||!env.SEO_ALLOWED_HOSTS)return reply({error:'Live analysis is not enabled yet.'},503);
 if(request.headers.get('Origin')!==new URL(request.url).origin)return reply({error:'Invalid origin'},403);
 if(!env.TURNSTILE_SECRET)return reply({error:'Verification unavailable'},503);
 try{
 const raw=await read(request,4096);const input=JSON.parse(raw.text);if(typeof input.token!=='string'||input.token.length>2048)return reply({error:'Verification required'},400);
 const verification=await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify',{method:'POST',body:new URLSearchParams({secret:env.TURNSTILE_SECRET,response:input.token}),signal:AbortSignal.timeout(5000)});const verified=await verification.json();if(!verified.success||verified.hostname!==new URL(request.url).hostname)return reply({error:'Verification failed'},403);
 const mode=input.mode||'seo';
 if(!['seo','crawl'].includes(mode))return reply({error:'Invalid mode'},400);
 const url=new URL(input.url);
 const hosts=env.SEO_ALLOWED_HOSTS.split(',').map(s=>s.trim().toLowerCase());
 if(url.protocol!=='https:'||url.username||url.password||url.port||!hosts.includes(url.hostname)||!/^([a-z0-9-]+\.)+[a-z]{2,}$/i.test(url.hostname))return reply({error:'Target is not approved for preview.'},400);
 if(url.pathname!=='/'||url.search)return reply({error:'Preview supports approved homepages only.'},400);
 url.hash='';
 // Atomically reserve one global request after validation.
 if(!env.DB)return reply({error:'Quota unavailable'},503);
 const day=new Date().toISOString().slice(0,10);
 const reservation=await env.DB.prepare('INSERT INTO global_daily_quota(day,used) VALUES (?,1) ON CONFLICT(day) DO UPDATE SET used=used+1 WHERE used<5 RETURNING used').bind(day).first();
 if(!reservation)return reply({error:'Daily global quota exhausted',remaining:0},429);
 const signal=AbortSignal.timeout(10000);
 const get=u=>fetch(u,{redirect:'manual',signal,headers:{'User-Agent':agent,'Accept':'text/html,text/plain'}});
 const robots=await get(new URL('/robots.txt',url));
 if(robots.status!==404){
 if(!robots.ok)return reply({error:'Cannot verify robots.txt permissions.'},403);
 const rules=(await read(robots,65536)).text;
 // Conservative preview: refuse any nonempty Disallow, including other agent groups.
 if(/^\s*disallow\s*:\s*[^#\s]/im.test(rules))return reply({error:'Robots restrictions detected; preview will not fetch this page.'},403);
 }
 
 const queue=[url.href],seen=new Set(queue),pages=[];
 while(queue.length&&pages.length<50&&!signal.aborted){
 const target=new URL(queue.shift());
 try{
 const result=await inspect(target);
 pages.push(result);
 }catch{pages.push({url:target.href,error:'Page unavailable or restricted'});}
 }
 return reply({mode,remaining:5-reservation.used,pages,scanned:pages.length,partial:queue.length>0});
 async function inspect(url){
 const start=Date.now();const page=await get(url);
 const elapsed=Date.now()-start;
 if(!page.ok)throw Error('HTTP '+page.status);
 if(!/^text\/html\b/i.test(page.headers.get('content-type')||''))throw Error('Not HTML');
 const {text,size}=await read(page,1048576);
 if(page.headers.get('cf-mitigated')==='challenge')throw Error('Restricted');
 const meta={};let title='',h1=0,links=0,images=0,missingAlt=0,lang='',canonical='',structured=0;
 const parser=new HTMLRewriter()
 .on('title',{text(t){title+=t.text;}})
 .on('html',{element(e){lang=e.getAttribute('lang')||'';}})
 .on('meta',{element(e){const k=e.getAttribute('name')||e.getAttribute('property');if(k)meta[k.toLowerCase()]=e.getAttribute('content')||'';}})
 .on('link[rel="canonical"]',{element(e){canonical=e.getAttribute('href')||'';}})
 .on('h1',{element(){h1++;}})
 .on('a[href]',{element(e){links++;try{const next=new URL(e.getAttribute('href'),url);next.hash='';if(next.origin===url.origin&&!next.username&&!next.password&&!next.search&&!seen.has(next.href)&&seen.size<50){seen.add(next.href);queue.push(next.href);}}catch{}}})
 .on('img',{element(e){images++;if(!e.hasAttribute('alt'))missingAlt++;}})
 .on('script[type="application/ld+json"]',{element(){structured++;}});
 await parser.transform(new Response(text,{headers:{'Content-Type':'text/html; charset=utf-8'}})).text();
 const checks=[];const add=(name,pass,detail)=>checks.push({name,pass,detail});
 add('Page title',!!title.trim(),title.trim()||'Add a descriptive title.');
 add('Meta description',!!meta.description,meta.description||'Add a unique description.');
 add('Main heading',h1===1,h1+' H1 headings; prefer one clear main heading.');
 add('Language',!!lang,lang||'Declare document language.');
 add('Canonical',!!canonical,canonical||'Consider a canonical URL.');
 add('Mobile viewport',!!meta.viewport,meta.viewport||'Add a responsive viewport.');
 add('Image alt attributes',missingAlt===0,missingAlt+' of '+images+' images lack alt attributes.');
 add('Indexability directive',!/noindex|\bnone\b/i.test((meta.robots||'')+' '+(meta.googlebot||'')+' '+(page.headers.get('x-robots-tag')||'')),'Check whether indexing restrictions are intentional.');
 add('Social metadata',!!meta['og:title']&&!!meta['og:description'],'Open Graph title and description.');
 const score=Math.round(100*checks.filter(c=>c.pass).length/checks.length);
 return {url:url.href,score,metrics:{'HTTP status':page.status,'Response headers time (ms)':elapsed,'HTML bytes':size,'Links':links,'JSON-LD blocks':structured},checks};
 }
 }catch{return reply({error:'Unable to analyze this page within preview limits.'},422);}
}
