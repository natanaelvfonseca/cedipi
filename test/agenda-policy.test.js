import test from "node:test";
import assert from "node:assert/strict";
import { evaluateAgendaPolicy, requireAgendaPolicy } from "../server/agenda-policy.js";
const now=Date.parse("2026-12-06T12:00:00Z");
const at=h=>new Date(now+h*3600000).toISOString();
const config=actions=>({production:true,raw:JSON.stringify({version:"synthetic-only",approved:true,actions})});
test("production fails closed until clinic approves an explicit policy",()=>{
  for(const action of ["availability","list","book","reschedule","cancel"]){
    assert.equal(evaluateAgendaPolicy(action,{}, {production:true,raw:""}).decision,"handoff");
  }
  assert.equal(evaluateAgendaPolicy("cancel",{}, {production:true,raw:"{"}).decision,"handoff");
});
test("synthetic 24h cancellation threshold: before, exact and after",()=>{
  const opts=config({cancel:{mode:"allow",minOriginalNoticeHours:24,lateAction:"deny"}});
  assert.equal(evaluateAgendaPolicy("cancel",{now,originalStart:at(23.99)},opts).decision,"deny");
  assert.equal(evaluateAgendaPolicy("cancel",{now,originalStart:at(24)},opts).decision,"allow");
  assert.equal(evaluateAgendaPolicy("cancel",{now,originalStart:at(25)},opts).decision,"allow");
  assert.throws(()=>requireAgendaPolicy("cancel",{now,originalStart:at(2)},opts),e=>e.code==="agenda_policy_notice");
});
test("different policies for booking, rescheduling, availability and personal appointment lookup",()=>{
  const opts=config({availability:{mode:"allow"},list:{mode:"allow"},book:{mode:"allow",minTargetNoticeHours:2},reschedule:{mode:"allow",minOriginalNoticeHours:24,minTargetNoticeHours:2},cancel:{mode:"handoff"}});
  assert.equal(evaluateAgendaPolicy("book",{now,targetStart:at(1)},opts).decision,"handoff");
  assert.equal(evaluateAgendaPolicy("reschedule",{now,originalStart:at(3),targetStart:at(48)},opts).decision,"handoff");
  assert.equal(evaluateAgendaPolicy("reschedule",{now,originalStart:at(25),targetStart:at(3)},opts).decision,"allow");
  assert.equal(evaluateAgendaPolicy("availability",{},opts).decision,"allow");
  assert.equal(evaluateAgendaPolicy("list",{},opts).decision,"allow");
  assert.equal(evaluateAgendaPolicy("cancel",{},opts).decision,"handoff");
});
test("fee review and missing context never grant automatic permission",()=>{
  const opts=config({cancel:{mode:"allow",feeReview:true},reschedule:{mode:"allow",minOriginalNoticeHours:24}});
  assert.equal(evaluateAgendaPolicy("cancel",{},opts).code,"agenda_policy_fee_review");
  assert.equal(evaluateAgendaPolicy("reschedule",{now},opts).code,"agenda_policy_context_missing");
});
