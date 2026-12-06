import { readAgendaPolicy,writeAgendaPolicy } from "./agenda-policy-repository.js";
export function createGetAgendaPolicyHandler(read=readAgendaPolicy){
  return async (_req,res)=>{
    res.set("cache-control","no-store");
    try{res.json({ok:true,policy:await read()});}catch{res.status(503).json({ok:false,error:"policy_unavailable"});}
  };
}
export function createPutAgendaPolicyHandler(write=writeAgendaPolicy){
  return async (req,res)=>{
    try{
      const policy=await write({revision:req.body?.revision,actions:req.body?.actions,approve:req.body?.approve,actorId:req.auth.user.id});
      res.json({ok:true,policy});
    }catch(e){
      const status=e.message==="invalid_policy"?400:e.message==="policy_conflict"?409:503;
      res.status(status).json({ok:false,error:status===503?"policy_unavailable":e.message});
    }
  };
}
