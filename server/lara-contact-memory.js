import {getDatabasePool} from "./database.js";
import {normalizeIndividualConversationId} from "./whatsapp-phone.js";

// Read-only contact dossier. A telephone is a conversation key, not proof
// that all records belong to one person. Keep every patient label separate.
export async function readLaraContactMemory(phone,pool=getDatabasePool()){
 if(!/^55\d{10,11}$/.test(phone))throw Error("invalid_phone");
 const [session,bookings,requests,documents,history]=await Promise.all([
  pool.query("SELECT s.state,s.patient_name,s.exam_code,e.name AS exam_name,s.selected_day,s.selected_start,s.selected_doctor_name,s.updated_at FROM lara_conversation_state s LEFT JOIN cedipi_exam_catalog e ON e.code=s.exam_code WHERE s.phone=$1",[phone]),
  pool.query("SELECT a.id,p.name AS patient_name,a.exam_name,a.starts_at,a.status,d.name AS doctor,r.status AS booking_status FROM appointments a JOIN patients p ON p.id=a.patient_id JOIN doctors d ON d.id=a.doctor_id LEFT JOIN lara_booking_requests r ON r.appointment_id=a.id WHERE p.phone=$1 ORDER BY a.starts_at DESC LIMIT 30",[phone]),
  pool.query("SELECT r.id,r.patient_name,e.name AS exam_name,r.preferred_date,r.preferred_start,r.doctor_name,r.status FROM lara_booking_requests r JOIN cedipi_exam_catalog e ON e.code=r.exam_code WHERE r.phone=$1 AND r.appointment_id IS NULL ORDER BY r.created_at DESC LIMIT 20",[phone]),
  pool.query("SELECT m.message_id,m.media_kind,m.received_at,m.remote_jid,a.status,a.category,a.readable,a.exam_names FROM lara_inbound_messages m LEFT JOIN lara_media_analyses a ON a.instance_name=m.instance_name AND a.message_id=m.message_id AND a.phone=m.phone WHERE m.phone=$1 AND m.media_kind IN ('image','document') ORDER BY m.received_at DESC LIMIT 30",[phone]),
  pool.query("SELECT count(*)::int AS total,max(created_at) AS last_at FROM lara_history WHERE phone=$1",[phone]),
 ]);
 const raw=session.rows[0];
 const current=raw&&raw.state!=="idle"&&Date.now()-new Date(raw.updated_at).getTime()<=48*3600000?raw:null;
 return {phone,current,appointments:bookings.rows,requests:requests.rows,documents:documents.rows,
  history:{total:history.rows[0]?.total??0,last_at:history.rows[0]?.last_at??null}};
}

export function createGetLaraContactMemoryHandler(read=readLaraContactMemory){
 return async(req,res)=>{
  res.setHeader("Cache-Control","private, no-store");
  const identity=normalizeIndividualConversationId(req.params.conversationId);
  if(!identity)return res.status(400).json({ok:false,error:"invalid_conversation"});
  try{return res.json({ok:true,memory:await read(identity.phone)});}
  catch{return res.status(503).json({ok:false,error:"contact_memory_unavailable"});}
 };
}
