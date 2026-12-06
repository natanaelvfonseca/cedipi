import test from "node:test";
import assert from "node:assert/strict";
import {isLiveProductionEnvironment,requireStoredAgendaPolicy} from "../server/agenda-policy.js";
import {reserveNativeClinicAppointment,NativeCalendarError} from "../server/native-calendar.js";

test("deployed production refuses unapproved rules even in limited test mode", async () => {
 const saved=Object.fromEntries(["NODE_ENV","LARA_PRODUCTION_MODE","CEDIPI_NATIVE_CALENDAR_VERIFIED","CEDIPI_AGENDA_POLICY_JSON"].map(k=>[k,process.env[k]]));
 try {
  process.env.NODE_ENV="production";
  process.env.LARA_PRODUCTION_MODE="false";
  process.env.CEDIPI_NATIVE_CALENDAR_VERIFIED="false";
  delete process.env.CEDIPI_AGENDA_POLICY_JSON;
  assert.equal(isLiveProductionEnvironment(),true);
  const mockDb={query:async()=>({rows:[{active:null}]})};
  await assert.rejects(requireStoredAgendaPolicy("availability",{},mockDb),
   e=>e.code==="agenda_policy_pending"&&e.decision.decision==="handoff");
  await assert.rejects(reserveNativeClinicAppointment({
    phone:"5511999999999",
    exam:{code:"synthetic-test",duration_minutes:20,price_cents:22000},
    date:"2026-12-10",start:"2026-12-10T15:00:00.000Z",
    doctor:"Test Doctor",patientName:"Test Patient",
   }), e=>e instanceof NativeCalendarError&&e.code==="calendar_not_verified");
 }finally{for(const [k,v] of Object.entries(saved)){if(v===undefined)delete process.env[k];else process.env[k]=v;}}
});
