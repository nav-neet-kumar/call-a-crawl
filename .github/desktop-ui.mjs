import {chromium} from '../crawler/node_modules/playwright/index.mjs';
import {spawn} from 'node:child_process';
import {setTimeout as wait} from 'node:timers/promises';
import assert from 'node:assert/strict';
const app=spawn(process.execPath,['dist/cli.js','serve','--db',process.env.RUNNER_TEMP+'/ui.db'],{stdio:'inherit'});
const browser=await chromium.launch();
try{
 const page=await browser.newPage({viewport:{width:1440,height:960}});
 const errors=[];
 page.on('pageerror',e=>{console.error(e);errors.push(e.message)});
 page.setDefaultTimeout(5000);
 for(let i=0;i<30;i++){
  if((await fetch('http://127.0.0.1:3001/api/health').catch(()=>null))?.ok)break;
  await wait(250);
 }
 await page.goto('http://127.0.0.1:3001');
 await page.click('#hero-btn-options-toggle');
 await page.getByText('Advanced Crawl Settings',{exact:true}).click();
 await page.getByText('Custom CSS Extraction Rules & Webhook',{exact:true}).click();
 await page.click('#btn-add-custom-rule');
 await page.click('#tab-scraper');
 await page.getByText(/Page Extractor & Domain Mapper/).waitFor();
 await page.click('#tab-admin');
 await page.click('#tab-workspace');
 await page.click('#wstab-logs');
 await page.waitForSelector('#wspane-logs');
 await page.waitForSelector('#wspane-network');
 await page.click('#wstab-graph');
 await page.waitForSelector('#wspane-graph');
 assert.equal(await page.isVisible('#wspane-network'),false);
 await page.click('#wstab-assets');
 await page.waitForSelector('#wspane-assets');
 assert.deepEqual(errors,[]);
}finally{app.kill();await browser.close()}
