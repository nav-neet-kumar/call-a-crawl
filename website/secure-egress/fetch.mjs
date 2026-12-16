import {lookup} from 'node:dns/promises';
import https from 'node:https';
import {BlockList,isIP} from 'node:net';
const blocked=new BlockList();
for(const [ip,bits] of [['0.0.0.0',8],['10.0.0.0',8],['100.64.0.0',10],['127.0.0.0',8],['169.254.0.0',16],['172.16.0.0',12],['192.0.0.0',24],['192.0.2.0',24],['192.88.99.0',24],['192.168.0.0',16],['198.18.0.0',15],['198.51.100.0',24],['203.0.113.0',24],['224.0.0.0',3]])blocked.addSubnet(ip,bits,'ipv4');
export function publicIPv4(ip){return isIP(ip)===4&&!blocked.check(ip,'ipv4');}
export async function publicFetch(value,{resolve=lookup,signal=AbortSignal.timeout(8000)}={}){
 const url=new URL(value);
 if(url.protocol!=='https:'||url.username||url.password||url.port||!/^([a-z0-9-]+\.)+[a-z]{2,}$/i.test(url.hostname))throw Error('Invalid public HTTPS URL');
 const records=await resolve(url.hostname,{all:true,family:4});
 if(!records.length||records.some(r=>!publicIPv4(r.address)))throw Error('Non-public destination');
 const ip=records[0].address;
 return new Promise((resolve,reject)=>{
 const req=https.request(url,{method:'GET',agent:false,family:4,autoSelectFamily:false,lookup:(_host,_options,cb)=>cb(null,ip,4),servername:url.hostname,rejectUnauthorized:true,signal,headers:{'User-Agent':'Call-a-Crawl/0.9 (+https://crawl.webline.cloud)','Accept':'text/html,text/plain','Accept-Encoding':'identity'}},res=>{
 const chunks=[];let size=0;
 res.on('data',chunk=>{size+=chunk.length;if(size>1048576){req.destroy(Error('Response too large'));return;}chunks.push(chunk);});
 res.on('error',reject);res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,body:Buffer.concat(chunks).toString('utf8')}));
 });req.on('error',reject);req.end();
 });
}
