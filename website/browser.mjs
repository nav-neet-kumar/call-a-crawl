import {chromium} from '../crawler/node_modules/playwright/index.mjs';
import {createServer} from 'node:http';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const server=createServer((req,res)=>{
 const path=new URL(req.url,'http://localhost').pathname;
 if(path==='/api/status')return res.end('{"online":false}');
 if(path==='/api/download-click'){res.setHeader('content-type','application/json');return res.end('{"ok":true}');}
 try{
  res.setHeader('content-type',path.endsWith('.webp')?'image/webp':path.endsWith('.js')?'text/javascript':path.endsWith('.css')?'text/css':'text/html');
  res.end(readFileSync('public'+path+(path.endsWith('/')?'index.html':'')));
 }catch{res.writeHead(404,{'content-type':'text/html'});res.end(readFileSync('public/404.html'))}
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const base='http://127.0.0.1:'+server.address().port;
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
try{
 for(const width of [360,1366]){
  const page=await browser.newPage({viewport:{width,height:850}});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  for(const path of ['/','/crawler/','/tools/','/docs/','/get-started/','/about/','/privacy/','/terms/','/status/','/download/','/changelog/','/404.html','/compare/','/features/','/troubleshooting/','/case-study/','/faq/']){
   await page.goto(base+path);
   assert.equal(await page.locator('h1').count(),1);
   assert.ok((await page.title()).includes('Call-a-Crawl by Webline Cloud'));
   // The portfolio domain is a requested sample, never a visible creator byline.
   assert.doesNotMatch(await page.innerText('body'),/Navneet Kumar|Created by/i);
   assert.doesNotMatch(await page.innerText('footer'),/whoisnavneet\.com/i);
   assert.equal(await page.locator('a[href*="whoisnavneet.com"]').count(),0);
   assert.equal(await page.getAttribute('meta[name=author]','content'),'Navneet Kumar');
   assert.ok(await page.evaluate(()=>document.querySelector('.brand small').getBoundingClientRect().top >= document.querySelector('.brand span').getBoundingClientRect().bottom-1));
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),path);
   await page.click('#theme');
   JSON.parse(await page.locator('script[type="application/ld+json"]').textContent());
   if(path==='/') {
    assert.equal(await page.locator('article a[href="/download/"]').first().innerText(),'Download free desktop app ↓');
    assert.ok(await page.isVisible('#cookie-notice'));
    await page.click('#cookie-reject');
    assert.equal(await page.evaluate(()=>localStorage.getItem('cac-cookie-choice')),'reject');
    assert.equal(await page.evaluate(()=>localStorage.getItem('theme')),null);
    await page.reload();
    assert.equal(await page.isVisible('#cookie-notice'),false);
    await page.locator('.cookie-settings').click();
    await page.click('#cookie-accept');
    assert.equal(await page.evaluate(()=>localStorage.getItem('cac-cookie-choice')),'accept');
    assert.ok(await page.evaluate(()=>localStorage.getItem('theme')));
    await page.locator('.cookie-settings').click();
    await page.click('#cookie-reject');
    const downloadLink=page.locator('article a[href="/download/"]').first();
    await downloadLink.evaluate(a=>a.addEventListener('click',e=>e.preventDefault(),{once:true}));
    const tracked=page.waitForRequest(r=>r.url().endsWith('/api/download-click'));
    await downloadLink.click();
    assert.deepEqual((await tracked).postDataJSON(),{source:'home',kind:'download-link'});
   }
   if(path==='/404.html'){
    assert.ok(await page.locator('.error-number').isVisible());
    const missing=await page.goto(base+'/missing-call-a-crawl-page');
    assert.equal(missing.status(),404);
    assert.ok(await page.locator('.error-number').isVisible());
    assert.equal(await page.getAttribute('meta[name=robots]','content'),'noindex');
   }
   if(path==='/docs/') assert.ok(await page.locator('#api').innerText().then(t=>t.includes('targetId')&&t.includes('MCP')));
   if(path==='/features/') assert.ok(await page.locator('#comparison-automation').isVisible());
   if(path==='/case-study/') assert.ok(await page.locator('a[href="/reports/isitfree.webline.cloud.json"]').isVisible());
   if(path==='/faq/') assert.equal(await page.locator('article details').count(),11);
   if(path==='/compare/'){
    assert.equal(await page.locator('.matrix tbody tr').count(),11);
    for(const [key,count] of [['frog',2],['fire',2],['all',3]]){
     await page.click('[data-show="'+key+'"]');
     assert.equal(await page.locator('.matrix tbody tr:first-child td:visible').count(),count);
     assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    }
    assert.equal(await page.locator('.bench meter').count(),3);
    assert.equal(await page.locator('.comparison a[href="/download/"]').count(),2);
   }
   if(path==='/docs/'||path==='/features/'){
    const shots=page.locator('.app-shot img');
    assert.equal(await shots.count(),path==='/docs/'?17:7);
    await shots.evaluateAll(images=>Promise.all(images.map(img=>{img.loading='eager';return img.decode()})));
    await page.locator('.shot-open').first().click();
    await page.click('dialog button:first-of-type');
    assert.ok(await page.isVisible('dialog .zoomed'));
    await page.keyboard.press('Escape');
    assert.equal(await page.isVisible('dialog'),false);
   }
   if(path==='/'||path==='/crawler/'){
    let calls=0;
    await page.route('**/api/seo',route=>{calls++;return route.abort()});
    for(const host of ['isitfree.webline.cloud','webline.cloud','whoisnavneet.com','example.com']){
     if(!await page.locator('.examples').evaluate(el=>el.open))await page.click('.examples summary');
     await page.click('[data-host="'+host+'"]');
     await page.waitForSelector('.saved-label',{timeout:5000});
     assert.ok(await page.isVisible('.score-summary'));
     assert.match(await page.innerText('.scope-note'),/Security issues/);
     await page.click('.scope-link');
     assert.ok(await page.isVisible('#desktop-next .shot-open'));
     assert.match(await page.innerText('.scope-note'),path==='/'?/one page/:/25 pages/);
     assert.match(await page.innerText('.saved-label'),/No daily scan used/);
     await page.getByRole('button',{name:'New scan'}).click();
    }
    assert.equal(calls,0);
    await page.unrouteAll();
    await page.fill('#url','');
   }
   if(path==='/'){
    await page.click('#scan details:not(.examples) summary');
    await page.fill('#html','<title>Demo</title><h1>Hello</h1><img>');
    await page.click('[value=seo]');
    assert.match(await page.innerText('#report'),/Missing alt text on 1 of 1/);
    assert.match(await page.innerText('.download-offer'),/Want to fix these issues/);
    assert.match(await page.innerText('.scope-note'),/Security issues.*mixed content.*CSRF/);
    await page.getByRole('button',{name:/^Issues/}).click();
    const findings=await page.innerText('.view:visible');
    assert.match(findings,/Canonical URL missing/);
    assert.match(findings,/Download Call-a-Crawl for fix recommendations/);
    assert.doesNotMatch(findings,/Provide alt|Declare a canonical|Add a mobile|Summarize this page/);
    await page.getByRole('button',{name:'Overview'}).click();
    assert.match(await page.innerText('.scope-note'),/pasted HTML/);
    assert.equal(await page.getAttribute('.desktop-help img','src'),'/screens/inventory.webp');
    assert.match(await page.innerText('#report'),/Created by Navneet Kumar/);
    assert.equal(await page.getAttribute('.download-offer a','href'),'/download/');
    await page.getByRole('button',{name:'2,000-page crawl'}).click();
    assert.equal(await page.getAttribute('.desktop-help img','src'),'/screens/workspace.webp');
    assert.ok(await page.isVisible('.desktop-help a[href="/download/"]'));
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    const downloaded=page.waitForEvent('download');
    await page.getByRole('button',{name:'CSV ↓'}).click();
    const file=await downloaded;
    const csv=readFileSync(await file.path(),'utf8');
    assert.match(csv,/Pasted HTML/);
    assert.match(csv,/Canonical URL missing/);
    assert.doesNotMatch(csv,/Provide alt|Declare a canonical/);
    await page.evaluate(()=>{window.print=()=>{}});
    await page.getByRole('button',{name:'Print / PDF'}).click();
    await page.emulateMedia({media:'print'});
    assert.ok(await page.locator('.paper').isVisible());
    assert.equal((await page.pdf({format:'A4'})).subarray(0,5).toString(),'%PDF-');
    assert.ok(await page.locator('#report').isVisible());
    await page.emulateMedia({media:'screen'});
    await page.evaluate(()=>dispatchEvent(new Event('afterprint')));
   }
   if(path==='/get-started/'){
    for(const os of ['Windows','Linux','macOS']){
     await page.getByRole('button',{name:os,exact:true}).click();
     assert.ok(await page.isVisible('section[data-system="'+os+'"]'));
    }
   }
   if(path==='/troubleshooting/'){
    await page.fill('#filter','EADDRINUSE');
    assert.equal(await page.locator('.issues details:visible').count(),1);
   }
   if(path==='/crawler/'){
    await page.route('**/api/status',r=>r.fulfill({json:{online:true,remaining:5}}));
    await page.evaluate(()=>{window.verification=async()=> 'test-only'});
    const pageData={title:'Fixture',url:'https://example.org/',meta:{},images:0,headings:[1,0,0],status:200,words:50};
    let n=0;
    await page.route('**/api/seo',r=>{
     n++;
     const m=n===3?{url:'https://example.org/skip',error:'Restricted by robots.txt'}:{...pageData,url:pageData.url+n};
     return r.fulfill({json:{count:n,page:m,cursor:n<3?'next':null,remaining:4}});
    });
    await page.fill('#url',pageData.url);
    await page.click('[value=crawl]');
    await page.waitForSelector('.score-summary');
    assert.match(await page.innerText('.score-summary'),/2 of 3 pages analyzed/);
    assert.match(await page.innerText(".desktop-help"),/Review duplicate metadata/);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await page.getByRole('button',{name:/^Issues/}).click();
    assert.match(await page.innerText('#report'),/duplicate title/);
    await page.getByRole('button',{name:/^Pages/}).click();
    await page.fill('input[type=search]','skip');
    assert.equal(await page.locator('tbody tr:visible').count(),1);
    await page.click('.page-link:visible');
    assert.match(await page.innerText('.detail'),/Restricted by robots/);
    await page.getByRole('button',{name:'New scan'}).click();
    await page.unrouteAll();
   }
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),path);
   if(path==='/tools/'){
    const inputs=['<title>Demo</title>','User-agent: *','<urlset><url><loc>https://example.org</loc></url></urlset>','HTTP/2 200','HTTP/2 301'];
    for(const [i,b] of (await page.locator('#tabs button').all()).entries()){
     await b.click();await page.fill('#source',inputs[i]);await page.click('#run');JSON.parse(await page.innerText('#result'));
    }
   }
  }
  assert.deepEqual(errors,[]);await page.close();
 }
}finally{await browser.close();server.close()}
