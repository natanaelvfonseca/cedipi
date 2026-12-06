import test from "node:test";
import assert from "node:assert/strict";
import {createLaraTestReplyGate} from "../server/lara-test-mode.js";

const allowed="5511999994125";
const other="5511999999999";

test("opt-in test gate allows only the preconfigured phone with per-contact permission", async () => {
 const queried=[];
 const gate=createLaraTestReplyGate({
  allowWhileGlobalPaused:true,testMode:true,allowedPhone:allowed,
  regularGate:async()=>false,
  contactEnabled:async phone=>{queried.push(phone);return true;},
 });
 assert.equal(await gate(allowed),true);
 assert.equal(await gate(other),false);
 assert.deepEqual(queried,[allowed]);
});
test("individual pause still blocks the authorized test contact", async () => {
 const gate=createLaraTestReplyGate({
  allowWhileGlobalPaused:true,testMode:true,allowedPhone:allowed,
  contactEnabled:async()=>false,
 });
 assert.equal(await gate(allowed),false);
});
test("override off uses standard global control and cannot be enabled outside test mode", async () => {
 const gate=createLaraTestReplyGate({
  allowWhileGlobalPaused:false,testMode:true,allowedPhone:allowed,
  regularGate:async()=>false,
 });
 assert.equal(await gate(allowed),false);
 assert.throws(()=>createLaraTestReplyGate({
  allowWhileGlobalPaused:true,testMode:false,allowedPhone:allowed,
 }),/allowlisted/);
 assert.throws(()=>createLaraTestReplyGate({
  allowWhileGlobalPaused:true,testMode:true,allowedPhone:"not-a-phone",
 }),/allowlisted/);
});
