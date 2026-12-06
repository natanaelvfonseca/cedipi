import test from "node:test";
import assert from "node:assert/strict";
import { getDatabasePool,closeDatabasePool } from "../server/database.js";
import { listAvailability } from "../server/scheduling-repository.js";
import { createAppointmentsService } from "../server/appointments-service.js";
test("native staff panel uses only PostgreSQL and protects concurrent reservations", {skip:process.env.CEDIPI_PANEL_TEST_DB!=="isolated"||!process.env.DATABASE_URL},async()=>{
  const pool=getDatabasePool();
  try {
    const day=new Date(Date.now()+21*86400000);
    while(day.getUTCDay()!==2)day.setUTCDate(day.getUTCDate()+1);
    const date=day.toISOString().slice(0,10);
    const slots=await listAvailability({date,doctor:"Wagner"});
    const slot=slots.find(s=>s.status==="available");
    assert.ok(slot);
    const service=createAppointmentsService({mode:"native",schedule:async()=>assert.fail("external call"),confirm:async()=>assert.fail("external confirmation")});
    const base={doctorId:slot.doctor.id,slotId:slot.id,exam:"Synthetic panel test"};
    const make=phone=>service.createAppointment({...base,patient:{name:"Synthetic panel patient",phone,email:null}});
    const results=await Promise.allSettled([make("5511999800901"),make("5511999800902")]);
    const successes=results.filter(r=>r.status==="fulfilled"),failures=results.filter(r=>r.status==="rejected");
    assert.equal(successes.length,1);assert.equal(failures.length,1);
    assert.equal(failures[0].reason.code,"slot_already_occupied");
    const appointment=successes[0].value.appointment;
    assert.equal(appointment.status,"confirmed");
    const row=(await pool.query("SELECT status,external_provider,external_event_id FROM appointments WHERE id=$1",[appointment.id])).rows[0];
    assert.equal(row.status,"confirmed");assert.equal(row.external_provider,null);assert.equal(row.external_event_id,null);
    const events=await pool.query("SELECT event_type,actor FROM cedipi_appointment_events WHERE appointment_id=$1",[appointment.id]);
    assert.deepEqual(events.rows,[{event_type:"created",actor:"panel"}]);
    assert.equal((await listAvailability({date,doctor:"Wagner"})).find(s=>s.id===slot.id).status,"booked");
  }finally{await closeDatabasePool();}
});
