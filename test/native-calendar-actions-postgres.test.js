import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { getDatabasePool,closeDatabasePool } from "../server/database.js";
import { reserveNativeClinicAppointment } from "../server/native-calendar.js";
import { listNativePatientAppointments,changeNativePatientAppointment } from "../server/native-calendar-actions.js";
test("native patient actions: ownership, confirmation, stale revision, atomic move, cancellation and history", {skip:!process.env.DATABASE_URL,timeout:50000},async()=>{
  const pool=getDatabasePool();
  const day=new Date(Date.now()+3*86400000);
  while(day.getUTCDay()!==2)day.setUTCDate(day.getUTCDate()+1);
  const date=day.toISOString().slice(0,10);
  const start=(min)=>new Date(Date.parse(date+"T12:00:00Z")+min*60000).toISOString();
  const phone="5511999800101",other="5511999800102",code="ci-actions-"+randomUUID();
  const exam={code,name:"Synthetic test",doctor_names:["Wagner"],duration_minutes:20,price_cents:20000,medical_approval:false,doctor_review:false,add_on_only:false};
  try{
    await pool.query("INSERT INTO cedipi_official_documents(source_number,filename,source_sha256,content) VALUES(3,'synthetic',repeat('0',64),'synthetic') ON CONFLICT DO NOTHING");
    await pool.query("INSERT INTO cedipi_exam_catalog(code,name,category,price_cents,duration_minutes,doctor_names,source_number) VALUES($1,$2,'ultrasound',20000,20,$3,3)",[code,exam.name,exam.doctor_names]);
    const book=(p,minute)=>reserveNativeClinicAppointment({phone:p,exam,date,start:start(minute),doctor:"Wagner",patientName:"Teste Agenda"},pool);
    const a=await book(phone,0);await book(other,20);
    const before=(await listNativePatientAppointments({phone},pool))[0];
    assert.equal(before.id,a.appointmentId);
    const action={phone,id:before.id,expectedRevision:before.revision,confirmed:true};
    await assert.rejects(changeNativePatientAppointment({...action,phone:other,action:"cancel"},pool),e=>e.code==="appointment_not_found");
    await assert.rejects(changeNativePatientAppointment({...action,confirmed:false,action:"cancel"},pool),e=>e.code==="invalid_action");
    await assert.rejects(changeNativePatientAppointment({...action,action:"reschedule",start:start(20)},pool),e=>e.code==="slot_already_occupied");
    assert.equal((await listNativePatientAppointments({phone},pool))[0].start,start(0));
    const moved=await changeNativePatientAppointment({...action,action:"reschedule",start:start(40)},pool);
    assert.equal(moved.start,start(40));assert.equal(moved.revision,before.revision+1);
    await assert.rejects(changeNativePatientAppointment({...action,action:"cancel"},pool),e=>e.code==="appointment_changed");
    const cancelled=await changeNativePatientAppointment({...action,expectedRevision:moved.revision,action:"cancel"},pool);
    assert.equal(cancelled.status,"cancelled");
    assert.equal((await listNativePatientAppointments({phone},pool)).length,0);
    const history=await pool.query("SELECT event_type FROM cedipi_appointment_events WHERE appointment_id=$1 ORDER BY id",[before.id]);
    assert.deepEqual(history.rows.map(r=>r.event_type),["created","rescheduled","cancelled"]);
    assert.equal((await book(phone,40)).status,"confirmed");
  }finally{await closeDatabasePool()}
});
