import test from "node:test";
import assert from "node:assert/strict";
import { createCedipiClinicalAssistant } from "../server/cedipi-clinical-assistant.js";
import { NativeCalendarError } from "../server/native-calendar.js";

const phone="5511999999999";
const exam={code:"synthetic",name:"Exame fictício",doctor_names:["Wagner"],duration_minutes:20};
const b={id:"11111111-1111-1111-1111-111111111111",exam:exam.name,doctor:"Wagner",start:"2026-11-17T12:00:00Z",revision:1};
const slot={doctor:"Wagner",start:"2026-11-18T13:00:00Z"};
function setup({bookings=[b],failure=null}={}){
  const sessions=new Map(), calls=[];
  const repo={
    listOfficialExams:async()=>[exam],
    readLaraSession:async p=>sessions.get(p)??{state:"idle"},
    saveLaraSession:async(p,s)=>sessions.set(p,s),
    listProposedExamTimes:async input=>{
      assert.equal(input.doctorName,"Wagner");assert.equal(input.date,"2026-11-18");return [slot];
    },
  };
  const assistant=createCedipiClinicalAssistant({repo,nativeEnabled:true,modelConfigured:false,
    now:()=>new Date("2026-11-14T12:00:00Z"),
    nativeAgendaActions:{
      listAppointments:async ({phone:p})=>{assert.equal(p,phone);return bookings;},
      changeAppointment:async input=>{calls.push(input);if(failure)throw new NativeCalendarError(failure);return {...b,start:input.start??b.start,status:input.action==="cancel"?"cancelled":"confirmed"};},
    },
  });
  return {ask:(body,p=phone)=>assistant.answer({phone:p,batch:[{body}]}),calls,sessions};
}
test("Lara lists appointments and only cancels after explicit confirmation",async()=>{
  const {ask,calls}=setup();
  assert.match((await ask("meus agendamentos")).text,/Exame fictício/);
  assert.match((await ask("quero cancelar")).text,/Confirma/);
  assert.equal(calls.length,0);
  assert.match((await ask("não")).text,/Nenhuma alteração/);
  assert.equal(calls.length,0);
  await ask("quero cancelar");
  assert.match((await ask("sim")).text,/Cancelamento confirmado/);
  assert.deepEqual(calls,[{phone,id:b.id,action:"cancel",expectedRevision:1,confirmed:true,start:undefined}]);
});
test("Lara reschedules only an offered slot after confirmation",async()=>{
  const {ask,calls}=setup();
  assert.match((await ask("quero remarcar")).text,/data/);
  assert.match((await ask("18/11/2026")).text,/Horários livres/);
  assert.match((await ask("1")).text,/Confirma remarcar/);
  assert.equal(calls.length,0);
  assert.match((await ask("sim")).text,/Remarcação confirmada/);
  assert.equal(calls[0].start,slot.start);
  assert.equal(calls[0].expectedRevision,1);
});
test("Lara never claims a conflicting reschedule succeeded",async()=>{
  const {ask,calls}=setup({failure:"slot_already_occupied"});
  await ask("remarcar");await ask("18/11/2026");await ask("1");
  const result=await ask("sim");
  assert.match(result.text,/Nenhuma alteração foi confirmada/);
  assert.doesNotMatch(result.text,/Remarcação confirmada/);
  assert.equal(calls.length,1);
});
test("Lara refuses to expose appointments to an unverified contact format",async()=>{
  const {ask,calls}=setup();
  const response=await ask("meus agendamentos","123456789012345");
  assert.equal(response.handoffReason,"identity_review");
  assert.equal(calls.length,0);
});
test("Lara asks which booking to cancel, never trusts an arbitrary patient identifier",async()=>{
  const other={...b,id:"22222222-2222-2222-2222-222222222222"};
  const {ask,calls}=setup({bookings:[b,other]});
  assert.match((await ask("cancelar")).text,/Qual agendamento/);
  await ask("2");assert.equal(calls.length,0);
  await ask("sim");assert.equal(calls[0].id,other.id);
});
