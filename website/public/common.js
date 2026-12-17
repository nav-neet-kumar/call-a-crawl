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
if(el('status'))statusInfo().then(s=>el('status').textContent='API and database reachable. '+(s.online?'Live scans enabled. '+s.remaining+' of 5 shared starts left today.':'Live scans paused. Browser tools and HTML reports are available.')).catch(()=>el('status').textContent='Service status unavailable.');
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
