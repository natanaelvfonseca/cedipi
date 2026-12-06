import assert from "node:assert/strict";
import test from "node:test";
import {createLaraAudioService,validateLaraAudio,MAX_AUDIO_BYTES} from "../server/lara-audio-service.js";
import {createLaraWorker} from "../server/lara-worker-service.js";
import {createCedipiClinicalAssistant} from "../server/cedipi-clinical-assistant.js";

const phone="5511999999999",jid=phone+"@s.whatsapp.net";
const ogg=Buffer.from("OggS test fixture");
const attachment={buffer:ogg,contentType:"audio/ogg; codecs=opus"};
test("voice notes use native multipart transcription in Portuguese, never disk",async()=>{
 const service=createLaraAudioService({apiKey:"test-key",mediaClient:{getMedia:async(j,id)=>{
  assert.equal(j,jid);assert.equal(id,"voice-1");return attachment;
 }},fetchImpl:async(url,opts)=>{
  assert.match(url,/audio\/transcriptions$/);
  assert.equal(opts.body.get("language"),"pt");
  assert.equal(opts.body.get("file").name,"mensagem.ogg");
  assert.deepEqual(Buffer.from(await opts.body.get("file").arrayBuffer()),ogg);
  return Response.json({text:"Quero remarcar minha consulta."});
 }});
 assert.equal(await service.transcribe({phone,messageId:"voice-1",sourceJid:jid}),"Quero remarcar minha consulta.");
 await assert.rejects(service.transcribe({phone,messageId:"voice-1",sourceJid:"5588999999999@s.whatsapp.net"}),e=>e.status===403);
});
test("audio validator rejects mismatched, oversized and unsupported data",()=>{
 assert.equal(validateLaraAudio(attachment).ext,"ogg");
 assert.throws(()=>validateLaraAudio({buffer:Buffer.from("not audio"),contentType:"audio/ogg"}),e=>e.status===415);
 assert.throws(()=>validateLaraAudio({buffer:Buffer.alloc(MAX_AUDIO_BYTES+1),contentType:"audio/ogg"}),e=>e.status===413);
});
function workerFixture({transcribe,answer,rows}){
 let sent,history;
 const job={phone,lease_id:"414a66cd-a1ad-4429-981b-f79ea161972e"};
 const worker=createLaraWorker({
  enabled:true,cutoverConfirmed:true,controlBackend:"database",allowedPhone:phone,canReply:async()=>true,audioEnabled:true,
  repo:{claimNextLaraJob:async()=>job,claimLaraBatch:async()=>rows,hasNewerPendingMessages:async()=>false,
   countRecentLaraReplies:async()=>0,createLaraHandoff:async()=>assert.fail("unexpected handoff"),
   prepareLaraSend:async()=>true,finishLaraDelivery:async(_j,b)=>{history=b;},releaseLaraLease:async()=>{}},
  audioService:{transcribe},clinicalAssistant:{answer},
  evolutionFactory:()=>({sendText:async(_phone,text)=>{sent=text;return {key:{id:"reply"}};}}),
 });
 return {worker,result:()=>({sent,history})};
}
const voice={id:1,body:"Áudio recebido",message_id:"voice-1",remote_jid:jid,media_kind:"audio",attempts:1};
test("transcribed audio enters the same assistant and history in chronological order",async()=>{
 const fixture=workerFixture({rows:[voice,{id:2,body:"amanhã",media_kind:null}],transcribe:async()=>"Quero reagendar",
  answer:async({batch})=>{
   assert.deepEqual(batch.map(x=>x.body),["Quero reagendar","amanhã"]);
   assert.equal(batch[0].transcribedAudio,true);assert.equal(batch[0].id,1);
   return {text:"Qual agendamento?",handoffReason:null};
  }});
 assert.equal((await fixture.worker.runOnce()).status,"sent");
 assert.equal(fixture.result().history[0].body,"Quero reagendar");
 assert.equal(fixture.result().sent,"Qual agendamento?");
});
test("failed transcription asks for resend and never invokes appointment tools",async()=>{
 const fixture=workerFixture({rows:[voice],transcribe:async()=>{throw Error("unavailable");},answer:async()=>assert.fail("must not execute")});
 assert.equal((await fixture.worker.runOnce()).status,"sent");
 assert.match(fixture.result().sent,/não consegui entender/i);
 assert.equal(fixture.result().history[0].body,"Áudio recebido");
});
test("speech cannot finalize a new booking or change an existing booking",async()=>{
 const exam={code:"test",name:"Ultrassom de tireoide"};
 for(const offered_options of [null,{kind:"native_calendar_action_v1",step:"confirm",action:"cancel"}]){
  const assistant=createCedipiClinicalAssistant({
   nativeEnabled:true,requireMedicalOrder:true,modelConfigured:false,
   repo:{listOfficialExams:async()=>[exam],readLaraSession:async()=>({state:"awaiting_confirmation",exam_code:"test",offered_options}),
    saveLaraSession:async()=>assert.fail("must preserve pending confirmation")},
   nativeBooking:async()=>assert.fail("must not book"),
   nativeAgendaActions:{changeAppointment:async()=>assert.fail("must not change")},
  });
  const reply=await assistant.answer({phone,batch:[{body:"sim",transcribedAudio:true}]});
  assert.match(reply.text,/mensagem escrita/);
 }
});
