import { useCallback, useEffect, useState } from "react";
import { Menu, RefreshCw, Save, ShieldCheck, AlertTriangle } from "lucide-react";
import { apiFetch } from "./api-fetch";

const definitions = [
  { id: "availability", title: "Consultar disponibilidade", description: "Permitir que a Lara consulte horários livres, respeitando escalas e bloqueios.", original: false, target: false, fee: false },
  { id: "list", title: "Consultar agendamentos", description: "Consultar reservas vinculadas ao contato autenticado da conversa.", original: false, target: false, fee: false },
  { id: "book", title: "Agendar", description: "Criar uma reserva após confirmação do paciente e validação do horário.", original: false, target: true, fee: false },
  { id: "reschedule", title: "Remarcar", description: "Alterar o horário somente se a reserva original e a nova opção forem elegíveis.", original: true, target: true, fee: true },
  { id: "cancel", title: "Cancelar", description: "Cancelar a reserva, liberar a vaga e preservar o histórico.", original: true, target: false, fee: true },
] as const;
type Action = typeof definitions[number]["id"];
type Rule = { mode: "allow" | "handoff" | "deny"; minOriginalNoticeHours?: number; minTargetNoticeHours?: number; lateAction?: "handoff" | "deny"; feeReview?: boolean };
type Rules = Record<Action, Rule>;
type Policy = { version: string; approved: boolean; actions: Rules };
type Snapshot = { revision: number; draft: Policy | null; active: Policy | null; updated_at: string };
function defaults(): Rules {
  return { availability:{mode:"handoff"}, list:{mode:"handoff"}, book:{mode:"handoff"}, reschedule:{mode:"handoff"}, cancel:{mode:"handoff"} };
}
const modeLabel = {allow:"Permitir conforme regras",handoff:"Encaminhar à recepção",deny:"Bloquear"};
const parseHours = (value:string) => value.trim()==="" ? undefined : Number(value);

export function AgendaPolicies({openMobileMenu,notify}:{openMobileMenu:()=>void;notify:(message:string,kind:"success"|"error")=>void}){
  const [snapshot,setSnapshot]=useState<Snapshot|null>(null);
  const [rules,setRules]=useState<Rules>(defaults);
  const [loading,setLoading]=useState(true);
  const [saving,setSaving]=useState(false);
  const [error,setError]=useState("");
  const [dirty,setDirty]=useState(false);
  const [confirmed,setConfirmed]=useState(false);
  const load=useCallback(async()=>{
    setLoading(true);setError("");
    try{
      const response=await apiFetch("/api/agenda/policies");
      const result=await response.json();
      if(!response.ok||!result.ok)throw Error();
      const policy=result.policy as Snapshot;
      setSnapshot(policy);setRules(policy.draft?.actions??policy.active?.actions??defaults());
      setDirty(false);setConfirmed(false);
    }catch{setError("Não foi possível carregar as regras. Verifique a conexão ou as migrations.");}
    finally{setLoading(false);}
  },[]);
  useEffect(()=>{void load();},[load]);
  function update(id:Action,patch:Partial<Rule>){
    setRules(previous=>({...previous,[id]:{...previous[id],...patch}}));
    setDirty(true);setConfirmed(false);
  }
  async function save(approve:boolean){
    if(!snapshot||saving||loading||(approve&&!confirmed))return;
    setSaving(true);setError("");
    try{
      const response=await apiFetch("/api/agenda/policies",{
        method:"PUT",headers:{"content-type":"application/json"},
        body:JSON.stringify({revision:snapshot.revision,actions:rules,approve}),
      });
      const result=await response.json();
      if(response.status===409){setError("Outra pessoa alterou as regras. Recarregue antes de salvar novamente.");return;}
      if(!response.ok||!result.ok)throw Error(response.status===400?"Confira os campos e os prazos informados.":"Não foi possível salvar as regras.");
      setSnapshot(result.policy as Snapshot);setDirty(false);setConfirmed(false);
      notify(approve?"Versão aprovada registrada.":"Rascunho salvo sem alterar a versão vigente.","success");
    }catch(e){setError(e instanceof Error&&e.message?e.message:"Não foi possível salvar as regras.");}
    finally{setSaving(false);}
  }
  const valid=definitions.every(({id})=>[rules[id].minOriginalNoticeHours,rules[id].minTargetNoticeHours].every(v=>v===undefined||(Number.isFinite(v)&&v>=0&&v<=8760)));
  return <>
    <header className="topbar">
      <div className="title-wrap">
        <button className="mobile-menu" onClick={openMobileMenu} aria-label="Abrir menu"><Menu size={21}/></button>
        <div><h1>Regras de Agendamento</h1><p>Políticas operacionais da Lara IA</p></div>
      </div>
      <button className="button button-secondary" disabled={loading||saving} onClick={()=>{if(!dirty||window.confirm("Descartar alterações não salvas e recarregar?"))void load();}}><RefreshCw size={16}/> Atualizar</button>
    </header>
    <div className="lara-admin-intro"><ShieldCheck size={20}/><span>A Lara interpreta o pedido. O sistema verifica as regras antes de consultar ou alterar a agenda. Nenhum prazo novo é presumido e cancelar não apaga o histórico.</span></div>
    {error&&<p role="alert" className="agenda-policy-error"><AlertTriangle size={16}/>{error}</p>}
    {loading?<div className="users-state">Carregando políticas...</div>:snapshot&&<>
      <section className="lara-admin-panel agenda-policy-status">
        <div><strong>Versão vigente</strong><p>{snapshot.active?"Versão "+snapshot.active.version:"Nenhuma política aprovada"}</p></div>
        <div><strong>Rascunho</strong><p>{dirty?"Alterações não salvas":snapshot.draft&&!snapshot.draft.approved?"Versão "+snapshot.draft.version+" pendente de aprovação":"Sem rascunho pendente"}</p></div>
      </section>
      <form onSubmit={e=>{e.preventDefault();void save(false);}}>
        <div className="agenda-policy-grid">
        {definitions.map(def=>{
          const rule=rules[def.id];const active=snapshot.active?.actions[def.id];
          return <fieldset key={def.id} className="lara-admin-panel agenda-policy-card" disabled={saving}>
            <legend>{def.title}</legend>
            <p>{def.description}</p>
            <small className="agenda-policy-current">Vigente: {active?modeLabel[active.mode]:"Aguardando aprovação"}</small>
            <label className="field"><span>Permissão da Lara</span><select value={rule.mode} onChange={e=>update(def.id,{mode:e.target.value as Rule["mode"]})}>
              <option value="handoff">Encaminhar à recepção</option><option value="allow">Permitir conforme regras</option><option value="deny">Bloquear</option>
            </select></label>
            {def.original&&<label className="field"><span>Antecedência mínima do horário original (horas)</span><input type="number" min={0} max={8760} step="any" value={rule.minOriginalNoticeHours??""} placeholder="Não definida" onChange={e=>update(def.id,{minOriginalNoticeHours:parseHours(e.target.value)})}/></label>}
            {def.target&&<label className="field"><span>Antecedência mínima do novo horário (horas)</span><input type="number" min={0} max={8760} step="any" value={rule.minTargetNoticeHours??""} placeholder="Não definida" onChange={e=>update(def.id,{minTargetNoticeHours:parseHours(e.target.value)})}/></label>}
            {(def.original||def.target)&&<label className="field"><span>Quando estiver fora do prazo</span><select value={rule.lateAction??"handoff"} onChange={e=>update(def.id,{lateAction:e.target.value as Rule["lateAction"]})}><option value="handoff">Encaminhar à recepção</option><option value="deny">Bloquear operação</option></select></label>}
            {def.fee&&<label className="check-field"><input type="checkbox" checked={rule.feeReview??false} onChange={e=>update(def.id,{feeReview:e.target.checked})}/> Exigir revisão financeira da recepção (multas ou adiantamentos)</label>}
          </fieldset>;
        })}
        </div>
        <section className="lara-admin-panel agenda-policy-footer">
          <p>As regras técnicas existentes, aprovação médica, confirmação do paciente e verificação de pagamentos continuam obrigatórias. Esta tela não ativa o WhatsApp nem publica uma versão do sistema.</p>
          <label className="check-field"><input type="checkbox" checked={confirmed} disabled={saving} onChange={e=>setConfirmed(e.target.checked)}/> Confirmo que as regras acima foram validadas pela clínica e podem ser utilizadas pela Lara.</label>
          <div className="agenda-policy-buttons">
            <button type="submit" className="button button-secondary" disabled={saving||!valid||!dirty}><Save size={16}/> Salvar rascunho</button>
            <button type="button" className="button button-primary" disabled={saving||!confirmed||!valid} onClick={()=>void save(true)}><ShieldCheck size={16}/> Aprovar e aplicar regras</button>
          </div>
        </section>
      </form>
    </>}
  </>;
}
