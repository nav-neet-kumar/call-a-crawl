import test from 'node:test';
import assert from 'node:assert/strict';
import {publicIPv4,publicFetch} from './fetch.mjs';
test('reject nonpublic and reserved IPv4',()=>{for(const ip of ['127.0.0.1','10.0.0.1','169.254.169.254','192.168.1.1','172.16.0.1','100.64.0.1','0.0.0.0','224.0.0.1','255.255.255.255','::1','::ffff:127.0.0.1','192.0.2.1'])assert.equal(publicIPv4(ip),false,ip);assert.equal(publicIPv4('8.8.8.8'),true);});
test('reject unsafe URL forms',async()=>{for(const url of ['http://example.com','https://localhost','https://127.0.0.1','https://example.com:8443','https://user@example.com'])await assert.rejects(publicFetch(url));});
test('reject mixed DNS answers before connecting',async()=>{await assert.rejects(publicFetch('https://example.com',{resolve:async()=>[{address:'8.8.8.8'},{address:'127.0.0.1'}]}),/Non-public/);});
