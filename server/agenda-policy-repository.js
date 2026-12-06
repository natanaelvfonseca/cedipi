import { getDatabasePool } from "./database.js";
const actions=["availability","list","book","reschedule","cancel"];
const hours=v=>Number.isFinite(v)&&v>=0&&v<=8760;
export function normalizeAgendaRules(input){
  if(!input||typeof input!=="object"||Array.isArray(input)||Object.keys(input).length!==actions.length)throw Error("invalid_policy");
  const result={};
  for(const action of actions){
    const r=input[action];
    if(!r||!["allow","handoff","deny"].includes(r.mode))throw Error("invalid_policy");
    const allowed=["mode","lateAction","feeReview",...(action==="cancel"||action==="reschedule"?["minOriginalNoticeHours"]:[]),...(action==="book"||action==="reschedule"?["minTargetNoticeHours","maxTargetNoticeHours","allowSameDay"]:[]),...(action==="book"?["holdHours","noShowNotes"]:[]),...(action==="reschedule"?["maxReschedules"]:[]),...(["cancel","reschedule"].includes(action)?["financialNotes"]:[]),"exceptionNotes"];
    if(Object.keys(r).some(k=>!allowed.includes(k)))throw Error("invalid_policy");
    const rule={mode:r.mode};
    for(const key of ["minOriginalNoticeHours","minTargetNoticeHours","maxTargetNoticeHours"]){
      if(r[key]!==undefined){if(!hours(r[key]))throw Error("invalid_policy");rule[key]=r[key];}
    }
    if(r.lateAction!==undefined){if(!["handoff","deny"].includes(r.lateAction))throw Error("invalid_policy");rule.lateAction=r.lateAction;}
    if(r.feeReview!==undefined){if(typeof r.feeReview!=="boolean"||!["cancel","reschedule"].includes(action))throw Error("invalid_policy");rule.feeReview=r.feeReview;}
    if(rule.minTargetNoticeHours!==undefined&&rule.maxTargetNoticeHours!==undefined&&rule.minTargetNoticeHours>rule.maxTargetNoticeHours)throw Error("invalid_policy");
    if(r.allowSameDay!==undefined){if(typeof r.allowSameDay!=="boolean")throw Error("invalid_policy");rule.allowSameDay=r.allowSameDay;}
    if(r.holdHours!==undefined){if(!Number.isFinite(r.holdHours)||r.holdHours<=0||r.holdHours>720)throw Error("invalid_policy");rule.holdHours=r.holdHours;}
    if(r.maxReschedules!==undefined){if(!Number.isInteger(r.maxReschedules)||r.maxReschedules<0||r.maxReschedules>100)throw Error("invalid_policy");rule.maxReschedules=r.maxReschedules;}
    for(const key of ["financialNotes","exceptionNotes","noShowNotes"]){if(r[key]!==undefined){if(typeof r[key]!=="string"||r[key].length>2000)throw Error("invalid_policy");if(r[key].trim())rule[key]=r[key].trim();}}
    result[action]=rule;
  }
  return result;
}
export async function readAgendaPolicy(queryable=getDatabasePool(),lock=false){
  const {rows}=await queryable.query("SELECT revision,draft,active,updated_at FROM cedipi_agenda_policies WHERE id=1"+(lock?" FOR SHARE":""));
  if(!rows[0])throw Error("policy_unavailable");
  return rows[0];
}
export async function writeAgendaPolicy({revision,actions:input,approve,actorId},pool=getDatabasePool()){
  if(!Number.isInteger(revision)||revision<0||typeof approve!=="boolean"||!actorId)throw Error("invalid_policy");
  const actions=normalizeAgendaRules(input);
  const client=await pool.connect();
  try{
    await client.query("BEGIN");
    const {rows}=await client.query("SELECT revision,draft,active FROM cedipi_agenda_policies WHERE id=1 FOR UPDATE");
    if(!rows[0]||rows[0].revision!==revision)throw Error("policy_conflict");
    const version=String(revision+1);
    const policy={version,approved:approve,actions};
    const q=await client.query("UPDATE cedipi_agenda_policies SET revision=revision+1,draft=$1::jsonb,active=CASE WHEN $2 THEN $1::jsonb ELSE active END,updated_at=NOW() WHERE id=1 RETURNING revision,draft,active,updated_at",[JSON.stringify(policy),approve]);
    await client.query("INSERT INTO cedipi_agenda_policy_history(revision,action,actor_id,policy) VALUES($1,$2,$3,$4::jsonb)",[revision+1,approve?"approve":"draft",actorId,JSON.stringify(policy)]);
    await client.query("COMMIT");
    return q.rows[0];
  }catch(e){await client.query("ROLLBACK").catch(()=>{});throw e;}finally{client.release();}
}
