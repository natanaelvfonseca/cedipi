import { useEffect,useState } from "react";
import { X,RefreshCw,FileText } from "lucide-react";
import { getLaraContactMemory,whatsappMessageMediaUrl,type LaraContactMemory,type WhatsAppConversation } from "./whatsapp-api";

const labels:Record<string,string>={awaiting_exam:"Identificando exame",awaiting_medical_order:"Aguardando pedido médico",awaiting_name:"Aguardando nome",awaiting_date:"Escolhendo data",awaiting_period:"Escolhendo período",awaiting_slot:"Escolhendo horário",awaiting_confirmation:"Aguardando confirmação",confirmed:"Confirmado",scheduled:"Agendado",pending:"Pendente",cancelled:"Cancelado",completed:"Concluído",needs_verification:"Aguardando conferência",awaiting_payment_proof:"Aguardando comprovante",awaiting_medical_approval:"Aguardando aprovação médica",medical_order:"Pedido médico",payment_proof:"Comprovante",other_document:"Outro documento",unreadable:"Ilegível",processing:"Em análise",failed:"Falha na análise",done:"Analisado"};
const label=(s:string|null|undefined)=>s?(labels[s]??s):"Não informado";
function date(value:string|null|undefined,onlyDay=false){
 if(!value)return "Não informado";
 if(onlyDay&&/^\d{4}-\d{2}-\d{2}/.test(value)){const [y,m,d]=value.slice(0,10).split("-");return d+"/"+m+"/"+y;}
 const parsed=new Date(value);
 return Number.isNaN(parsed.getTime())?"Não informado":new Intl.DateTimeFormat("pt-BR",{timeZone:"America/Sao_Paulo",dateStyle:"short",timeStyle:"short"}).format(parsed);
}
export function ContactMemoryPanel({conversation,close}:{conversation:WhatsAppConversation;close:()=>void}){
 const [memory,setMemory]=useState<LaraContactMemory|null>(null);
 const [error,setError]=useState(false);
 const [version,setVersion]=useState(0);
 useEffect(()=>{
  let active=true,busy=false;
  const controller=new AbortController();
  async function load(){
   if(busy)return;busy=true;
   try{const data=await getLaraContactMemory(conversation.id,controller.signal);
    if(active){setMemory(data);setError(false);}
   }catch{if(active)setError(true);}
   finally{busy=false;}
  }
  void load();
  const timer=setInterval(()=>void load(),15000);
  return ()=>{active=false;controller.abort();clearInterval(timer);};
 },[conversation.id,version]);
 return <aside className="contact-memory-panel" aria-label="Memória do contato">
  <header className="contact-memory-head"><div><h2>Memória do contato</h2><small>Informações do atendimento</small></div><button type="button" title="Fechar" aria-label="Fechar memória" onClick={close}><X size={18}/></button></header>
  <div className="contact-memory-body">
   <section><h3>Contato</h3><strong>{conversation.name||conversation.phone}</strong><p>{conversation.phone}</p><small>Um telefone pode representar mais de um paciente.</small></section>
   {error?<section role="alert"><p>Não foi possível atualizar a memória.</p><button type="button" onClick={()=>setVersion(v=>v+1)}>Tentar novamente</button></section>:null}
   {!memory&&!error?<p className="inbox-state"><RefreshCw size={16} className="spin"/>Carregando memória...</p>:null}
   {memory?<><section><h3>Atendimento atual</h3>{memory.current?<dl>
    <dt>Etapa</dt><dd>{label(memory.current.state)}</dd><dt>Paciente informado</dt><dd>{memory.current.patient_name||"Não informado"}</dd>
    <dt>Exame</dt><dd>{memory.current.exam_name||"Não informado"}</dd><dt>Data solicitada</dt><dd>{date(memory.current.selected_day,true)}</dd>
    <dt>Horário escolhido (não confirmado)</dt><dd>{date(memory.current.selected_start)}</dd><dt>Médico</dt><dd>{memory.current.selected_doctor_name||"Não informado"}</dd>
   </dl>:<p>Nenhum atendimento em andamento registrado.</p>}</section>
   <section><h3>Agendamentos <span>{memory.appointments.length}</span></h3>{memory.appointments.length?memory.appointments.map(a=><article key={a.id}><strong>{a.exam_name}</strong><p>{a.patient_name} · {a.doctor}</p><p>{date(a.starts_at)}</p><small>{label(a.booking_status||a.status)}</small></article>):<p>Nenhum agendamento encontrado.</p>}</section>
   <section><h3>Solicitações <span>{memory.requests.length}</span></h3>{memory.requests.length?memory.requests.map(a=><article key={a.id}><strong>{a.exam_name}</strong><p>{a.patient_name} · {a.doctor_name}</p><p>{date(a.preferred_start)||date(a.preferred_date,true)}</p><small>{label(a.status)} · Não é confirmação</small></article>):<p>Nenhuma solicitação pendente de vínculo.</p>}</section>
   <section><h3>Documentos e imagens <span>{memory.documents.length}</span></h3>{memory.documents.length?memory.documents.map(d=><article key={d.message_id}><strong><FileText size={14}/> {label(d.category)||"Documento"}</strong><p>{date(d.received_at)} · {d.readable===false?"Ilegível":d.status?label(d.status):"Sem análise"}</p>{d.exam_names?.length?<p>Exames extraídos (a conferir): {d.exam_names.join("; ")}</p>:null}<a href={whatsappMessageMediaUrl(d.remote_jid||conversation.id,d.message_id)} target="_blank" rel="noreferrer">Abrir original</a></article>):<p>Nenhum documento registrado pela Lara.</p>}</section>
   <section><h3>Histórico da Lara</h3><p>{memory.history.total} mensagens registradas</p><p>Última: {date(memory.history.last_at)}</p><small>Contexto recente: até 50 mensagens.</small></section></>:null}
  </div>
 </aside>;
}
