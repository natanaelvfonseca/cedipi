import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { normalizeAgendaRules } from "../server/agenda-policy-repository.js";
import { createPutAgendaPolicyHandler } from "../server/agenda-policy-handlers.js";
const rules=()=>Object.fromEntries(["availability","list","book","reschedule","cancel"].map(a=>[a,{mode:"handoff"}]));
test("agenda policy accepts independent rules and refuses unsupported or malformed fields",()=>{
  const good=rules();good.cancel={mode:"allow",minOriginalNoticeHours:24,lateAction:"deny",feeReview:true};
  assert.deepEqual(normalizeAgendaRules(good),good);
  assert.throws(()=>normalizeAgendaRules({...good,book:{mode:"allow",minOriginalNoticeHours:24}}),/invalid_policy/);
  assert.throws(()=>normalizeAgendaRules({...good,cancel:{mode:"allow",minOriginalNoticeHours:-1}}),/invalid_policy/);
  assert.throws(()=>normalizeAgendaRules({...good,list:{mode:"allow",feeReview:true}}),/invalid_policy/);
});
test("admin policy endpoint obtains actor from authenticated session and rejects stale revisions",async()=>{
  let observed;const res={statusCode:200,status(n){this.statusCode=n;return this},json(body){this.body=body;return this}};
  const req={auth:{user:{id:"admin-id"}},body:{revision:1,actions:rules(),approve:false,actorId:"forged"}};
  await createPutAgendaPolicyHandler(async input=>{observed=input;return {revision:2}})(req,res);
  assert.equal(observed.actorId,"admin-id");assert.equal(observed.approve,false);assert.equal(res.body.policy.revision,2);
  await createPutAgendaPolicyHandler(async()=>{throw Error("policy_conflict")})(req,res);
  assert.equal(res.statusCode,409);
});
test("navigation and UI expose admin-only policy controls with separate draft and approval",async()=>{
  const page=await readFile(new URL("../app/page.tsx",import.meta.url),"utf8");
  const ui=await readFile(new URL("../app/agenda-policies.tsx",import.meta.url),"utf8");
  const routes=await readFile(new URL("../server/app.js",import.meta.url),"utf8");
  assert.match(page,/id: "agenda-policies" as const, label: "Regras de Agendamento", icon: FileText, adminOnly: true/);
  assert.match(page,/<AgendaPolicies/);
  assert.match(ui,/Salvar rascunho/);assert.match(ui,/Aprovar e aplicar regras/);
  assert.match(routes,/app.get\("\/api\/agenda\/policies", requireAdmin/);
  assert.match(routes,/app.put\("\/api\/agenda\/policies", requireAdmin/);
});
