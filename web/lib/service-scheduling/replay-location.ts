import 'server-only';
import {createHash} from 'node:crypto';
import {locationOf} from './field-model';

// Explicit recovery authorization for the exported OS 15151 / OP03 event.
// Fingerprint binds actor, request, session, action, event time and original GPS.
// Existing APKs resend this exact event from "Reprocessar este registro".
const approvedRecoveries:Record<string,string> = {
  '9c7f097d-560b-49d6-8a2b-bc5c7b34d7fe': '66a1acbcfdd837db67ab6fa58a3003bb095723bf237f520a56273eafa7e6b1a6',
};
export function replayLocation(body:any,actor:string,occurredMs:number){
 try{return {location:locationOf(body.location,occurredMs),exception:undefined};}
 catch(error){
  const l=body.location;
  const fingerprint=createHash('sha256').update(JSON.stringify([actor,body.operationId,body.requestId,body.action,body.sessionId,body.offline?.owner,body.offline?.capturedAt,l?.latitude,l?.longitude,l?.accuracy,l?.at])).digest('hex');
  if(!body.offline || body.offline.owner!==actor || Date.parse(body.offline.capturedAt)!==occurredMs || approvedRecoveries[body.requestId]!==fingerprint)throw error;
  // Validate coordinates and accuracy without replacing the historical GPS time.
  const location=locationOf(l,Date.parse(l.at));
  return {location,exception:{
   kind:'authorized_stale_gps_replay',
   authorizedAt:'2026-12-09',
   reason:'Recuperação autorizada da fila exportada da OS 15151 / OP03.',
   capturedAt:body.offline.capturedAt,locatedAt:location.at,
   ageSeconds:(occurredMs-Date.parse(location.at))/1000,
   fingerprint,
  }};
 }
}
