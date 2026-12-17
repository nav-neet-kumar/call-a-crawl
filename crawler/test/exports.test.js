import test from 'node:test';
import assert from 'node:assert/strict';
import {Store} from '../dist/core/store.js';
import {GraphDataService} from '../dist/core/graph.js';
import {exportCrawl} from '../dist/core/exporters.js';
import {generatePdfReport} from '../dist/core/report.js';
import {writeFileSync} from 'node:fs';

test('two linked pages and local exports', async t=>{
 const db=new Store(':memory:');
 t.after(()=>db.close());
 const a='https://example.org/', b=a+'b';
 db.createCrawl('x',{startUrl:a,maxPages:50},'completed');
 for(const url of [a,b]) db.savePage('x',{url,finalUrl:url,title:'Page & title',depth:0,fallbackReason:null,statusCode:200,outcome:'success',fetchMethod:'http',h1:['Test'],attempts:[],redirectChain:[],wordCount:12});
 db.addLinks('x',a,[b],[]);
 db.log('x','info','Fixture');
 const graph=new GraphDataService(db).buildInternalLinkGraph('x');
 assert.equal(graph.edges.length,1);
 assert.equal(graph.nodes.length,2);
 assert.match(exportCrawl(db,'x','csv').body,/example.org/);
 assert.equal(JSON.parse(exportCrawl(db,'x','json').body).pages.length,2);
 assert.match(exportCrawl(db,'x','graphml').body,/<graphml/);
 for(const format of ['xlsx','assets-xlsx','audit-xlsx','full-xlsx']){
  const buf=exportCrawl(db,'x',format).body;
  assert.equal(buf.readUInt32LE(),0x04034b50);
  if(process.env.TEST_OUTPUT)writeFileSync(process.env.TEST_OUTPUT+'/'+format+'.xlsx',buf);
 }
 if(process.env.TEST_PDF)assert.equal((await generatePdfReport(db,'x')).subarray(0,5).toString(),'%PDF-');
});
