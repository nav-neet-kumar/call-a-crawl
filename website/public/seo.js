function localPage(raw,url){
 if(new Blob([raw]).size>1048576)throw Error('Paste up to 1 MiB of HTML.');
 const t=document.createElement('template');
 t.innerHTML=raw;
 const d=t.content,all=q=>[...d.querySelectorAll(q)];
 const meta=Object.create(null);
 for(const m of all('meta'))meta[(m.name||m.getAttribute('property')||'').toLowerCase()]=m.content;
 const structured=all('script[type="application/ld+json"]');
 let invalid=0,prev=0,skipped=false,internal=0,external=0;
 for(const item of structured)try{const j=JSON.parse(item.textContent);if(!j||typeof j!=='object')invalid++}catch{invalid++}
 for(const h of all('h1,h2,h3')){const level=Number(h.tagName[1]);if(level>prev+1)skipped=true;prev=level}
 for(const a of all('a[href]'))try{
  const u=new URL(a.getAttribute('href'),url);
  if(u.origin===new URL(url).origin)internal++;else if(/^https?:$/.test(u.protocol))external++;
 }catch{}
 const title=d.querySelector('title')?.textContent||'';
 for(const node of all('style,script,noscript,title,template'))node.remove();
 const lang=raw.match(/<html\b[^>]*\blang\s*=\s*["']?([\w-]+)/i)?.[1];
 return {url:url||'Pasted HTML',size:new Blob([raw]).size,title,lang,meta,canonical:d.querySelector('link[rel=canonical]')?.getAttribute('href'),headings:[1,2,3].map(i=>all('h'+i).length),skipped,images:all('img').length,missing:all('img:not([alt])').length,words:(d.textContent.match(/\S+/g)||[]).length,structured:structured.length,invalid,internal:url?internal:null,external:url?external:null};
}
function node(parent,tag,text,cls){
 const n=document.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;parent.append(n);return n;
}
function show(m){
 if(!el('report').children.length){
  const credit=node(el('report'),'p',null,'report-credit');
  node(credit,'strong','Call-a-Crawl by Webline Cloud');
  node(credit,'br');
  node(credit,'a','Created by Navneet Kumar (whoisnavneet.com)').href='https://whoisnavneet.com/';
 }
 const panel=node(el('report'),'section',null,'panel');
 node(panel,'h2',m.url);
 if(m.error){node(panel,'p',m.error,'issue');return}
 // HTMLRewriter emits escaped text. Decode entities without inserting markup.
 if(m.status){
  const decode=s=>{const box=document.createElement('textarea');box.innerHTML=s.replaceAll('<','&lt;');return box.value};
  m.title=decode(m.title);
  for(const key of Object.keys(m.meta))m.meta[key]=decode(m.meta[key]);
 }
 const meta=m.meta, directives=[m.robots,meta.robots,meta.googlebot].filter(Boolean).join(', ');
 const categories={},issues=[];
 function check(group,pass,action,priority=2){
  if(pass==null)return;
  (categories[group]??=[]).push(!!pass);
  if(!pass)issues.push({action,priority});
 }
 check('Metadata',m.title.trim(),'Write a unique title.',1);
 check('Metadata',meta.description?.trim()||false,'Summarize the page in a meta description.');
 check('Metadata',!!m.canonical,'Declare a canonical URL.');
 check('Content',m.headings[0]===1,'Use one descriptive H1.',1);
 check('Content',!m.skipped,'Avoid skipping heading levels.');
 check('Content',m.images?m.missing===0:null,'Provide alt attributes for images.');
 check('Technical',!!meta.viewport,'Add a mobile viewport.');
 check('Technical',!!m.lang,'Declare the document language.');
 check('Technical',m.status?m.url.startsWith('https:'):null,'Use HTTPS.',1);
 check('Indexing',!/noindex|\bnone\b/i.test(directives),'Review indexing restrictions before publishing.',1);
 check('Social',!!(meta['og:title']&&meta['og:description']),'Add Open Graph title and description.',3);
 check('Social',!!meta['twitter:card'],'Set a Twitter card type.',3);
 check('Structured data',m.structured?!m.invalid:null,'Fix JSON-LD syntax.');
 const score=a=>Math.round(100*a.filter(Boolean).length/a.length);
 node(panel,'h3',score(Object.values(categories).flat())+' / 100 · '+issues.length+(issues.length===1?' recommendation':' recommendations'));
 const grid=node(panel,'div',null,'grid');
 for(const [label,checks] of Object.entries(categories)){
  const box=node(grid,'div',label+' · '+score(checks)+'%','meter');
  const bar=node(box,'progress');bar.max=100;bar.value=score(checks);bar.setAttribute('aria-label',label);
 }
 const list=node(panel,'ol');
 for(const i of issues.sort((a,b)=>a.priority-b.priority))node(list,'li',['','High','Medium','Low'][i.priority]+' · '+i.action);
 const dl=node(panel,'dl');
 const facts={'Title':m.title,'Description':meta.description,'Canonical':m.canonical,'H1 / H2 / H3':m.headings.join(' / '),'Approx. words':m.words,'Language':m.lang,'Robots directives':directives||'None detected','HTTP status':m.status,'Fetch time (ms)':m.ms,'HTML bytes':m.size,'Internal / external links':m.internal==null?null:m.internal+' / '+m.external,'Images / missing alt':m.images+' / '+m.missing,'JSON-LD':m.structured+' blocks, '+m.invalid+' invalid','Open Graph':meta['og:title'],'Twitter card':meta['twitter:card'],'Security headers':m.security?Object.entries(m.security).map(([k,v])=>k+' '+(v?'present':'absent')).join(', '):null};
 for(const [k,v] of Object.entries(facts)){node(dl,'dt',k);node(dl,'dd',v===null?'Unavailable':v||v===0?v:m.status?'Not found': 'Not detected or unavailable')}
 node(panel,'small','Score uses applicable checks only. Link counts do not verify destinations. JSON-LD checks syntax only.');
}
el('scan').onsubmit=async e=>{
 e.preventDefault();
 const mode=e.submitter.value,url=el('url').value.trim(),raw=el('html').value;
 const notice=el('notice'),out=el('report');
 out.replaceChildren();notice.textContent='';
 const buttons=el('scan').querySelectorAll('button');
 buttons.forEach(b=>b.disabled=true);
 try{
  if(raw.trim()){
   if(mode==='crawl')throw Error('Pasted HTML supports one page. Choose Analyze SEO.');
   show(localPage(raw,url));notice.textContent='Local analysis complete. No HTML uploaded.';
  }else{
   if(!url)throw Error('Enter a public HTTPS URL or paste HTML.');
   if(!(await statusInfo()).online)throw Error('Live scans are paused. Paste page HTML below for a local SEO report.');
   notice.textContent='Complete the verification to begin.';
   let input={mode,url,token:await verification('scan')};
   notice.textContent='Checking the website and robots.txt…';
   do{
    const data=await post('seo',input);
    show(data.page);
    el('status').textContent=data.remaining+' of 5 shared starts left today.';
    notice.textContent=data.count+(data.count===1?' page processed · ':' pages processed · ')+data.remaining+' shared starts left today';
    if(!data.cursor)break;
    input={cursor:data.cursor};
    await new Promise(r=>setTimeout(r,2200));
   }while(true);
  }
 }catch(err){notice.textContent=err.message}
 finally{
  if(out.children.length){
   const row=node(out,'div',null,'row');
   node(row,'button','Print / Save PDF').onclick=()=>print();
   node(row,'button','Copy report').onclick=async e=>{try{await navigator.clipboard.writeText(out.innerText);e.target.textContent='Copied'}catch{e.target.textContent='Select report text to copy'}};
   out.scrollIntoView();
  }
  buttons.forEach(b=>b.disabled=false);
 }
};
