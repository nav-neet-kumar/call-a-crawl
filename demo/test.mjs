import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync} from 'node:fs'
import worker from './worker.mjs'
const db=new DatabaseSync(':memory:')
db.exec(readFileSync(new URL('./schema.sql',import.meta.url),'utf8'))
const env={OWNER:'owner@example.org',AUD:'demo',ISSUER:'https://test.invalid',DB:{
 prepare(sql){return {bind(...args){return {run:()=>db.prepare(sql).run(...args),all:()=>({results:db.prepare(sql).all(...args)})}},all(){return this.bind().all()}}},
 batch(stmts){return stmts.map(s=>s.all())}
}}
const site='https://crawl.webline.cloud',demo='https://demo.crawl.webline.cloud'
const post=async(origin=site)=>{
 const body=new URLSearchParams({name:'<b>test</b>',email:'request@example.org',purpose:'Review SEO'})
 return (await worker.fetch(new Request(site+'/request-demo',{method:'POST',headers:{origin,'content-length':String(body.toString().length)},body}),env)).status
}
assert.equal(await post('https://other.invalid'),400)
for(let i=0;i<5;i++)assert.equal(await post(),200)
assert.equal(await post(),429)
assert.equal(db.prepare('SELECT count(*) n FROM requests').get().n,1)
const {privateKey,publicKey}=await crypto.subtle.generateKey({name:'RSASSA-PKCS1-v1_5',modulusLength:2048,publicExponent:new Uint8Array([1,0,1]),hash:'SHA-256'},true,['sign','verify'])
global.fetch=async()=>Response.json({keys:[{...await crypto.subtle.exportKey('jwk',publicKey),kid:'test'}]})
const encode=x=>Buffer.from(JSON.stringify(x)).toString('base64url')
async function token(fields={}){
 const input=encode({alg:'RS256',kid:'test'})+'.'+encode({aud:['demo'],iss:env.ISSUER,type:'app',email:env.OWNER,exp:Date.now()/1000+60,...fields})
 return input+'.'+Buffer.from(await crypto.subtle.sign('RSASSA-PKCS1-v1_5',privateKey,Buffer.from(input))).toString('base64url')
}
const get=(jwt,path='/')=>worker.fetch(new Request(demo+path,{headers:{'cf-access-jwt-assertion':jwt}}),env)
const owner=await token(),visitor=await token({email:'visitor@example.org'})
for(const bad of ['',owner+'xx',await token({aud:['other']}),await token({exp:1})])assert.equal((await get(bad)).status,403)
assert.equal((await get(visitor,'/review')).status,404)
assert.match(await (await get(owner,'/review')).text(),/&lt;b&gt;/)
assert.match(await (await get(visitor)).text(),/Page inspector/)
console.log('Passed')
