// Offline refresh of the four public examples. No URL is supplied by visitors.
import {load} from '../crawler/node_modules/cheerio/dist/esm/index.js';
import {publicFetch} from './secure-egress/fetch.mjs';
import {permitted,target} from './functions/api/seo.js';
import {setTimeout as wait} from 'node:timers/promises';
import {writeFileSync,mkdirSync} from 'node:fs';
import {gzipSync} from 'node:zlib';
const hosts=['isitfree.webline.cloud','webline.cloud','whoisnavneet.com','example.com'];
async function snapshot(host){
 let origin='https://'+host;
 async function rules(){
  const r=await publicFetch(origin+'/robots.txt');
  console.log(host,'robots',r.status);
  if(r.status===404)return '';
  if(r.status!==200||!/^text\/plain/i.test(r.headers['content-type']||'')||r.body.length>65536)throw Error('Robots unavailable');
  return r.body;
 }
 if(host==='webline.cloud'){
  const r=await publicFetch(origin+'/robots.txt');
  if([301,302,307,308].includes(r.status)&&r.headers.location==='https://www.webline.cloud/robots.txt')origin='https://www.webline.cloud';
  await wait(2100);
 }
 let robots=await rules();
 const pages=[],queue=[['/',0]];
 for(let i=0;i<queue.length&&i<25;i++){
  const [path,depth]=queue[i];
  if(!permitted(robots,path))continue;
  await wait(2100);
  const url=origin+path;
  const start=performance.now();
  let r;
  try{r=await publicFetch(url)}catch(e){console.log(host,e.message);continue}
  const ms=Math.round(performance.now()-start);
  if(!i&&host==='webline.cloud'&&origin==='https://webline.cloud'&&[301,302,307,308].includes(r.status)&&/^https:\/\/www\.webline\.cloud\/?$/.test(r.headers.location)){
   origin='https://www.webline.cloud';robots=await rules();i--;continue;
  }
  if([401,403,407,429].includes(r.status)||r.headers['cf-mitigated']||/cf-chl-|<title[^>]*>\s*(just a moment|access denied)/i.test(r.body)){console.log(host,'restricted',r.status);break}
  if(r.status!==200||!/^text\/html/i.test(r.headers['content-type']||'')){console.log(host,'skipped',r.status);continue}
  const $=load(r.body),meta={},security={};
  for(const k of ['content-security-policy','strict-transport-security','x-content-type-options','referrer-policy','permissions-policy'])security[k]=k in r.headers;
  for(const key of ['description','robots','googlebot','viewport','og:title','og:description','twitter:card']){
   const value=$('meta[name="'+key+'"],meta[property="'+key+'"]').first().attr('content');
   if(value)meta[key]=value.slice(0,768);
  }
  const structured=$('script[type="application/ld+json"]');
  let invalid=0,internal=0,external=0,prev=0,skipped=false;
  structured.each((_,e)=>{try{const j=JSON.parse($(e).html());if(!j||typeof j!=='object')invalid++}catch{invalid++}});
  $('h1,h2,h3').each((_,e)=>{const n=+e.name[1];if(n>prev+1)skipped=true;prev=n});
  $('a[href]').each((_,e)=>{
   try{
    const link=new URL($(e).attr('href'),url);
    if(link.origin!==origin){if(/^https?:$/.test(link.protocol))external++;return}
    internal++;
    if($('base[href]').length||depth>=3||queue.length>=25)return;
    link.hash='';
    const p=target(link.href,origin).pathname;
    if(/\.[a-z0-9]{2,5}$/i.test(p)&&!p.endsWith('.html'))return;
    if(!queue.some(([x])=>x===p))queue.push([p,depth+1]);
   }catch{}
  });
  $('script,style,template,noscript').remove();
  const words=$('body').find('*').addBack().contents().toArray().filter(e=>e.type==='text').reduce((n,e)=>n+(e.data.match(/\S+/g)||[]).length,0);
  pages.push({url,status:r.status,ms,size:Buffer.byteLength(r.body),meta,security,title:$('title').first().text().slice(0,512),lang:$('html').attr('lang')||'',canonical:$('link[rel="canonical"]').first().attr('href')||'',headings:[1,2,3].map(n=>$('h'+n).length),images:$('img').length,missing:$('img:not([alt])').length,robots:r.headers['x-robots-tag']||'',structured:structured.length,invalid,skipped,words,internal,external});
 }
 if(pages[0]?.url!==origin+'/')throw Error('No homepage report');
 const json=JSON.stringify({host,savedAt:new Date().toISOString(),pages});
 mkdirSync('public/reports',{recursive:true});
 writeFileSync('public/reports/'+host+'.json',json);
 console.log(host,pages.length,'pages');
 console.log('REPORT '+host+' '+gzipSync(json).toString('base64'));
}
await Promise.all(hosts.map(host=>snapshot(host).catch(e=>{console.error(host,e.message);process.exitCode=1})));
