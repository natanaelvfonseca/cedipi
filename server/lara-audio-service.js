import { createWhatsAppConversationsService } from "./whatsapp-conversations-service.js";
import { readOpenAiApiKey } from "./openai-credentials.js";
import { LaraMediaError, redactMediaText } from "./lara-media-analysis.js";

export const MAX_AUDIO_BYTES=12*1024*1024;
export function validateLaraAudio({buffer,contentType}){
 if(!Buffer.isBuffer(buffer)||!buffer.length)throw new LaraMediaError("audio_empty");
 if(buffer.length>MAX_AUDIO_BYTES)throw new LaraMediaError("audio_too_large",413);
 const mime=String(contentType??"").split(";")[0].trim().toLowerCase();
 const head=buffer.subarray(0,16);
 let ext;
 if(mime==="audio/ogg"&&head.subarray(0,4).toString()==="OggS")ext="ogg";
 else if((mime==="audio/mpeg"||mime==="audio/mp3")&&(head.subarray(0,3).toString()==="ID3"||(head[0]===255&&(head[1]&224)===224)))ext="mp3";
 else if(["audio/mp4","audio/m4a","audio/x-m4a"].includes(mime)&&head.subarray(4,8).toString()==="ftyp")ext="m4a";
 else if(["audio/wav","audio/x-wav"].includes(mime)&&head.subarray(0,4).toString()==="RIFF"&&head.subarray(8,12).toString()==="WAVE")ext="wav";
 else if(mime==="audio/webm"&&head.subarray(0,4).equals(Buffer.from("1a45dfa3","hex")))ext="webm";
 else throw new LaraMediaError("audio_unsupported_or_mismatch",415);
 return {mime,ext};
}

export function createLaraAudioService({
 mediaClient=createWhatsAppConversationsService(),apiKey=readOpenAiApiKey(),fetchImpl=fetch,
 model=process.env.LARA_AUDIO_OPENAI_MODEL??"gpt-4o-mini-transcribe",
 endpoint=process.env.NODE_ENV==="homologation"?(process.env.LARA_AUDIO_OPENAI_ENDPOINT??"https://api.openai.com/v1/audio/transcriptions"):"https://api.openai.com/v1/audio/transcriptions",
}={}){
 return {async transcribe({phone,messageId,sourceJid,instance="Cedipi"}){
  if(instance!=="Cedipi"||!/^55\d{10,11}$/.test(phone)||!/^[A-Za-z0-9._:-]{1,200}$/.test(messageId)||!(/^\d{8,30}@(s\.whatsapp\.net|c\.us|lid)$/.test(sourceJid)))
   throw new LaraMediaError("invalid_audio_identity",400);
  // LIDs only come from the verified inbound WhatsApp mapping, never user text.
  if(!sourceJid.endsWith("@lid")&&![phone+"@s.whatsapp.net",phone+"@c.us"].includes(sourceJid))
   throw new LaraMediaError("audio_wrong_conversation",403);
  if(!apiKey)throw new LaraMediaError("openai_not_configured",503);
  const attachment=await mediaClient.getMedia(sourceJid,messageId);
  const {mime,ext}=validateLaraAudio(attachment);
  const form=new FormData();
  form.append("file",new Blob([attachment.buffer],{type:mime}),"mensagem."+ext);
  form.append("model",model);
  form.append("language","pt");
  form.append("response_format","json");
  let response;
  try{
   response=await fetchImpl(endpoint,{method:"POST",headers:{authorization:"Bearer "+apiKey},body:form,signal:AbortSignal.timeout(35000)});
  }catch{throw new LaraMediaError("audio_transcription_unavailable",503);}
  if(!response.ok)throw new LaraMediaError("audio_transcription_unavailable",503);
  let data;try{data=await response.json();}catch{throw new LaraMediaError("audio_invalid_response",502);}
  if(typeof data?.text!=="string"||!data.text.trim()||data.text.length>3000)
   throw new LaraMediaError("audio_invalid_response",422);
  const text=redactMediaText(data.text).trim();
  if(!text||!/\p{L}|\d/u.test(text))throw new LaraMediaError("audio_unreadable",422);
  return text;
 }};
}
