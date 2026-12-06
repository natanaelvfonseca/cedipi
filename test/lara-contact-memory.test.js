import test from "node:test";
import assert from "node:assert/strict";
import {readLaraContactMemory,createGetLaraContactMemoryHandler} from "../server/lara-contact-memory.js";
test("contact memory queries only the selected telephone, keeps patients distinct and does not expose stale intake",async()=>{
 const phone="5511999999999",calls=[];
 const pool={query:async(sql,args)=>{calls.push(args);return {rows:
  sql.includes("lara_conversation_state")?[{state:"awaiting_date",patient_name:"Old",updated_at:new Date(Date.now()-49*3600000)}]:
  sql.includes("FROM appointments")?[{patient_name:"Patient A"},{patient_name:"Patient B"}]:
  sql.includes("FROM lara_history")?[{total:52,last_at:new Date()}]:[]
 };}};
 const result=await readLaraContactMemory(phone,pool);
 assert.equal(result.current,null);
 assert.deepEqual(result.appointments.map(a=>a.patient_name),["Patient A","Patient B"]);
 assert.equal(result.history.total,52);
 assert.equal(calls.length,5);
 assert.ok(calls.every(args=>args.length===1&&args[0]===phone));
 await assert.rejects(readLaraContactMemory("invalid",pool),/invalid_phone/);
});
test("memory endpoint rejects group IDs and uses private no-store response",async()=>{
 let called=false,code=200,body;const headers={};
 const response={setHeader:(k,v)=>{headers[k]=v;},status(n){code=n;return this;},json(data){body=data;return this;}};
 const handler=createGetLaraContactMemoryHandler(async phone=>{called=true;return {phone};});
 await handler({params:{conversationId:"123456@g.us"}},response);
 assert.equal(code,400);assert.equal(called,false);
 await handler({params:{conversationId:"5511999999999@s.whatsapp.net"}},response);
 assert.equal(body.memory.phone,"5511999999999");assert.equal(headers["Cache-Control"],"private, no-store");
});
