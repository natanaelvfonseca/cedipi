import { NativeCalendarError } from "./native-calendar.js";
import { listNativePatientAppointments, changeNativePatientAppointment } from "./native-calendar-actions.js";

const marker = "native_calendar_action_v1";
const reply = (text,handoffReason=null)=>({text,handoffReason});
const fmt = new Intl.DateTimeFormat("pt-BR",{timeZone:"America/Sao_Paulo",dateStyle:"short",timeStyle:"short"});
const describe = b => b.exam+" — "+fmt.format(new Date(b.start))+" (Dr. "+b.doctor+")";
const yes = /^(sim|confirmo|confirmar|pode|isso|ok)$/;
const no = /^(nao|desistir|voltar)$/;
const number = (text,options) => /^\d{1,2}$/.test(text) ? options[Number(text)-1] : null;

export function createNativeAgendaConversation({
  repo, parseDay, now=()=>new Date(),
  listAppointments=listNativePatientAppointments,
  changeAppointment=changeNativePatientAppointment,
}) {
  const save = (phone,context)=>repo.saveLaraSession(phone,{
    state:context.step==="confirm"?"awaiting_confirmation":"awaiting_slot",
    offered_options:{kind:marker,...context},
  });
  const clear=phone=>repo.saveLaraSession(phone,{state:"idle"});
  const askDate=async(phone,booking)=>{
    await save(phone,{step:"date",action:"reschedule",booking});
    return reply("Para qual data deseja remarcar *"+describe(booking)+"*? Informe DD/MM/AAAA ou amanhã.");
  };
  const confirm=async(phone,action,booking,slot)=>{
    await save(phone,{step:"confirm",action,booking,slot});
    return reply(action==="cancel"
      ?"Confirma o cancelamento de *"+describe(booking)+"*? Responda sim ou não."
      :"Confirma remarcar *"+describe(booking)+"* para *"+fmt.format(new Date(slot.start))+"*? Responda sim ou não.");
  };
  const select=async(phone,action,booking)=>{
    if(action==="cancel")return confirm(phone,action,booking);
    return askDate(phone,booking);
  };
  async function answer({phone,raw,message,session,exams}) {
    const context=session.offered_options?.kind===marker?session.offered_options:null;
    const cancel=/\b(cancelar|desmarcar|cancelamento)\b/.test(message);
    const reschedule=/\b(remarcar|remarcacao|reagendar|reagendamento|trocar o horario|mudar o horario|alterar o horario)\b/.test(message);
    const list=/\b(meus agendamentos|minhas consultas|meu agendamento|minha consulta|meu horario|meu exame agendado|consultar agendamento|ver agendamento)\b/.test(message);
    if(!context&&!cancel&&!reschedule&&!list)return null;
    // A decline during a new booking must not cancel an existing appointment.
    if(!context&&session.state==="awaiting_confirmation"&&message==="cancelar")return null;
    if(!/^55\d{10,11}$/.test(phone))return reply("A recepção precisa verificar sua identificação antes de consultar ou alterar agendamentos.","identity_review");
    try {
      if(context) {
        if(no.test(message)){await clear(phone);return reply("Tudo bem. Nenhuma alteração foi realizada.");}
        if(context.step==="choose"){
          const booking=number(message,context.bookings);
          if(!booking)return reply("Responda com o número do agendamento que deseja alterar, ou não para desistir.");
          return select(phone,context.action,booking);
        }
        if(context.step==="date"){
          const day=parseDay(raw,now());
          if(!day)return reply("Informe a nova data no formato DD/MM/AAAA ou amanhã.");
          const booking=context.booking;
          const matches=exams.filter(e=>e.name===booking.exam);
          if(matches.length!==1){await clear(phone);return reply("A recepção precisa conferir o procedimento antes da remarcação.","exam_needs_review");}
          const slots=await repo.listProposedExamTimes({exam:matches[0],date:day,doctorName:booking.doctor,limit:3});
          if(!slots.length)return reply("Não encontrei horários livres para esse médico nessa data. Informe outra data. Seu agendamento atual continua reservado.");
          await save(phone,{...context,step:"slot",slots});
          return reply("Horários livres:\n"+slots.map((s,i)=>(i+1)+". "+fmt.format(new Date(s.start))).join("\n")+"\nEscolha um número. Seu horário atual só muda após confirmação.");
        }
        if(context.step==="slot"){
          const slot=number(message,context.slots);
          if(!slot)return reply("Responda com o número de um horário oferecido, ou não para desistir.");
          return confirm(phone,"reschedule",context.booking,slot);
        }
        if(context.step==="confirm"){
          if(!yes.test(message))return reply("Responda sim para confirmar a alteração, ou não para desistir.");
          const b=context.booking;
          const changed=await changeAppointment({phone,id:b.id,action:context.action,expectedRevision:b.revision,confirmed:true,start:context.slot?.start});
          await clear(phone);
          return reply(context.action==="cancel"
            ?"Cancelamento confirmado na agenda CEDIPI: "+describe(b)+"."
            :"Remarcação confirmada na agenda CEDIPI: "+describe(changed)+".");
        }
        await clear(phone);
        return reply("Vamos recomeçar a consulta dos seus horários.");
      }
      if(cancel&&reschedule)return reply("Você deseja cancelar ou remarcar seu agendamento?");
      const bookings=await listAppointments({phone});
      if(!bookings.length)return reply("Não encontrei agendamentos futuros para este número. Se a reserva estiver em outro contato, a recepção poderá conferir.");
      if(!cancel&&!reschedule)return reply("Seus agendamentos futuros na CEDIPI:\n"+bookings.map(describe).join("\n")+"\nPosso ajudar a remarcar ou cancelar.");
      const action=cancel?"cancel":"reschedule";
      if(bookings.length===1)return select(phone,action,bookings[0]);
      await save(phone,{step:"choose",action,bookings});
      return reply("Qual agendamento deseja "+(cancel?"cancelar":"remarcar")+"?\n"+bookings.map((b,i)=>(i+1)+". "+describe(b)).join("\n")+"\nResponda com o número.");
    }catch(error){
      if(!(error instanceof NativeCalendarError))throw error;
      await clear(phone);
      if(["slot_already_occupied","appointment_changed","booking_not_active","outside_medical_schedule","time_out_of_range","appointment_not_found"].includes(error.code))
        return reply("Não consegui concluir a alteração porque o horário ou o agendamento mudou. Nenhuma alteração foi confirmada. Solicite novamente para consultar a agenda atualizada.");
      return reply("A recepção precisa conferir esta solicitação antes de alterar seu agendamento.","schedule_change_review");
    }
  }
  return {answer};
}
