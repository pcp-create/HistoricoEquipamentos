import {dailyNotificationsAllowed} from "../tasks/notification-hours";
import 'server-only';
import {randomBytes,randomUUID} from 'node:crypto';
import {database} from '../db';
import {phoneKey} from '../dsu/protocol';
import {proposalCode} from './proposal-code';
import {assignProposalTask,proposalSeller} from './process-task';
import {TaskInputError,TaskConflict} from '../tasks/store';

export function followupDay(sentAt:string|Date,now=Date.now()){
 const days=Math.floor((now-new Date(sentAt).getTime())/86400000);
 return days>=14?14:days>=7?7:days>=5?5:days>=2?2:null;
}
/** Atomic claims prevent duplicate sends; uncertain deliveries require reconciliation, not blind retries. */
export async function claimProposalFollowups(origin:string,limit:1|20=20){
 if(!dailyNotificationsAllowed())return [];
 const c=await database().connect();
 try{
  await c.query('BEGIN READ WRITE');
  if(!(await c.query('SELECT pg_try_advisory_xact_lock(139027) acquired')).rows[0].acquired){await c.query('COMMIT');return [];}
  const candidates=(await c.query(`SELECT p.*,o.customer_name,r.document sent_document,r.sent_at,w.revision,w.review_task_id
   FROM crm_proposals p JOIN crm_opportunities o ON o.id=p.opportunity_id JOIN crm_proposal_workflows w ON w.proposal_id=p.id
   JOIN crm_proposal_sent_revisions r ON r.proposal_id=p.id AND r.revision=w.revision
   CROSS JOIN LATERAL (SELECT regexp_replace(coalesce(r.document->'commercial'->>'phone',''),'[^0-9]','','g') raw_phone) contact
   CROSS JOIN LATERAL (SELECT CASE WHEN length(contact.raw_phone) IN (10,11) THEN '55'||contact.raw_phone ELSE contact.raw_phone END normalized) dial
   CROSS JOIN LATERAL (SELECT CASE WHEN dial.normalized ~ '^55[0-9]{2}9[6-9][0-9]{7}$' THEN substring(dial.normalized from 1 for 4)||substring(dial.normalized from 6) ELSE dial.normalized END phone) canonical
   WHERE p.status='pending' AND o.status='open' AND w.state='sent' AND w.customer_state='waiting' AND r.sent_at<=now()-interval '2 days'
   AND (r.sent_at<=now()-interval '14 days' OR contact.raw_phone ~ '^[0-9]{10,15}$')
   AND (r.sent_at<=now()-interval '14 days' OR NOT EXISTS(SELECT 1 FROM web_dsu_sessions ds WHERE ds.phone=canonical.phone AND ds.state->>'step'='paused'))
   AND NOT EXISTS(SELECT 1 FROM crm_proposals other JOIN crm_proposal_workflows ow ON ow.proposal_id=other.id WHERE other.opportunity_id=p.opportunity_id AND other.id<>p.id AND (other.status='won' OR (ow.state='sent' AND ow.customer_state='accepted')))
   AND NOT EXISTS(SELECT 1 FROM crm_proposal_followups f WHERE f.proposal_id=p.id AND f.revision=w.revision AND f.day=
    CASE WHEN r.sent_at<=now()-interval '14 days' THEN 14 WHEN r.sent_at<=now()-interval '7 days' THEN 7 WHEN r.sent_at<=now()-interval '5 days' THEN 5 ELSE 2 END)
   ORDER BY r.sent_at LIMIT $1 FOR UPDATE OF p,o,w SKIP LOCKED`,[limit])).rows;
  const messages=[];let handled=0;
  for(const p of candidates){
   if(handled>=limit)break;
   const day=followupDay(p.sent_at)!;
   const id=randomUUID(),lease=randomUUID();
   if(day===14){
    const seller=await proposalSeller(c,p.sent_document);
    await assignProposalTask(c,p,p,seller,'Sistema CRM','Retorno após 14 dias',`Contatar cliente · ${proposalCode(p)}`,'A proposta está há 14 dias corridos sem retorno. Entre em contato com o cliente e registre o resultado.',false);
    await c.query("UPDATE web_tasks SET due_date=(now() AT TIME ZONE 'America/Sao_Paulo')::date WHERE id=(SELECT review_task_id FROM crm_proposal_workflows WHERE proposal_id=$1)",[p.id]);
    await c.query('INSERT INTO crm_proposal_followups(id,proposal_id,revision,day,lease_token,sent_at) VALUES($1,$2,$3,$4,$5,now())',[id,p.id,p.revision,day,lease]);
    handled++;continue;
   }
   const phone=String(p.sent_document.commercial?.phone||'').replace(/\D/g,'');
   if(!/^\d{10,15}$/.test(phone))continue;
   // A cancelled conversation must not receive another automated follow-up.
   const paused=(await c.query("SELECT 1 FROM web_dsu_sessions WHERE phone=$1 AND state->>'step'='paused' LIMIT 1",[phoneKey(phone)])).rows.length;
   if(paused)continue;
   const token=randomBytes(32).toString('base64url');
   const link=(await c.query(`INSERT INTO crm_proposal_customer_links(token,proposal_id,revision,phone) VALUES($1,$2,$3,$4)
    ON CONFLICT(proposal_id,revision) DO UPDATE SET phone=EXCLUDED.phone RETURNING token,expires_at`,[token,p.id,p.revision,phone])).rows[0];
   if(new Date(link.expires_at).getTime()<=Date.now())continue;
   await c.query('INSERT INTO crm_proposal_followups(id,proposal_id,revision,day,lease_token) VALUES($1,$2,$3,$4,$5)',[id,p.id,p.revision,day,lease]);
   handled++;
   const url=`${origin}/proposta/${link.token}`;
   messages.push({id:'crm-followup:'+id,token:lease,number:phone.length<=11?'55'+phone:phone,text:`Olá! Gostaríamos de saber se você conseguiu avaliar a proposta *${proposalCode(p)}*.\n\nProposta: ${url}/pdf\nAceitação e contato: ${url}\n\n1 - Aceitar Proposta\n2 - Conversar com o Vendedor\n\nResponda 1 ou 2, ou utilize o link acima. Para interromper os avisos, responda CANCELAR.`});
  }
  await c.query('COMMIT');return messages;
 }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
}
export async function acknowledgeProposalFollowup(id:string,token:unknown){
 if(!/^[0-9a-f-]{36}$/i.test(id)||typeof token!=='string'||!/^[0-9a-f-]{36}$/i.test(token))throw new TaskInputError('Confirmação inválida.');
 const c=await database().connect();try{await c.query('BEGIN READ WRITE');const r=await c.query('UPDATE crm_proposal_followups SET sent_at=coalesce(sent_at,now()) WHERE id=$1 AND lease_token=$2 RETURNING id',[id,token]);if(!r.rows.length)throw new TaskConflict('Aviso não encontrado.');await c.query('COMMIT');}catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
}
