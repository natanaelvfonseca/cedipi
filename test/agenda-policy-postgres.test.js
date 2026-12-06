import test from "node:test";
import assert from "node:assert/strict";
import { getDatabasePool,closeDatabasePool } from "../server/database.js";
import { readAgendaPolicy,writeAgendaPolicy } from "../server/agenda-policy-repository.js";
import { requireStoredAgendaPolicy } from "../server/agenda-policy.js";
test("isolated database stores draft, approval, revision and audit; native reads approved version", {skip:process.env.CEDIPI_POLICY_TEST_DB!=="isolated"||!process.env.DATABASE_URL},async()=>{
  const pool=getDatabasePool();
  try{
    const initial=await readAgendaPolicy(pool);
    assert.equal(initial.revision,0);
    const actions=Object.fromEntries(["availability","list","book","reschedule","cancel"].map(a=>[a,{mode:"allow"}]));
    actions.cancel={mode:"allow",minOriginalNoticeHours:24,lateAction:"deny"};
    const draft=await writeAgendaPolicy({revision:0,actions,approve:false,actorId:"synthetic-admin"},pool);
    assert.equal(draft.active,null);
    const active=await writeAgendaPolicy({revision:1,actions,approve:true,actorId:"synthetic-admin"},pool);
    assert.equal(active.active.version,"2");
    const now=Date.now(), start=new Date(now+3600000).toISOString();
    await assert.rejects(requireStoredAgendaPolicy("cancel",{originalStart:start,now},pool),e=>e.code==="agenda_policy_notice");
    const newActions={...actions,cancel:{mode:"allow"}};
    const next=await writeAgendaPolicy({revision:2,actions:newActions,approve:false,actorId:"synthetic-admin"},pool);
    assert.equal(next.active.version,"2");assert.equal(next.draft.version,"3");
    await assert.rejects(writeAgendaPolicy({revision:2,actions,approve:true,actorId:"synthetic-admin"},pool),/policy_conflict/);
    const history=await pool.query("SELECT action FROM cedipi_agenda_policy_history ORDER BY revision");
    assert.deepEqual(history.rows.map(r=>r.action),["draft","approve","draft"]);
  }finally{await closeDatabasePool();}
});
