const el=id=>document.getElementById(id);
function theme(mode){
 document.documentElement.dataset.mode=mode;
 el('theme').textContent=mode==='dark'?'☀ Light':'☾ Dark';
}
theme(localStorage.getItem('theme')||(matchMedia('(prefers-color-scheme:light)').matches?'light':'dark'));
el('theme').onclick=()=>{theme(document.documentElement.dataset.mode==='dark'?'light':'dark');localStorage.setItem('theme',document.documentElement.dataset.mode)};
async function post(path,input){
 const r=await fetch('/api/'+path,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(input)});
 const data=await r.json();
 if(!r.ok)throw Error(data.error||'Service unavailable');
 return data;
}
async function verification(action){
 if(!window.turnstile){
  await new Promise((resolve,reject)=>{
   const script=document.createElement('script');
   script.src='https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
   script.onload=resolve;script.onerror=()=>reject(Error('Verification unavailable'));document.head.append(script);
  });
 }
 return new Promise((resolve,reject)=>{
  let widget;
  const cleanup=()=>{clearTimeout(timer);if(widget!=null)turnstile.remove(widget)};
  const fail=()=>{cleanup();reject(Error('Verification did not complete. Please try again.'))};
  const timer=setTimeout(fail,180000);
  widget=turnstile.render('#verify',{sitekey:CRAWL_CONFIG.turnstileSiteKey,action,size:'flexible',callback:t=>{cleanup();resolve(t)},'error-callback':fail,'timeout-callback':fail,'expired-callback':fail});
 });
}
async function statusInfo(){
 const r=await fetch('/api/status',{cache:'no-store'});
 if(!r.ok)throw Error('Status unavailable');
 return r.json();
}
if(el('status'))statusInfo().then(s=>{
 if(el('quota-download'))el('quota-download').hidden=!(s.online&&s.remaining===0);
 el('status').textContent=(s.online?s.remaining+' of 5 shared scans left · Resets at 00:00 UTC':'Live scans paused. Browser tools and HTML reports are available.');}).catch(()=>el('status').textContent='Service status unavailable.');
if(el('download'))el('download').onsubmit=async e=>{
 e.preventDefault();
 const email=el('email').value.trim(),consent=el('consent').checked,edition=el('edition').value;
 if(email&&!consent){el('notice').textContent='Check the consent box or leave email blank.';return}
 e.submitter.disabled=true;
 try{
  const token=await verification('download');
  await post('signup',{token,email,consent,edition});
  location.assign(CRAWL_CONFIG.repositoryUrl+'/releases/download/'+CRAWL_CONFIG.releaseTag+'/Call-a-Crawl-'+CRAWL_CONFIG.releaseTag.slice(1)+'-'+edition+'.zip');
 }catch(err){el('notice').textContent=err.message}finally{e.submitter.disabled=false}
};

if(el('systems')){
 const sections=[...document.querySelectorAll('[data-system]')];
 const choose=os=>{
  for(const s of sections)s.hidden=s.dataset.system!==os;
  for(const b of el('systems').children)b.setAttribute('aria-pressed',String(b.textContent===os));
 };
 for(const section of sections){
  const b=document.createElement('button');
  b.textContent=section.dataset.system;b.onclick=()=>choose(b.textContent);
  el('systems').append(b);
 }
 choose(/Mac/.test(navigator.platform)?'macOS':/Linux/.test(navigator.platform)?'Linux':'Windows');
 for(const box of document.querySelectorAll('.command')){
  const b=document.createElement('button');b.textContent='Copy';
  b.onclick=async()=>{
   try{await navigator.clipboard.writeText(box.querySelector('code').textContent);b.textContent='Copied'}
   catch{b.textContent='Select text'}
   setTimeout(()=>b.textContent='Copy',2000);
  };
  box.append(b);
 }
}
if(el('filter'))el('filter').oninput=()=>{
 const value=el('filter').value.trim().toLowerCase();
 let n=0;
 for(const item of document.querySelectorAll('.issues details')){
  item.hidden=!item.textContent.toLowerCase().includes(value);
  if(!item.hidden)n++;
 }
 el('matches').textContent=value?(n?n+' matching topics':'No matches. Try a shorter term or clear the search.'):'';
};

// Delegate clicks so screenshots in newly generated reports work too.
document.addEventListener('click',event=>{
 const trigger=event.target.closest('.shot-open');
 if(!trigger)return;
 const dialog=document.createElement('dialog');
 dialog.className='shot-dialog';
 const name=trigger.querySelector('img').alt;
 dialog.setAttribute('aria-label',name);
 const controls=document.createElement('div');
 const title=document.createElement('strong');
 title.textContent=name+' · v0.7.0';
 const size=document.createElement('button'),close=document.createElement('button');
 size.textContent='Zoom in';
 close.textContent='Close';
 controls.append(title,size,close);
 const viewport=document.createElement('div');
 viewport.className='shot-scroll';
 const frame=trigger.querySelector('.shot-frame').cloneNode(true);
 frame.querySelector('img').loading='eager';
 viewport.append(frame);
 size.onclick=()=>{
  size.textContent=viewport.classList.toggle('zoomed')?'Fit image':'Zoom in';
 };
 close.onclick=()=>dialog.close();
 dialog.onclick=e=>{if(e.target===dialog)dialog.close()};
 dialog.onclose=()=>dialog.remove();
 dialog.append(controls,viewport);
 document.body.append(dialog);
 dialog.showModal();
});
