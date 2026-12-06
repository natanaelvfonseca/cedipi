import assert from "node:assert/strict";
import test from "node:test";
import {
  createCedipiClinicalAssistant, findOfficialExamMatches,
  parseDay, examOverview,
} from "../server/cedipi-clinical-assistant.js";

const knownDate=new Date("2026-11-14T12:00:00Z");
const exam={
  code:"ultrassom-de-tireoide",name:"Ultrassom de tireoide",
  category:"ultrasound",price_cents:21000,duration_minutes:15,
  doctor_names:["Danilo","Wagner"],medical_approval:false,
  doctor_review:false,add_on_only:false,preparation:"Não necessita de preparo",
  notes:null,
};
const doppler={...exam,code:"ultrassom-de-tireoide-com-doppler",
  name:"Ultrassom de tireoide com doppler",price_cents:26000,duration_minutes:20};
const morfo={...exam,code:"ultrassom-obstetrico-morfologico-2o-trimestre",
  name:"Ultrassom obstétrico morfológico 2º trimestre",price_cents:45000,
  duration_minutes:40,doctor_names:["Danilo"]};
const paaf={...exam,code:"paaf-de-tireoide",name:"PAAF de tireoide",
  category:"procedure",price_cents:64000,duration_minutes:20,
  doctor_names:["Danilo"],medical_approval:true,doctor_review:true};
const unknown={...paaf,code:"core-biopsy-de-partes-moles",
  name:"Core-Biopsy de partes moles",duration_minutes:null,price_cents:86000};
const all=[exam,doppler,morfo,paaf,unknown];

function testAssistant() {
 const sessions=new Map(),requests=[];
 const calls={slotQueries:0};
 const fakeRepo={
  listOfficialExams:async()=>all,
  readLaraSession:async(phone)=>sessions.get(phone)??{phone,state:"idle"},
  saveLaraSession:async(phone,state)=>{sessions.set(phone,{...state,updated_at:new Date()});return state;},
  listProposedExamTimes:async(input)=>{
   calls.slotQueries++;
   assert.equal(input.exam.code,exam.code);
   assert.equal(input.date,"2026-11-17");
   return [
     {doctor:"Danilo",start:"2026-11-17T12:00:00.000Z",end:"2026-11-17T12:15:00.000Z",verified:false},
     {doctor:"Wagner",start:"2026-11-17T13:00:00.000Z",end:"2026-11-17T13:15:00.000Z",verified:false},
   ];
  },
  createBookingRequest:async(r)=>{requests.push(r);return {id:"id",status:r.status};},
  readOfficialDocument:async()=>"Agenda Dr Danilo...",
 };
 const assistant=createCedipiClinicalAssistant({repo:fakeRepo,now:()=>knownDate,nativeEnabled:false});
 const ask=(text,phone="5511999999999")=>assistant.answer({phone,batch:[{body:text}]});
 return {ask,assistant,sessions,requests,calls};
}

test("catalog matcher distinguishes Doppler, PAAF and morphology precisely",()=>{
 assert.deepEqual(findOfficialExamMatches("Qual o valor ultrassom de tireoide?",all).map(e=>e.code),[exam.code]);
 assert.deepEqual(findOfficialExamMatches("Preço do ultrassom de tireoide com doppler",all).map(e=>e.code),[doppler.code]);
 assert.deepEqual(findOfficialExamMatches("PAAF de tireoide",all).map(e=>e.code),[paaf.code]);
 assert.deepEqual(findOfficialExamMatches("ultrassom morfológico 2º trimestre",all).map(e=>e.code),[morfo.code]);
 assert.deepEqual(findOfficialExamMatches(
   "Qual o valor e duração do ultrassom de tireoide?",all
 ).map(e=>e.code),[exam.code]);
 assert.deepEqual(findOfficialExamMatches(
   "Quanto tempo demora o ultrassom de tireoide?",all
 ).map(e=>e.code),[exam.code]);
 assert.equal(findOfficialExamMatches("Qual é o endereço?",all).length,0);
});

test("clinic calendar parses explicit date, tomorrow, rejects invalid and out of range",()=>{
 assert.equal(parseDay("17/11/2026",knownDate),"2026-11-17");
 assert.equal(parseDay("amanhã",knownDate),"2026-11-15");
 assert.equal(parseDay("40/11/2026",knownDate),null);
 assert.equal(parseDay("21/12/2027",knownDate),null);
});

test("catalog answers prices from source and deposits without exposing Pix",async()=>{
 const {ask}=testAssistant();
 const response=await ask("Qual o preço do ultrassom de tireoide?");
 assert.match(response.text,/R\$\s?210,00/);
 assert.match(response.text,/15 minutos/);
 assert.doesNotMatch(response.text,/498\.836/);
 assert.match(examOverview(morfo),/R\$\s?90,00/);
 assert.match(examOverview(paaf),/aprovação médica/);
});

test("booking is conversational but never confirms an unverified Google Calendar",async()=>{
 const {ask,requests,calls,sessions}=testAssistant();
 let r=await ask("Quero agendar ultrassom de tireoide");
 assert.match(r.text,/qual.*data/i);
 r=await ask("17/11/2026");
 assert.match(r.text,/horários disponíveis na agenda CEDIPI/);
 assert.equal(calls.slotQueries,1);
 assert.equal(sessions.get("5511999999999").state,"awaiting_slot");
 r=await ask("1");
 assert.match(r.text,/nome e sobrenome/);
 r=await ask("Maria Silva");
 assert.match(r.text,/ainda não está reservado/i);
 r=await ask("sim");
 assert.equal(r.handoffReason,"booking_review");
 assert.match(r.text,/ainda não é um agendamento confirmado/);
 assert.equal(requests.length,1);
 assert.equal(requests[0].status,"needs_verification");
 assert.equal(requests[0].patientName,"Maria Silva");
 assert.equal(requests[0].start,"2026-11-17T12:00:00.000Z");
});

test("medication, endometriosis prep and encaixes always go to human",async()=>{
 const {ask}=testAssistant();
 let r=await ask("Uso AAS, devo suspender antes da biópsia?");
 assert.equal(r.handoffReason,"medication_or_special_prep");
 assert.doesNotMatch(r.text,/suspenda|pare de tomar/i);
 r=await ask("Qual dose de macrogol para endometriose?");
 assert.equal(r.handoffReason,"medication_or_special_prep");
 r=await ask("preciso encaixar para amanhã");
 assert.equal(r.handoffReason,"scheduling_exception");
});

test("PAAF needs medical approval; unknown core biopsy duration cannot self-book",async()=>{
 const {ask}=testAssistant();
 let r=await ask("Qual o valor de PAAF de tireoide?");
 assert.match(r.text,/R\$\s?640,00/);
 r=await ask("Quero agendar Core-Biopsy de partes moles");
 assert.equal(r.handoffReason,"exam_needs_review");
});

test("Pix key is never disclosed on speculative booking or payment inquiry",async()=>{
 const {ask}=testAssistant();
 let r=await ask("Qual a chave pix para agendamento?");
 assert.doesNotMatch(r.text,/498\.836/);
 r=await ask("Quero agendar ultrassom de tireoide");
 r=await ask("17/11/2026");
 r=await ask("1");
 r=await ask("Maria Silva");
 r=await ask("sim");
 assert.doesNotMatch(r.text,/498\.836/);
});

test("audio/photo proof routes to reception without pretending to verify",async()=>{
 const {ask}=testAssistant();
 let r=await ask("Imagem recebida (requer conferência humana)");
 assert.equal(r.handoffReason,"document_review");
 r=await ask("Comprovante do pix anexado");
 assert.equal(r.handoffReason,"document_review");
});

test("free-form nonclinical questions may use grounded OpenAI fallback only with a key",async()=>{
 const {ask}=testAssistant();
 const noKey=await ask("Vocês têm estacionamento coberto?");
 assert.equal(noKey.handoffReason,"unknown_information");
 const assistant=createCedipiClinicalAssistant({
   modelConfigured:true,
   repo:{
     listOfficialExams:async()=>all,
     readLaraSession:async(phone)=>({phone,state:"idle"}),
   },
 });
 assert.equal(await assistant.answer({
   phone:"5511999999999",batch:[{body:"Vocês têm estacionamento coberto?"}],
 }),null);
});

test("native calendar confirms below R$400 and collects Pix only after paid slot reservation",async()=>{
 const {ask,requests}=testAssistant();
 // The existing injected catalog still runs in conservative legacy test mode.
 const sessions=new Map();
 const docs=[];
 const assistant=createCedipiClinicalAssistant({
   now:()=>knownDate,nativeEnabled:true,requireMedicalOrder:false,
   repo:{
     listOfficialExams:async()=>all,
     readLaraSession:async(phone)=>sessions.get(phone)??{phone,state:"idle"},
     saveLaraSession:async(phone,state)=>{sessions.set(phone,state);return state},
     listProposedExamTimes:async()=>[
       {doctor:"Danilo",start:"2026-11-17T12:00:00.000Z",end:"2026-11-17T12:15:00.000Z"},
     ],
     readOfficialDocument:async()=>null,
     createBookingRequest:async()=>{throw Error("legacy fallback forbidden");},
   },
   nativeBooking:async input=>{
     docs.push(input);
     return {status:"confirmed",doctor:"Danilo",start:input.start,
       depositCents:0};
   },
 });
 const tell=async q=>assistant.answer({phone:"5511999999999",batch:[{body:q}]});
 await tell("Quero agendar ultrassom de tireoide");
 await tell("17/11/2026");
 await tell("1");
 await tell("Maria Silva");
 const result=await tell("sim");
 assert.match(result.text,/Agendamento confirmado na agenda CEDIPI/);
 assert.equal(result.handoffReason,null);
 assert.equal(docs.length,1);
 assert.equal(requests.length,0);
});

test("native payment reservation never exposes a Pix key before slot confirmation",async()=>{
 const sessions=new Map();
 const order=[];
 const assistant=createCedipiClinicalAssistant({
   now:()=>knownDate,nativeEnabled:true,requireMedicalOrder:false,
   repo:{
     listOfficialExams:async()=>all,
     readLaraSession:async phone=>sessions.get(phone)??{phone,state:"idle"},
     saveLaraSession:async(phone,state)=>{sessions.set(phone,state);return state},
     listProposedExamTimes:async()=>[
       {doctor:"Danilo",start:"2026-11-17T12:00:00.000Z",end:"2026-11-17T12:40:00.000Z"},
     ],
     readOfficialDocument:async()=>null,
   },
   nativeBooking:async input=>{
     order.push("reserved");
     return {status:"awaiting_payment_proof",doctor:"Danilo",
       start:input.start,depositCents:9000};
   },
 });
 const ask=async q=>assistant.answer({phone:"5511999999999",batch:[{body:q}]});
 await ask("Quero agendar ultrassom obstétrico morfológico 2º trimestre");
 await ask("17/11/2026");
 await ask("1");
 await ask("Maria Silva");
 const result=await ask("sim");
 assert.equal(order[0],"reserved");
 assert.match(result.text,/Pré-reserva/);
 assert.equal(result.handoffReason,"payment_review");
 assert.doesNotMatch(result.text,/\d{3}\.\d{3}\.\d{3}-\d{2}/);
});

test("WhatsApp medical-order PDF starts scheduling without another command or button",async()=>{
 const {assistant,ask,sessions,requests}=testAssistant();
 const phone="5511999999999";
 let r=await assistant.handleMedicalOrder({
  phone,examNames:["Ultrassom de tireoide"],
 });
 assert.match(r.text,/Recebi seu pedido médico/);
 assert.match(r.text,/qual data você prefere/i);
 assert.equal(r.handoffReason,null);
 assert.equal(sessions.get(phone).state,"awaiting_date");
 assert.equal(sessions.get(phone).exam_code,exam.code);
 r=await ask("17/11/2026");
 assert.match(r.text,/horários disponíveis na agenda CEDIPI/);
 r=await ask("1");
 assert.match(r.text,/nome e sobrenome/);
 r=await ask("Maria Silva");
 assert.match(r.text,/sim.*não/);
 r=await ask("sim");
 assert.equal(requests.length,1);
 assert.equal(requests[0].exam.code,exam.code);
 assert.equal(requests[0].patientName,"Maria Silva");
});

test("Medical order with multiple exams asks which before offering times",async()=>{
 const {assistant,ask,sessions}=testAssistant();
 const phone="5511999999999";
 let r=await assistant.handleMedicalOrder({
  phone,examNames:["Ultrassom de tireoide","Ultrassom de tireoide com doppler"],
 });
 assert.match(r.text,/Qual deles deseja agendar primeiro/);
 assert.match(r.text,/1\. Ultrassom de tireoide/);
 assert.match(r.text,/2\. Ultrassom de tireoide com doppler/);
 assert.equal(sessions.get(phone).state,"awaiting_exam");
 r=await ask("2");
 assert.match(r.text,/doppler/i);
 assert.equal(sessions.get(phone).exam_code,doppler.code);
 assert.equal(sessions.get(phone).state,"awaiting_date");
});

test("Unknown, ambiguous and incomplete orders never reserve invented procedures",async()=>{
 const {assistant,sessions}=testAssistant();
 const phone="5511999999999";
 const unknownOrder=await assistant.handleMedicalOrder({
  phone,examNames:["Procedimento inexistente na clínica"],
 });
 assert.match(unknownOrder.text,/não consegui relacionar/i);
 assert.equal(sessions.get(phone).state,"awaiting_exam");
 const incomplete=await assistant.handleMedicalOrder({
  phone,examNames:["Core-Biopsy de partes moles"],
 });
 assert.equal(incomplete.handoffReason,"exam_needs_review");
});

test("native intake follows the original medical-order, name, day, period and earliest-slot sequence",async()=>{
 const phone="5511999999999"; let session={state:"idle",medical_order_codes:[]};let bookings=0,queries=0;
 const assistant=createCedipiClinicalAssistant({
  now:()=>knownDate,nativeEnabled:true,requireMedicalOrder:true,modelConfigured:false,
  repo:{
   listOfficialExams:async()=>all,
   readLaraSession:async()=>session,
   saveLaraSession:async(_p,changes)=>{session={...changes,medical_order_codes:changes.state==="idle"?[]:changes.medical_order_codes??session.medical_order_codes};},
   listProposedExamTimes:async input=>{queries++;assert.equal(input.period,"morning");assert.equal(input.exam.code,exam.code);return [{doctor:"Danilo",start:"2026-11-17T12:00:00.000Z",end:"2026-11-17T12:15:00.000Z"},{doctor:"Danilo",start:"2026-11-17T13:00:00.000Z",end:"2026-11-17T13:15:00.000Z"}];},
  },
  nativeBooking:async input=>{bookings++;assert.equal(input.patientName,"Maria Silva");assert.equal(input.start,"2026-11-17T13:00:00.000Z");return {status:"confirmed",doctor:"Danilo",start:input.start,depositCents:0};},
 });
 const ask=body=>assistant.answer({phone,batch:[{body}]});
 assert.match((await ask("Quero agendar")).text,/Qual exame/);
 assert.match((await ask("Ultrassom de tireoide")).text,/PDF/);
 assert.equal(queries,0);
 assert.match((await assistant.handleMedicalOrder({phone,examNames:[exam.name]})).text,/nome completo/);
 assert.match((await ask("Maria Silva")).text,/Qual dia/);
 assert.match((await ask("17/11/2026")).text,/manhã ou à tarde/);
 const first=await ask("manhã");
 assert.match(first.text,/09:00/);assert.doesNotMatch(first.text,/10:00/);
 assert.match((await ask("não")).text,/10:00/);
 assert.match((await ask("sim")).text,/Confirma/);assert.equal(bookings,0);
 assert.match((await ask("sim")).text,/Agendamento confirmado/);assert.equal(bookings,1);
});


test("medical order cannot authorize an incomplete or mismatched catalog procedure",async()=>{
 const {assistant,sessions,requests}=testAssistant();
 const phone="5511999999999";
 for(const examNames of [["tireoide"],["Ultrassom de tireoide","exame desconhecido"],[]]){
  const result=await assistant.handleMedicalOrder({phone,examNames});
  assert.equal(result.handoffReason,"exam_needs_review");
  assert.deepEqual(sessions.get(phone).medical_order_codes,[]);
  assert.equal(requests.length,0);
 }
});

test("native intake does not disclose unrequested prices, duration or insurance amounts",async()=>{
 const {sessions}=testAssistant();
 const assistant=createCedipiClinicalAssistant({
  nativeEnabled:true,requireMedicalOrder:true,modelConfigured:false,now:()=>knownDate,
  repo:{listOfficialExams:async()=>all,readLaraSession:async p=>sessions.get(p)??{state:"idle"},
   saveLaraSession:async(p,s)=>sessions.set(p,s)},
 });
 const ask=body=>assistant.answer({phone:"5511999999999",batch:[{body}]});
 assert.doesNotMatch((await ask("Ultrassom de tireoide")).text,/R\$|15 minutos/);
 assert.match((await ask("Qual o valor do ultrassom de tireoide?")).text,/210,00/);
 assert.doesNotMatch((await ask("Quanto tempo demora o ultrassom de tireoide?")).text,/15 minutos/);
 const insurance=await ask("Qual o valor do ultrassom de tireoide pelo convênio?");
 assert.equal(insurance.handoffReason,"insurance_review");
 assert.doesNotMatch(insurance.text,/R\$/);
 assert.equal((await ask("Preciso da nota fiscal")).handoffReason,"invoice_review");
 assert.equal((await ask("Dor no peito, tenho convênio")).handoffReason,"urgent");
});
