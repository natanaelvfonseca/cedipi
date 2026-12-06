import { readAgendaPolicy } from "./agenda-policy-repository.js";
// Business rules are server-owned, never supplied by the language model.
// A missing/unapproved policy blocks autonomous operations in production.
// Outside production the existing technical constraints remain in force.
const actions=["availability","list","book","reschedule","cancel"];
const modes=new Set(["allow","handoff","deny"]);
const validHours=v=>Number.isFinite(v)&&v>=0&&v<=8760;
export const isLiveProductionEnvironment=(env=process.env)=>env.NODE_ENV==="production"||env.LARA_PRODUCTION_MODE==="true";
export function evaluateAgendaPolicy(action,{originalStart,targetStart,now=Date.now()}={},{
  raw=process.env.CEDIPI_AGENDA_POLICY_JSON,
  production=isLiveProductionEnvironment(),
}={}){
  const result=(decision,code,extra={})=>({decision,code,...extra});
  if(!actions.includes(action))return result("deny","agenda_policy_unknown_action");
  if(!raw)return production?result("handoff","agenda_policy_pending"):result("allow","agenda_policy_test_default");
  let policy;
  try{policy=JSON.parse(raw)}catch{return result("handoff","agenda_policy_invalid")}
  if(!policy||policy.approved!==true||typeof policy.version!=="string"||!policy.version.trim())
    return result("handoff","agenda_policy_pending");
  const rule=policy.actions?.[action];
  if(!rule||!modes.has(rule.mode)||
    (rule.minOriginalNoticeHours!==undefined&&!validHours(rule.minOriginalNoticeHours))||
    (rule.minTargetNoticeHours!==undefined&&!validHours(rule.minTargetNoticeHours))||
    (rule.lateAction!==undefined&&!["deny","handoff"].includes(rule.lateAction))||
    (rule.feeReview!==undefined&&typeof rule.feeReview!=="boolean"))
    return result("handoff","agenda_policy_invalid");
  const extra={version:policy.version};
  if(rule.mode!=="allow")return result(rule.mode,"agenda_policy_restricted",extra);
  for(const [minimum,start] of [[rule.minOriginalNoticeHours,originalStart],[rule.minTargetNoticeHours,targetStart]]){
    if(minimum===undefined)continue;
    const timestamp=start==null?NaN:Date.parse(start);
    if(!Number.isFinite(timestamp)||!Number.isFinite(Number(now)))return result("handoff","agenda_policy_context_missing",extra);
    if(timestamp-Number(now)<minimum*3600000)
      return result(rule.lateAction??"handoff","agenda_policy_notice", {...extra,minimumHours:minimum});
  }
  if(rule.feeReview)return result("handoff","agenda_policy_fee_review",extra);
  return result("allow","agenda_policy_allowed",extra);
}
export async function requireStoredAgendaPolicy(action,context,queryable){
  let options;
  if(process.env.DATABASE_URL||isLiveProductionEnvironment()){
    try{
      const row=await readAgendaPolicy(queryable,Boolean(queryable?.release));
      if(row.active) options={raw:JSON.stringify(row.active),production:true};
      else if(isLiveProductionEnvironment()) options={raw:"",production:true};
    }catch{throw new AgendaPolicyError({decision:"handoff",code:"agenda_policy_unavailable"});}
  }
  return requireAgendaPolicy(action,context,options);
}
export class AgendaPolicyError extends Error{
  constructor(decision){super(decision.code);this.code=decision.code;this.status=409;this.decision=decision;}
}
export function requireAgendaPolicy(action,context,options){
  const decision=evaluateAgendaPolicy(action,context,options);
  if(decision.decision!=="allow")throw new AgendaPolicyError(decision);
  return decision;
}
