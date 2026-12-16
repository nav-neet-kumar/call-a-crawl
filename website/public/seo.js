const form=document.querySelector('#seo-form');
const report=document.querySelector('#seo-report');
const el=(tag,value)=>{const n=document.createElement(tag);n.textContent=value;return n;};
form.addEventListener('submit',async e=>{
 e.preventDefault(); const button=form.querySelector('button');button.disabled=true;
 report.hidden=false;report.replaceChildren(el('p','Analyzing public page…'));
 try{
 const r=await fetch('/api/seo',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({url:form.elements.url.value})});
 const data=await r.json();if(!r.ok)throw Error(data.error||'Analysis unavailable');
 report.replaceChildren(el('h2','SEO score: '+data.score+'/100'),el('p',data.url));
 for(const [k,v] of Object.entries(data.metrics))report.append(el('p',k+': '+v));
 const list=el('ul','');for(const c of data.checks)list.append(el('li',(c.pass?'PASS — ':'IMPROVE — ')+c.name+': '+c.detail));
 report.append(list,el('p','Score reflects only measured on-page checks, not search rankings or Core Web Vitals.'));
 const print=el('button','Print / Save PDF');print.className='button';print.onclick=()=>window.print();report.append(print);
 }catch(err){report.replaceChildren(el('p',err.message));}finally{button.disabled=false;}
});
