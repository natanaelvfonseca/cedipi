import test from "node:test";
import assert from "node:assert/strict";
import {createLaraWebhookHandler} from "../server/lara-webhook.js";
import {createLaraWorker} from "../server/lara-worker-service.js";
const phone="5511999999999",secret="x".repeat(40);
function request(p){return {get:()=>secret,body:{event:"messages.upsert",instance:"Cedipi",data:{key:{id:"test-1",fromMe:false,remoteJid:p+"@s.whatsapp.net"},message:{conversation:"Olá"}}}};}
function response(){return {code:0,body:null,status(n){this.code=n;return this;},json(b){this.body=b;return this;}};}
test("live test ingress fails closed without valid test contact and never queues others",async()=>{
 let queued=[];
 const options={enabled:true,secret,testMode:true,enqueue:async e=>{queued.push(e.phone);return {duplicate:false};}};
 const missing=createLaraWebhookHandler({...options,allowedPhone:""});let res=response();
 await missing(request(phone),res);assert.equal(res.code,503);assert.deepEqual(queued,[]);
 const handler=createLaraWebhookHandler({...options,allowedPhone:phone});res=response();
 await handler(request("5511888888888"),res);assert.equal(res.code,202);assert.equal(res.body.ignored,true);assert.deepEqual(queued,[]);
 res=response();await handler(request(phone),res);assert.equal(res.code,202);assert.deepEqual(queued,[phone]);
});
test("worker cannot start real test with empty or invalid allowlist",async()=>{
 for(const allowedPhone of [null,"","invalid"]){
  const worker=createLaraWorker({enabled:true,cutoverConfirmed:true,testMode:true,allowedPhone,controlBackend:"database",repo:{claimNextLaraJob:async()=>assert.fail("must not claim")}});
  assert.equal((await worker.runOnce()).status,"configuration_error");
 }
});
