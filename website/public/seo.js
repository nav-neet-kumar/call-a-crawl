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
 const base=d.querySelector('base[href]')?.getAttribute('href');
 let linkBase=url;
 if(base)try{linkBase=new URL(base,url||undefined).href}catch{linkBase=null}
 for(const a of all('a[href]'))try{
  const u=new URL(a.getAttribute('href'),linkBase);
  if(u.origin===new URL(url).origin)internal++;else if(/^https?:$/.test(u.protocol))external++;
 }catch{}
 const title=d.querySelector('title')?.textContent||'';
 for(const node of all('style,script,noscript,title,template'))node.remove();
 for(const block of all('p,div,li,section,h1,h2,h3,h4,h5,h6,br,td,th,article'))block.after(' ');
 const lang=raw.match(/<html\b[^>]*\blang\s*=\s*["']?([\w-]+)/i)?.[1];
 return {url:url||'Pasted HTML',size:new Blob([raw]).size,title,lang,meta,canonical:d.querySelector('link[rel=canonical]')?.getAttribute('href'),headings:[1,2,3].map(i=>all('h'+i).length),skipped,images:all('img').length,missing:all('img:not([alt])').length,words:(d.textContent.match(/\S+/g)||[]).length,structured:structured.length,invalid,internal:url&&linkBase?internal:null,external:url&&linkBase?external:null};
}
function node(parent,tag,text,cls){
 const n=document.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;parent.append(n);return n;
}
const percentage=values=>Math.round(100*values.filter(Boolean).length/values.length);
const rating=n=>n==null?'Unrated':n>=90?'Excellent':n>=75?'Good':n>=50?'Needs work':'Poor';
const tone=n=>n==null?'neutral':n>=75?'positive':n>=50?'caution':'negative';
const severity=['','High','Medium','Low'];
function audit(m,mode){
 const issues=[],categories={};
 if(m.error)return {m,score:null,issues,categories};
 if(m.status){
  // Text supplied by HTMLRewriter can contain character references.
  const decode=s=>{const box=document.createElement('textarea');box.innerHTML=s.replaceAll('<','&lt;');return box.value};
  m.title=decode(m.title);
  for(const key of Object.keys(m.meta))m.meta[key]=decode(m.meta[key]);
 }
 const meta=m.meta, directives=[m.robots,meta.robots,meta.googlebot].filter(Boolean).join(', ');
 function check(group,pass,diagnosis,action,priority=2){
  if(pass==null)return;
  (categories[group]??=[]).push(!!pass);
  if(!pass)issues.push({group,action:mode==='crawl'?action:diagnosis,priority,url:m.url});
 }
 check('Metadata',m.title.trim(),'Page title missing.','Write a descriptive page title.',1);
 check('Metadata',!!meta.description?.trim(),'Meta description missing.','Summarize this page in a meta description.');
 check('Metadata',!!m.canonical,'Canonical URL missing.','Declare a canonical URL.');
 if(m.canonical&&(/^https?:/i.test(m.canonical)||/^https?:/i.test(m.url))){
  let valid=false;
  try{const u=new URL(m.canonical,/^https?:/.test(m.url)?m.url:undefined);valid=['http:','https:'].includes(u.protocol)&&!u.username&&!u.password&&!u.hash}catch{}
  check('Metadata',valid,'Invalid canonical URL.','Use a valid HTTP or HTTPS canonical without a fragment or credentials.',1);
 }
 check('Content',m.headings[0]===1,m.headings[0]?'Multiple H1 headings ('+m.headings[0]+').':'H1 heading missing.','Use one descriptive H1. Found '+m.headings[0]+'.',1);
 check('Content',!m.skipped,'Heading level skipped.','Avoid skipping heading levels.');
 check('Content',m.images?m.missing===0:null,'Missing alt text on '+m.missing+' of '+m.images+(m.images===1?' image.':' images.'),'Provide alt attributes for images. Missing on '+m.missing+' of '+m.images+'.');
 check('Technical',!!meta.viewport,'Mobile viewport missing.','Add a mobile viewport.');
 check('Technical',!!m.lang,'Document language missing.','Declare the document language.');
 check('Technical',m.status?m.url.startsWith('https:'):null,'Page served over HTTP.','Use HTTPS.',1);
 check('Indexing',!/noindex|\bnone\b/i.test(directives),'Indexing restricted by a robots directive.','Confirm that blocking indexing is intentional.',1);
 check('Social',!!(meta['og:title']&&meta['og:description']),'Missing Open Graph '+[!meta['og:title']&&'title',!meta['og:description']&&'description'].filter(Boolean).join(' and ')+'.','Add an Open Graph title and description.',3);
 check('Social',!!meta['twitter:card'],'Twitter card type missing.','Set a Twitter card type.',3);
 check('Structured data',m.structured?!m.invalid:null,'Invalid JSON-LD blocks: '+m.invalid+'.','Correct the JSON-LD syntax in '+m.invalid+' blocks.');
 const values=Object.values(categories).flat();
 return {m,score:percentage(values),issues,categories,directives,total:values.length,passed:values.filter(Boolean).length};
}

function action(parent,text,fn,cls){
 const b=node(parent,'button',text,cls);b.type='button';b.onclick=fn;return b;
}
function scoreGauge(parent,n){
 const wrap=node(parent,'div',null,'gauge '+tone(n));
 const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
 svg.setAttribute('viewBox','0 0 120 120');svg.setAttribute('aria-hidden','true');
 for(const fill of [100,n??0]){
  const circle=document.createElementNS(svg.namespaceURI,'circle');
  for(const [k,v] of Object.entries({cx:60,cy:60,r:53,pathLength:100,'stroke-dasharray':fill+' 100'}))circle.setAttribute(k,String(v));
  svg.append(circle);
 }
 wrap.append(svg);
 const label=node(wrap,'div');node(label,'strong',n??'–');node(label,'small','out of 100');
}
function categories(parent,items){
 const box=node(parent,'section',null,'breakdown');
 node(box,'h3','Category scores');
 for(const [name,checks] of Object.entries(items)){
  const value=percentage(checks),row=node(box,'div',null,'bar-row '+tone(value));
  node(row,'span',name);
  const bar=node(row,'progress');bar.max=100;bar.value=value;bar.setAttribute('aria-label',name);
  node(row,'b',value+'%');
 }
}
function showIssues(parent,issues,showUrl=true){
 if(!issues.length){node(parent,'p','No issues detected by these checks.');return}
 for(const issue of issues){
  const item=node(parent,'div',null,'finding');
  node(item,'span',severity[issue.priority],'flag level'+issue.priority);
  const info=node(item,'div');
  node(info,'strong',issue.action);
  node(info,'small',issue.group+(showUrl?' · '+issue.url:''));
 }
}
function detail(parent,result){
 const {m,directives,score,passed,total}=result;
 const panel=node(parent,'section',null,'detail');
 node(panel,'h2',m.url);
 if(m.error){node(panel,'p',m.error,'issue');return}
 const meta=m.meta;
 node(panel,'p',score+'/100 · '+rating(score)+' · '+passed+' of '+total+' checks passed',tone(score));
 const snippet=node(panel,'div',null,'snippet');
 node(snippet,'small','Search preview · Actual results can differ');
 node(snippet,'strong',m.title.trim()||'No title found');
 node(snippet,'p',meta.description||'No meta description found');
 node(snippet,'small',Array.from(m.title.trim()).length+' title characters · '+Array.from(meta.description||'').length+' description characters');
 const dl=node(panel,'dl');
 const facts={'Title':m.title,'Description':meta.description,'Canonical':m.canonical,'H1 / H2 / H3':m.headings.join(' / '),'Approx. words':m.words,'Language':m.lang,'Robots directives':directives||'None detected','Indexing':/noindex|\bnone\b/i.test(directives)?'Restriction detected':'No blocking directive detected','Link following':/nofollow|\bnone\b/i.test(directives)?'Restricted by directive':'No restriction detected','HTTP status':m.status,'Fetch time (ms)':m.ms,'HTML bytes':m.size,'Internal / external links':m.internal==null?null:m.internal+' / '+m.external,'Images / missing alt':m.images+' / '+m.missing,'JSON-LD':m.structured+' blocks, '+m.invalid+' invalid','Open Graph':meta['og:title'],'Twitter card':meta['twitter:card'],'Security headers':m.security?Object.entries(m.security).map(([k,v])=>k+' '+(v?'present':'absent')).join(', '):null};
 for(const [k,v] of Object.entries(facts)){node(dl,'dt',k);node(dl,'dd',v==null&&['HTTP status','Fetch time (ms)','Security headers','Internal / external links'].includes(k)?'Unavailable':v||v===0?v:m.status?'Not found': 'Not detected or unavailable')}
 node(panel,'small','Score uses applicable checks only. Link counts do not verify destinations. JSON-LD checks syntax only.');
}

function saveCSV(records){
 const rows=[['URL','Score','Rating','HTTP status','Title','Description','H1','Words','Internal','External','Missing alt','Issues','Error']];
 for(const {m,score,issues} of records)rows.push([m.url,score,rating(score),m.status,m.title,m.meta?.description,m.headings?.[0],m.words,m.internal,m.external,m.missing,issues.map(i=>i.action).join(' | '),m.error]);
 const csv=rows.map(row=>row.map(value=>{
  const s=String(value??'').replace(/^([\s]*[+=@-])/,"'$1");
  return '"'+s.replaceAll('"','""')+'"';
 }).join(',')).join('\r\n');
 const link=document.createElement('a');
 link.href=URL.createObjectURL(new Blob(['\uFEFF',csv],{type:'text/csv;charset=utf-8'}));
 link.download='Call-a-Crawl-report.csv';link.click();setTimeout(()=>URL.revokeObjectURL(link.href),1000);
}
function desktopHelp(out,records,good,issues,crawl){
 const landing=document.querySelector('.desktop');
 if(landing)landing.removeAttribute('id');
 const box=node(out,'section',null,'desktop-help');
 box.id='desktop-next';
 node(box,'small','DESKTOP WORKFLOW','eyebrow');
 node(box,'h2',crawl?'Go beyond the 25-page crawl':'Go from one page to a site audit');
 node(box,'p','Use the desktop app to check more pages, save a baseline and compare future crawls. There’s no daily scan limit on your computer.');
 const grid=node(box,'div',null,'next-grid');
 const list=node(grid,'ul');
 let preview=crawl?'graph':'workspace';
 const has=group=>issues.some(issue=>issue.group===group);
 function tip(key,label,detail,image=({audit:'audit',extract:'mapper',links:'graph'})[key]){
  if(!list.children.length&&image)preview=image;
  const item=node(list,'li');
  node(item,'a',label).href='/docs/#'+key;
  item.append(' — '+detail);
 }
 if(!crawl){
  const missing=good[0]?.m.missing;
  if(missing)preview='inventory';
  else if(has('Content')||has('Structured data'))preview='mapper';
  else if(!good.length)preview='network';
  const feature=(title,detail)=>{
   const item=node(list,'li');
   node(item,'strong',title);
   item.append(' — '+detail);
  };
  if(missing)feature('Asset inventory','Images with missing alt text and their source pages.');
  if(has('Metadata')||has('Indexing'))feature('Site-wide SEO audit','Metadata and indexing issues across multiple pages.');
  if(has('Content')||has('Structured data'))feature('Rendered pages','Content and metadata loaded by JavaScript.');
  feature('Security checks','Mixed content and potential form protection issues.');
  feature('Fix recommendations','Suggested changes for findings in the desktop audit.');
 }else{
  if(records.length>good.length)
   tip('inspect','Investigate unscored pages','Filter Results Explorer by outcome, then check the request log for errors, rate limits or robots exclusions.','network');
  if(has('Cross-page check'))
   tip('audit','Review duplicate metadata','Export page titles and descriptions to Excel. Group matching values to see which templates need changes.');
  const missing=good.reduce((sum,r)=>sum+(r.m.missing||0),0);
  if(missing)tip('inspect','Locate missing alt text','Select Missing Alt Text Only in Website Assets to trace '+missing+' image '+(missing===1?'occurrence':'occurrences')+' back to the source pages.','inventory');
  if(has('Indexing')||has('Metadata'))
   tip('audit','Check indexing and metadata','Run Technical SEO Audit across the site. Review affected URLs and check whether the same issue appears on related pages.');
  if(has('Social')||has('Structured data')||has('Technical')||good.some(r=>r.m.skipped||r.m.headings[0]!==1))
   tip('extract','Compare source and rendered HTML','Open Page Extractor, then repeat with Force Chromium to see whether scripts change tags or headings.');
  if(good.length){
   tip('links','Trace internal links','Open the link graph to inspect incoming links and review potential orphan pages beyond this sample.');
   tip('workspace','Verify changes over time','Run a desktop crawl to save a baseline. After your next update, compare audits to see new, resolved and persistent issues.');
  }
 }
 const example=node(grid,'figure',null,'app-shot');
 const labels={graph:'Link graph',audit:'SEO report',inventory:'Asset inventory',network:'HTTP inspector',mapper:'Domain map',workspace:'2,000-page crawl',workbooks:'Excel exports',options:'Custom limits'};
 const switcher=node(example,'div',null,'preview-picker');
 const open=node(example,'button',null,'shot-open');
 open.type='button';
 const img=node(node(open,'span',null,'shot-frame'),'img');
 img.loading='lazy';
 const caption=node(example,'figcaption');
 function selectPreview(key){
  const title=labels[key];
  for(const button of switcher.children)button.setAttribute('aria-pressed',String(button.dataset.key===key));
  open.setAttribute('aria-label','Enlarge desktop example of '+title);
  img.alt=title;
  img.src='/screens/'+key+'.webp';
  caption.textContent=title+' · Desktop example, v0.7.0';
 }
 for(const key of [preview,preview==='workspace'?'options':'workspace',crawl?'options':'workbooks']){
  action(switcher,labels[key],()=>selectPreview(key)).dataset.key=key;
 }
 selectPreview(preview);
 node(box,'p','Start a new crawl with the same URL on Windows, Linux or macOS. Choose 500 pages, 2,000 pages or a custom limit.');
 const row=node(box,'div',null,'row');
 node(row,'a','Download Call-a-Crawl free','button').href='/download/';
 node(row,'a','Installation guide').href='/get-started/';
 node(row,'a','Explore 31 desktop features').href='/features/';
 node(row,'a','Compare with Screaming Frog and Firecrawl').href='/compare/';
 return box;
}

function render(records,mode,warning,savedAt){
 const out=el('report'),good=records.filter(r=>r.score!==null),crawl=mode==='crawl';
 const average=good.length?Math.round(good.reduce((a,r)=>a+r.score,0)/good.length):null;
 const issues=good.flatMap(r=>r.issues),groups={};
 for(const r of good)for(const [key,values] of Object.entries(r.categories))(groups[key]??=[]).push(...values);
 const duplicates=[];
 for(const [key,get] of [['title',r=>r.m.title],['description',r=>r.m.meta.description]]){
  const map=new Map();
  for(const r of good){
   const value=get(r)?.trim().toLowerCase();if(!value)continue;
   if(!map.has(value))map.set(value,[]);
   map.get(value).push(r.m.url);
  }
  for(const urls of map.values())if(urls.length>1)duplicates.push({action:'Review duplicate '+key+' across '+urls.length+' pages.',priority:2,group:'Cross-page check',url:urls.join(' · ')});
 }
 issues.push(...duplicates);issues.sort((a,b)=>a.priority-b.priority);
 out.replaceChildren();
 document.body.classList.add('reading');
 const head=node(out,'div',null,'report-head');
 const heading=node(head,'div');
 node(heading,'small',crawl?'WEBSITE CRAWL':'SEO REPORT');
 node(heading,'h1',records[0].m.url);
 if(savedAt)node(heading,'p','Saved report · '+new Date(savedAt).toLocaleString()+' · No daily scan used','saved-label');
 action(head,'New scan',()=>{
  if(location.hash==='#desktop-next')history.replaceState(null,'',location.pathname+location.search);
  document.body.classList.remove('reading');out.replaceChildren();
  const landing=document.querySelector('.desktop');
  if(landing)landing.id='desktop-next';
  el('notice').textContent='';el('html').value='';el('url').focus();window.scrollTo(0,0);
 },'primary');
 if(warning)node(out,'p','Partial results · '+warning,'issue');
 const summary=node(out,'section',null,'score-summary');
 scoreGauge(summary,average);
 const verdict=node(summary,'div',null,'verdict');
 node(verdict,'small',crawl?'Average page score':'Page score');
 node(verdict,'h2',rating(average),tone(average));
 node(verdict,'p',!good.length?'No pages could be scored.':crawl?good.length+' of '+records.length+' pages analyzed':good[0].passed+' of '+good[0].total+' checks passed');
 const stats=node(summary,'div',null,'report-stats');
 const metric=(label,value,cls='')=>{const item=node(stats,'div');node(item,'strong',value,cls);node(item,'small',label)};
 const first=records[0].m;
 metric('Issues',good.length?issues.length:'–');
 metric('High priority',good.length?issues.filter(i=>i.priority===1).length:'–',issues.some(i=>i.priority===1)?'negative':'');
 if(crawl){metric('Analyzed',good.length);metric('Skipped',records.length-good.length)}
 else {metric('Words',first.words??'–');metric(first.status?'HTTP status':'Images',first.status??first.images??'–')}
 const scope=node(out,'div',null,'scope-note');
 const scopeText=(!good.length?'No pages could be scored.':
  crawl?'This report scored '+good.length+' of '+records.length+' URLs. Online crawls cover up to 25 pages and three link levels. Use desktop to explore deeper links, find potential orphan pages and compare previous crawls.':
  'This score covers one page of '+(first.status?'source':'pasted')+' HTML. Site-wide duplicates and JavaScript-rendered content are outside this check.');
 const securityText='Security issues the desktop app can flag include mixed content and POST forms with no visible CSRF token.';
 const copy=node(scope,'div');
 node(copy,'h2','What you’re missing online');
 node(copy,'p',scopeText);
 node(copy,'p',securityText,'security-scope');
 node(copy,'a','See what desktop adds ↓','scope-link').href='#desktop-next';
 const offer=node(scope,'div',null,'download-offer');
 if(!crawl&&issues.length)node(offer,'strong',issues.length===1?'Want to fix this issue?':'Want to fix these issues?');
 node(offer,'a','Download the free desktop app','button').href='/download/';
 node(offer,'small','No daily scan limit · Windows, Linux & macOS');
 const controls=node(out,'div',null,'report-controls');
 const tabs=node(controls,'div',null,'tabs');
 const actions=node(controls,'div',null,'row');
 const views=node(out,'div');
 const nav=[];
 function view(label){
  const panel=node(views,'section',null,'view');
  const open=()=>{for(const item of nav){item.panel.hidden=item.panel!==panel;item.button.setAttribute('aria-pressed',String(item.panel===panel))}};
  const button=action(tabs,label,open);nav.push({panel,button,open});
  return panel;
 }
 const overview=view('Overview'),pages=crawl?view('Pages ('+records.length+')'):null,findings=view('Issues ('+issues.length+')'),details=view('Page details');
 function selectPage(result){
  details.replaceChildren();detail(details,result);
  if(crawl&&!result.m.error){categories(details,result.categories);showIssues(details,result.issues,false)}
 }
 selectPage(good[0]||records[0]);
 if(good.length){
  const split=node(overview,'div',null,'score-grid');
  categories(split,groups);
  const next=node(split,'section');
  node(next,'h3',crawl?'What to fix first':'SEO findings');
  showIssues(next,issues.slice(0,3),crawl);
  if(issues.length>3)action(next,'View all issues →',nav.at(-2).open);
  if(!crawl)detail(overview,good[0]);
  if(crawl){
   const brief=node(overview,'div',null,'brief');
   node(brief,'h3','Pages to review');
   for(const r of [...records].sort((a,b)=>(a.score??-1)-(b.score??-1)).slice(0,5)){
    const link=action(brief,r.m.url,()=>{selectPage(r);nav.at(-1).open();controls.scrollIntoView()},'review-page');
    node(link,'b',r.score==null?'Skipped':r.score+'/100',tone(r.score));
   }
  }
  node(overview,'p','Each applicable check counts equally. '+(crawl?'The site score averages scored pages. Skipped pages and cross-page warnings do not affect it. ':'')+'Excellent 90–100 · Good 75–89 · Needs work 50–74 · Poor 0–49.','method');
  showIssues(findings,issues,crawl);
  if(!crawl&&issues.length){
   const prompt=node(findings,'p',null,'fix-prompt');
   node(prompt,'a','Download Call-a-Crawl for fix recommendations →').href='/download/';
  }
 }else{
  node(overview,'p',first.error||'No results.','issue');node(findings,'p','No page was available for checks.');
 }
 if(pages){
  const filter=node(pages,'input');filter.type='search';filter.placeholder='Filter by URL, title or status';filter.setAttribute('aria-label',filter.placeholder);
  const scroller=node(pages,'div',null,'table-scroll'),table=node(scroller,'table');
  const head=node(node(table,'thead'),'tr');
  for(const field of ['Page','HTTP','Score','Issues','Words','Fetch time'])node(head,'th',field);
  const body=node(table,'tbody');
  const rows=records.map(r=>{
   const m=r.m,tr=node(body,'tr'),td=node(tr,'td');
   action(td,m.url,()=>{selectPage(r);nav.at(-1).open();controls.scrollIntoView()},'page-link');
   node(td,'small',m.error||m.title||'Untitled');
   node(tr,'td',m.status??'–');node(tr,'td',r.score??'–',tone(r.score));
   node(tr,'td',m.error?'–':r.issues.length);node(tr,'td',m.words??'–');node(tr,'td',m.ms==null?'–':m.ms+' ms');
   return tr;
  });
  const count=node(pages,'small',rows.length+' pages');
  filter.oninput=()=>{
   for(const row of rows)row.hidden=!row.textContent.toLowerCase().includes(filter.value.trim().toLowerCase());
   count.textContent=rows.filter(r=>!r.hidden).length+' matching pages';
  };
 }
 nav[0].open();
 action(actions,'CSV ↓',()=>saveCSV(records));
 action(actions,'Print / PDF',()=>{
  const paper=node(out,'div',null,'paper');
  paper.append(overview.cloneNode(true));
  if(crawl){
   const table=pages.querySelector('table').cloneNode(true);
   for(const tr of table.rows)tr.hidden=false;
   paper.append(table);
  }
  if(issues.length>3){
   node(paper,'h2','All findings');
   showIssues(paper,issues,crawl);
  }
  out.classList.add('printing');
  window.addEventListener('afterprint',()=>{out.classList.remove('printing');paper.remove()},{once:true});
  print();
 });
 action(actions,'Copy',async e=>{
  const b=e.currentTarget;
  try{await navigator.clipboard.writeText(['Call-a-Crawl by Webline Cloud',first.url,'Score '+(average??'Unavailable'),scopeText,securityText,...(!crawl&&issues.length?['Want to fix these issues? Download Call-a-Crawl at https://crawl.webline.cloud/download/']:[]),views.innerText,help.innerText,'Created by Navneet Kumar (whoisnavneet.com)'].join('\n'));b.textContent='Copied'}catch{b.textContent='Select report text'}
 });
 const help=desktopHelp(out,records,good,issues,crawl);
 help.tabIndex=-1;
 const credit=node(out,'p',null,'report-credit');
 node(credit,'strong','Call-a-Crawl by Webline Cloud');
 node(credit,'a','Created by Navneet Kumar (whoisnavneet.com)').href='https://whoisnavneet.com/';
 out.tabIndex=-1;out.focus({preventScroll:true});out.scrollIntoView({block:'start'});
}

const savedHosts=new Set();
for(const button of document.querySelectorAll('[data-host]')){
 savedHosts.add(button.dataset.host);
 button.onclick=()=>{
  el('url').value='https://'+button.dataset.host+'/';
  el('html').value='';
  el('scan').requestSubmit(el('scan').querySelector('button[type="submit"],button[value]'));
 };
}
el('scan').onsubmit=async e=>{
 e.preventDefault();
 const mode=e.submitter.value,raw=el('html').value;
 let url=el('url').value.trim(),savedAt=null;
 if(url&&!/^[a-z][a-z0-9+.-]*:/i.test(url))url='https://'+url;
 const notice=el('notice'),records=[];
 const buttons=el('scan').querySelectorAll('button');
 buttons.forEach(b=>b.disabled=true);
 let warning='';
 try{
  if(raw.trim()){
   if(mode==='crawl')throw Error('Pasted HTML supports one page. Choose Analyze SEO.');
   records.push(audit(localPage(raw,url),mode));
  }else{
   if(!url)throw Error('Enter a public HTTPS URL or paste HTML.');
   const parsed=new URL(url);
   if(savedHosts.has(parsed.hostname)){
    if(parsed.username||parsed.password||parsed.port||!['http:','https:'].includes(parsed.protocol))throw Error('Choose a saved website without credentials or a custom port.');
    notice.textContent='Opening saved report…';
    const response=await fetch('/reports/'+parsed.hostname+'.json');
    if(!response.ok)throw Error('Saved report unavailable. No scan used.');
    const report=await response.json();
    if(report.host!==parsed.hostname||!report.pages?.length)throw Error('Saved report unavailable. No scan used.');
    const pages=mode==='crawl'?report.pages.slice(0,25):report.pages.filter(m=>new URL(m.url).pathname===parsed.pathname).slice(0,1);
    if(!pages.length)throw Error('This path is outside the saved report. Try the homepage. No scan used.');
    savedAt=report.savedAt;
    records.push(...pages.map(page=>audit(page,mode)));
    return;
   }
   const status=await statusInfo();
   if(!status.online)throw Error('Live scans are paused. Paste HTML for a local report.');
   if(!status.remaining)throw Error('Daily scan limit reached. Paste HTML or try at 00:00 UTC.');
   notice.textContent='Complete the verification to begin.';
   let input={mode,url,token:await verification('scan')};
   notice.textContent='Checking the website and robots.txt…';
   do{
    const data=await post('seo',input);
    records.push(audit(data.page,mode));
    el('status').textContent=data.remaining+' of 5 shared scans left · Resets at 00:00 UTC';
    el('quota-download').hidden=data.remaining!==0;
    notice.textContent=mode==='crawl'?'Processing page '+data.count+' of up to 25 · '+data.page.url:'Analyzing one page…';
    if(!data.cursor)break;
    input={cursor:data.cursor};
    await new Promise(r=>setTimeout(r,2200));
   }while(true);
  }
 }catch(err){warning=err.message;notice.textContent=warning;if(/daily scan/i.test(warning))el('quota-download').hidden=false}
 finally{
  buttons.forEach(b=>b.disabled=false);
  if(records.length)render(records,mode,warning,savedAt);
 }
};
