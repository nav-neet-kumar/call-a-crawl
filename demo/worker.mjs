const pages = [
  {
    "url": "https://isitfree.webline.cloud/",
    "status": 200,
    "ms": 310,
    "size": 119990,
    "title": "IsItFree? — Software License Directory ",
    "words": 525,
    "internal": 21,
    "external": 4,
    "images": 2,
    "missing": 0
  },
  {
    "url": "https://isitfree.webline.cloud/extensions/",
    "status": 200,
    "ms": 201,
    "size": 75976,
    "title": "File Extension Explorer — Identify File Types & Find Apps | IsItFree?",
    "words": 464,
    "internal": 21,
    "external": 3,
    "images": 1,
    "missing": 0
  },
  {
    "url": "https://isitfree.webline.cloud/licenses/",
    "status": 200,
    "ms": 260,
    "size": 70202,
    "title": "License Comparator — Compare MIT, Apache, GPL, AGPL & BSD | IsItFree?",
    "words": 1095,
    "internal": 21,
    "external": 10,
    "images": 1,
    "missing": 0
  },
  {
    "url": "https://isitfree.webline.cloud/ports/",
    "status": 200,
    "ms": 197,
    "size": 48459,
    "title": "Port Finder — Common Network Ports & Applications | IsItFree?",
    "words": 418,
    "internal": 21,
    "external": 5,
    "images": 1,
    "missing": 0
  },
  {
    "url": "https://isitfree.webline.cloud/viewer/",
    "status": 200,
    "ms": 188,
    "size": 39626,
    "title": "Web Viewer | IsItFree?",
    "words": 216,
    "internal": 20,
    "external": 5,
    "images": 1,
    "missing": 0
  }
]
const site='https://crawl.webline.cloud', demo='https://demo.crawl.webline.cloud'
const escape=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
function page(title,body,status=200,script=''){
 const nonce=crypto.randomUUID()
 return new Response(`<!doctype html><html lang=en><meta charset=utf-8><meta name=viewport content="width=device-width, initial-scale=1"><title>${title} · Call-a-Crawl</title>
<style>
*{box-sizing:border-box}body{background:#091322;color:#edf4ff;font:16px/1.55 system-ui;margin:auto;padding:4vw;max-width:1120px}header,.row{display:flex;align-items:center;justify-content:space-between;gap:14px;flex-wrap:wrap}header{padding-bottom:20px;border-bottom:1px solid #304057}small,label,summary,a{color:#66e4cb}h1{font-size:clamp(28px,5vw,48px);letter-spacing:-.04em;line-height:1.1;margin:32px 0 14px}p,td{color:#b8cae1}form,section,details,article{background:#101f34;padding:20px;border:1px solid #2a405e;border-radius:14px;margin:14px 0;overflow:auto}article{flex:1;min-width:145px}b{display:block;font-size:28px}form{max-width:660px}input,textarea,button,.btn{font:inherit;padding:11px 15px;border:1px solid #435977;background:#081729;color:white;border-radius:8px}input,textarea{width:100%;margin:5px 0 14px}button,.btn{display:inline-block;background:#62e2c5;color:#062431;font-weight:650;cursor:pointer;text-decoration:none}summary{cursor:pointer}table{border-collapse:collapse;width:100%;white-space:nowrap}td,th{text-align:left;padding:12px;border-bottom:1px solid #304057}progress{accent-color:#62e2c5;width:100%}section{overflow-wrap:anywhere}
</style><header><strong>Call-a-Crawl <small> / Webline Cloud</small></strong><a href="${site}/download/">Download desktop app ↓</a></header>
<main><h1>${title}</h1>${body}</main><script nonce="${nonce}">${script}</script></html>`,{status,headers:{'Content-Type':'text/html;charset=utf-8','Cache-Control':'private,no-store','X-Robots-Tag':'noindex,nofollow','Referrer-Policy':'same-origin','Content-Security-Policy':`default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'`}})
}
const form=()=>page('Request demo access',`<p>Explore a saved IsItFree audit in a read-only workspace. Each request is reviewed manually.</p>
<a href="${demo}/">Already approved? Sign in with an email code →</a>
<form method=post>
<label>Full name<input name=name autocomplete=name required maxlength=80></label>
<label>Work or personal email<input name=email type=email autocomplete=email required maxlength=254></label>
<label>Company (optional)<input name=company autocomplete=organization maxlength=100></label>
<label>What would you like to evaluate?<textarea name=purpose required maxlength=500 rows=3></textarea></label>
<p>Webline Cloud stores these details for manual review. Approved email addresses stay on the access list until revoked. Do not include confidential information.</p>
<button>Request demo access →</button></form>`)
async function submit(req,db){
 const bad=()=>page('Check your request','<a href="/request-demo">Return to the form</a>',400)
 if(req.headers.get('origin')!==site||!req.headers.get('content-type')?.startsWith('application/x-www-form-urlencoded')||!(Number(req.headers.get('content-length'))>0&&Number(req.headers.get('content-length'))<=10000))return bad()
 const data=new URLSearchParams(await req.text())
 const [name,email,company,purpose]=['name','email','company','purpose'].map(k=>(data.get(k)||'').trim())
 if(!name||!purpose||name.length>80||company.length>100||purpose.length>500||email.length>254||!/^[-a-z0-9._+%]+@[a-z0-9.-]+\.[a-z]{2,63}$/i.test(email))return bad()
 const hour=Math.floor(Date.now()/3600000)
 const bucket=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(hour+':'+req.headers.get('cf-connecting-ip')))
 const [,limit]=await db.batch([db.prepare('DELETE FROM attempts WHERE expires<=unixepoch()'),db.prepare('INSERT INTO attempts VALUES (?,1,?) ON CONFLICT(bucket) DO UPDATE SET hits=hits+1 RETURNING hits').bind(Array.from(new Uint8Array(bucket)).join('-'),(hour+1)*3600)])
 if(limit.results[0].hits>5)return page('Please try again later','Hourly request limit reached.',429)
 await db.prepare('INSERT OR IGNORE INTO requests(email,name,company,purpose) VALUES(?,?,?,?)').bind(email.toLowerCase(),name,company,purpose).run()
 return page('Request received',`<p>Access requires manual approval. Once approved, use the same address to sign in for 30 minutes.</p><a href="${site}/">Return to Call-a-Crawl</a>`)
}
async function identity(req,env){
 const token=req.headers.get('cf-access-jwt-assertion')
 if(!token)return null
 const [head,payload,sig,extra]=token.split('.')
 const decode=s=>Uint8Array.from(atob(s.replaceAll('-','+').replaceAll('_','/')),c=>c.charCodeAt(0))
 const parse=s=>JSON.parse(new TextDecoder().decode(decode(s)))
 const h=parse(head),p=parse(payload),now=Date.now()/1000
 if(extra!==undefined||h.alg!=='RS256'||p.iss!==env.ISSUER||!Array.isArray(p.aud)||!p.aud.includes(env.AUD)||!(p.exp>now)||p.nbf>now||!p.email||p.type!=='app')return null
 const {keys}=await (await fetch(env.ISSUER+'/cdn-cgi/access/certs')).json()
 const key=await crypto.subtle.importKey('jwk',keys.find(k=>k.kid===h.kid),{name:'RSASSA-PKCS1-v1_5',hash:'SHA-256'},false,['verify'])
 return await crypto.subtle.verify('RSASSA-PKCS1-v1_5',key,decode(sig),new TextEncoder().encode(head+'.'+payload))?p.email.toLowerCase():null
}
function dashboard(owner){
 return page('isitfree.webline.cloud',`<div class=row><small>READ ONLY · 18 DEC 2026 · SAVED AUDIT</small>${owner?'<a href="/review">Review requests</a>':''}<a href="/cdn-cgi/access/logout">Sign out</a></div>
<div class=row>${[['2,000','Pages evaluated'],['68 / 100','Technical health'],['4,077','SEO & link findings'],['5m 42s','Crawl duration']].map(([n,l])=>'<article><b>'+n+'</b>'+l+'</article>').join('')}</div>
<details open><summary>Audit priorities</summary><p>1,997 of 1,998 image records flagged for missing alt text. Check which images convey meaning before writing descriptions.</p><progress max=1998 value=1997></progress><p>1,959 potential orphan pages. Check internal navigation and crawl scope before treating these as confirmed orphans.</p><progress max=2000 value=1959></progress></details>
<details><summary>Link graph & asset totals</summary><p>31,964 internal edges · 0.8% density · 0 broken targets</p><p>3,997 scripts · 3,998 stylesheets · 1,998 images</p></details>
<a href="${site}/isitfree-audit-summary.csv">Download audit summary ↓</a>
<h2>Page inspector</h2><p>Separate five-page online crawl. Select a path to inspect its saved details.</p>
<input type=search id=search aria-label="Filter pages" placeholder="Search by path or title">
<section><table><thead><tr><th>Path</th><th>HTTP</th><th>Time</th><th>Size</th><th>Words</th></tr></thead><tbody>${pages.map(p=>`<tr><td><details><summary>${new URL(p.url).pathname}</summary>${escape(p.title)}<br>${p.internal} internal links · ${p.external} external links<br>${p.images} images · ${p.missing} missing alt flags</details></td><td>${p.status}</td><td>${p.ms} ms</td><td>${p.size} B</td><td>${p.words}</td></tr>`).join('')}</tbody></table><p id=empty hidden>No matching pages</p></section>`,200,`document.querySelector('#search').oninput=e=>{for(const row of document.querySelectorAll('tbody tr'))row.hidden=!row.cells[0].textContent.toLowerCase().includes(e.target.value.trim().toLowerCase());document.querySelector('#empty').hidden=!!document.querySelector('tbody tr:not([hidden])')}`)
}
export default {async fetch(req,env,ctx){
 const {origin,pathname}=new URL(req.url)
 if(origin===site&&pathname==='/'){
  ctx.passThroughOnException()
  const response=await fetch(req)
  if(req.method!=='GET'||response.status!==200||!response.headers.get('content-type')?.includes('text/html'))return response
  let added=false
  return new HTMLRewriter().on('a[href="/get-started/"]',{element(el){
   if(added)return
   added=true
   el.after('<a href="/request-demo">Request demo access</a>',{html:true})
  }}).transform(response)
 }
 if(origin===site&&pathname==='/request-demo'){
  if(req.method==='GET')return form()
  if(req.method==='POST')return submit(req,env.DB)
 }
 if(origin!==demo||req.method!=='GET')return new Response('Not found',{status:404})
 const email=await identity(req,env).catch(()=>null)
 if(!email)return new Response('Access denied',{status:403})
 const owner=email===env.OWNER
 if(pathname==='/')return dashboard(owner)
 if(pathname==='/review'&&owner){
  const {results}=await env.DB.prepare("SELECT name,email,company,purpose,datetime(submitted,'unixepoch') AS submitted FROM requests ORDER BY submitted DESC LIMIT 100").all()
  return page('Demo requests','<a href="/">Back to demo</a><p>Latest 100 submissions, including previously reviewed requests. Manage approved email addresses in Cloudflare Access → Call-a-Crawl Demo → Manually approved emails.</p>'+ (results.map(r=>`<section><strong>${escape(r.name)} · ${escape(r.company)}</strong><p>${escape(r.email)}</p>${escape(r.purpose)}<br><small>${r.submitted} UTC</small></section>`).join('')||'No requests yet.'))
 }
 return new Response('Not found',{status:404})
}}
