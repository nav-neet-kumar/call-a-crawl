import test from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../dist/core/store.js';
import { CrawlManager } from '../dist/core/manager.js';
import { buildServer } from '../dist/server.js';
import { calculateNextRun } from '../dist/core/scheduler.js';
import { normalizeUrl } from '../dist/core/url.js';
import { extractPage } from '../dist/core/extract.js';
import { httpFetch } from '../dist/core/fetchers.js';
import { createServer } from 'node:http';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
test('schedule timing',()=>{
 const now=new Date('2026-12-13T01:00:00Z');
 assert.equal(calculateNextRun('daily',now),'2026-12-13T02:00:00.000Z');
 assert.equal(calculateNextRun('weekly',now),'2026-12-13T02:00:00.000Z');
 assert.equal(calculateNextRun('0 0 * * *',now),'2026-12-14T00:00:00.000Z');
 assert.throws(()=>calculateNextRun('bad',now));
});
test('normalization and extraction',()=>{
 assert.equal(normalizeUrl('https://example.com/a?utm_source=x#y'),'https://example.com/a');
 const p=extractPage('<title>Test</title><h1>Hello</h1><a href="/next">Next</a>','https://example.com','https://example.com');
 assert.equal(p.title,'Test'); assert.deepEqual(p.internalLinks,['https://example.com/next']);
});
test('API contracts and local request protection',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'crawl-release-')); const store=new Store(join(dir,'test.db')); const manager=new CrawlManager(store); const app=buildServer(manager);
 const request=(method,url,payload,headers={})=>app.inject({method,url,payload,headers:{host:'localhost',...headers}});
 try {
 assert.equal((await request('GET','/api/health')).json().version,'0.9.1');
 assert.equal((await request('GET','/')).statusCode,200);
 assert.equal((await request('GET','/api/health',undefined,{host:'evil.example'})).statusCode,403);
 assert.equal((await request('POST','/api/schedules',{}, {origin:'https://evil.example'})).statusCode,403);
 const created=await request('POST','/api/schedules',{name:'Test',startUrl:'https://example.com',cronExpression:'hourly',options:{maxDepth:0}});
 assert.equal(created.statusCode,200); const id=created.json().schedule.id;
 assert.equal((await request('GET','/api/schedules')).json().schedules[0].startUrl,'https://example.com');
 assert.equal((await request('POST','/api/schedules',{name:'bad',startUrl:'https://example.com',cronExpression:'bad'})).statusCode,400);
 assert.equal((await request('DELETE','/api/schedules/'+id)).statusCode,200);
 assert.equal((await request('GET','/api/schedules')).json().schedules.length,0);
 assert.equal((await request('POST','/api/admin/webhooks',{enabled:true,url:'https://example.com'})).statusCode,200);
 assert.equal((await request('GET','/api/admin/webhooks')).json().config.enabled,true);
 assert.equal((await request('POST','/api/crawls',{startUrl:'http://127.0.0.1'})).statusCode,400);
 } finally {await app.close();store.close();await rm(dir,{recursive:true,force:true});}
});
test('HTTP redirect does not leak authorization',async()=>{
 let received; const target=createServer((req,res)=>{received=req.headers.authorization;res.setHeader('content-type','text/html');res.end('<h1>OK</h1>');});
 await new Promise(r=>target.listen(0,'127.0.0.1',r));
 const source=createServer((req,res)=>{res.writeHead(302,{location:`http://127.0.0.1:${target.address().port}/`});res.end();});
 await new Promise(r=>source.listen(0,'127.0.0.1',r));
 try {const url=`http://127.0.0.1:${source.address().port}/`; const result=await httpFetch(url,url,'test',false,'all',true,undefined,{authorization:'Bearer test'});assert.equal(result.status,200);assert.equal(received,undefined);} finally {source.close();target.close();}
});
