import 'server-only';
import {database} from '../db';
import {CrmError} from './model';
import {assignProposalTask,proposalSeller} from './process-task';
import {proposalCode} from './proposal-code';
import {phoneKey,type Incoming} from '../dsu/protocol';
import {PUBLIC_SYSTEM_URL} from '../public-url';

export async function customerProposal(token:string,c:any=database()){
 if(!/^[A-Za-z0-9_-]{43}$/.test(token))throw new CrmError('Link da proposta inválido ou expirado.');
 const row=(await c.query(`SELECT l.*,p.number,p.proposal_code,p.status,o.status opportunity_status,w.state,w.revision current_revision,w.customer_state,
 r.pdf,r.title,r.document,o.customer_name FROM crm_proposal_customer_links l JOIN crm_proposals p ON p.id=l.proposal_id
 JOIN crm_opportunities o ON o.id=p.opportunity_id JOIN crm_proposal_workflows w ON w.proposal_id=p.id
 JOIN crm_proposal_sent_revisions r ON r.proposal_id=l.proposal_id AND r.revision=l.revision WHERE l.token=$1 AND l.expires_at>now()`,[token])).rows[0];
 if(!row||row.revision!==row.current_revision||row.state!=='sent'||!['pending','won','converting'].includes(row.status)||!['open','won'].includes(row.opportunity_status))throw new CrmError('Esta revisão não está mais disponível. Solicite a proposta atualizada ao vendedor.');
 return row;
}
export async function recordCustomerResponse(c:any,token:string,action:'accept'|'seller',actor='Cliente (link da proposta)'){
 const link=await customerProposal(token,c);
 const p=(await c.query('SELECT p.*,o.customer_name,o.status opportunity_status FROM crm_proposals p JOIN crm_opportunities o ON o.id=p.opportunity_id WHERE p.id=$1 FOR UPDATE OF p,o',[link.proposal_id])).rows[0];
 const w=(await c.query('SELECT * FROM crm_proposal_workflows WHERE proposal_id=$1 FOR UPDATE',[p.id])).rows[0];
 if(w.state!=='sent'||w.revision!==link.revision)throw new CrmError('A proposta mudou. Abra o link atualizado.');
 if(w.customer_state==='accepted'||p.status==='won')return {state:'accepted'};
 if(p.status!=='pending'||p.opportunity_status!=='open')throw new CrmError('A proposta não está disponível para esta ação.');
 const state=action==='accept'?'accepted':'negotiation';
 if(w.customer_state===state)return {state};
 if(action==='accept'&&(await c.query("SELECT 1 FROM crm_proposals other JOIN crm_proposal_workflows ow ON ow.proposal_id=other.id WHERE other.opportunity_id=$1 AND other.id<>$2 AND (other.status='won' OR (ow.state='sent' AND ow.customer_state='accepted')) LIMIT 1",[p.opportunity_id,p.id])).rows.length)throw new CrmError('Outra proposta desta oportunidade já foi aceita. Converse com o vendedor.');
 const seller=await proposalSeller(c,link.document);
 const reason=action==='accept'?'O cliente aceitou a proposta. Confira os dados e gere o pedido no M8.':'O cliente solicitou conversar com o vendedor. Entre em contato em até 1 dia.';
 await c.query('UPDATE crm_proposal_workflows SET customer_state=$2,customer_state_at=now() WHERE proposal_id=$1',[p.id,state]);
 await c.query('UPDATE crm_proposals SET version=version+1,updated_at=now() WHERE id=$1',[p.id]);
 await assignProposalTask(c,p,w,seller,actor,action==='accept'?'Pedido de Venda':'Em Negociação',`${action==='accept'?'Gerar pedido':'Retornar ao cliente'} · ${proposalCode(p)}`,reason,false);
 await c.query("UPDATE web_tasks SET due_date=((now()+CASE WHEN $2 THEN interval '1 day' ELSE interval '0 days' END) AT TIME ZONE 'America/Sao_Paulo')::date WHERE id=(SELECT review_task_id FROM crm_proposal_workflows WHERE proposal_id=$1)",[p.id,action==='seller']);
 await c.query("INSERT INTO crm_events(opportunity_id,proposal_id,actor,action,details) VALUES($1,$2,$3,$4,$5::jsonb)",[p.opportunity_id,p.id,actor,action==='accept'?'customer_accepted':'customer_requested_seller',JSON.stringify({revision:link.revision,source:actor})]);
 return {state};
}
export async function respondToProposal(token:string,action:unknown){
 if(action!=='accept'&&action!=='seller')throw new CrmError('Selecione uma opção válida.');
 const c=await database().connect();try{await c.query('BEGIN READ WRITE');const result=await recordCustomerResponse(c,token,action);await c.query('COMMIT');return result;}catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
}
/** Only interpret 1/2 for a recently delivered follow-up; ambiguity never accepts a proposal. */
export async function proposalBotResponse(c:any,event:Incoming,session?:any){
 if(event.outgoingActivity||event.outgoingControl||!['1','2'].includes(event.text.trim()))return null;
 const links=(await c.query(`SELECT l.token,l.phone,p.proposal_code,p.number,(SELECT max(f.sent_at) FROM crm_proposal_followups f WHERE f.proposal_id=l.proposal_id AND f.revision=l.revision AND f.day<14) last_notice FROM crm_proposal_customer_links l
 JOIN crm_proposals p ON p.id=l.proposal_id JOIN crm_opportunities o ON o.id=p.opportunity_id
 JOIN crm_proposal_workflows w ON w.proposal_id=p.id WHERE l.expires_at>now() AND p.status='pending' AND o.status='open'
 AND w.state='sent' AND w.customer_state='waiting' AND w.revision=l.revision
 AND EXISTS(SELECT 1 FROM crm_proposal_followups f WHERE f.proposal_id=l.proposal_id AND f.revision=l.revision AND f.day<14 AND f.sent_at>now()-interval '7 days')`)).rows.filter((r:any)=>phoneKey(r.phone)===phoneKey(event.phone)&&(!session?.updated_at||new Date(session.updated_at).getTime()<new Date(r.last_notice).getTime()));
 if(!links.length)return null;
 if(links.length>1)return 'Você possui mais de uma proposta em acompanhamento. Selecione pelo link correspondente:\n'+links.map((l:any)=>`${proposalCode(l)}: ${PUBLIC_SYSTEM_URL}/proposta/${l.token}`).join('\n');
 const link=links[0];
 if(event.text.trim()==='1')return `Para confirmar o aceite da proposta ${proposalCode(link)}, confira os dados e toque em “Confirmar aceite”:\n${PUBLIC_SYSTEM_URL}/proposta/${link.token}`;
 await recordCustomerResponse(c,link.token,'seller','Cliente (WhatsApp)');
 return `Seu pedido de contato sobre a proposta ${proposalCode(link)} foi enviado ao vendedor. Ele retornará para conversar com você.`;
}
