import {priceManager} from "./price-manager";
import { proposalCode } from "./proposal-code";
import {reviewItemPrices} from './item-price-approval';
import 'server-only';
import {assignProposalTask,proposalSeller} from './process-task';
import {database} from '../db';
import {canOpenPath,userModules} from '../user-modules';
import {CrmError,text,uuid,version} from './model';
import {missingProposalFields,proposalFieldNames} from './proposal-required';
import {initialProposalWorkflow,transitionProposalWorkflow} from './proposal-workflow';
import {canEditProposalReview} from './review-access';
import {isReviewManager} from './review-admin';

/** Atomically assign or complete a review; callers must also enforce CRM route access. */
export async function changeProposalReview(input:any, actor:string,checkPrices=reviewItemPrices) {
 const approvalRequest=input?.action==='request_price_approval';
 if(approvalRequest)input={...input,action:'request_review'};
 const id=uuid(input?.id), expected=version(input?.version);
 if(!['request_review','complete_review','reopen_proposal'].includes(input?.action))throw new CrmError('Ação de revisão inválida.');
 const c=await database().connect();
 try {
  await c.query('BEGIN READ WRITE');
  const proposal=(await c.query('SELECT p.*,EXISTS(SELECT 1 FROM crm_closings cl WHERE cl.proposal_id=p.id) closing,o.customer_name,o.lead_id,o.status opportunity_status FROM crm_proposals p JOIN crm_opportunities o ON o.id=p.opportunity_id WHERE p.id=$1 FOR UPDATE OF p,o',[id])).rows[0];
  if(!proposal||proposal.version!==expected)throw new CrmError('A proposta foi alterada. Atualize antes de continuar.');
  const resumeLost=proposal.status==='lost'&&proposal.opportunity_status==='open'&&input.action==='request_review'&&!approvalRequest&&!proposal.closing;
  if(['won','lost','cancelled'].includes(proposal.status)&&!resumeLost)throw new CrmError('Esta proposta não está disponível para revisão.');
  if(proposal.opportunity_status!=='open')throw new CrmError('A oportunidade não está disponível para revisão.');
  if((await c.query("SELECT 1 FROM crm_proposal_email_attempts WHERE proposal_id=$1 AND state IN ('sending','uncertain')",[id])).rows.length)throw new CrmError('Há um envio de e-mail em andamento ou aguardando conferência.');
  await c.query('INSERT INTO crm_proposal_workflows(proposal_id) VALUES($1) ON CONFLICT DO NOTHING',[id]);
  const row=(await c.query('SELECT * FROM crm_proposal_workflows WHERE proposal_id=$1 FOR UPDATE',[id])).rows[0];
  const current={state:row.state,revision:row.revision,lastSentRevision:row.last_sent_revision} as ReturnType<typeof initialProposalWorkflow>;
  if(approvalRequest){
   if(!['creating','in_review'].includes(current.state)||(current.state==='in_review'&&!canEditProposalReview(row,actor)&&!await isReviewManager(c,actor)))throw new CrmError('Somente os responsáveis pela revisão podem solicitar aprovação nesta etapa.');
   const prices=await checkPrices(c,id,proposal.document,proposal.lead_id||'');
   if(!prices.items.some(i=>!i.approved))throw new CrmError('Não há itens pendentes de aprovação.');
  }
  let next;try{next=approvalRequest&&current.state==='in_review'?current:transitionProposalWorkflow(current,input.action);}catch{throw new CrmError('A revisão não pode ser alterada nesta etapa.');}
  if(input.action==='complete_review'){
   const type=(await c.query('SELECT equipment_required FROM crm_proposal_types WHERE id=$1',[proposal.type_id])).rows[0];
   const missing=missingProposalFields(proposal.document,!proposal.closing&&type?.equipment_required !== false,!!proposal.lead_id);
   if(missing.length)throw new CrmError('Preencha os campos obrigatórios: '+missing.map(key=>proposalFieldNames[key]).join(', ')+'.');
  }
  if(input.action==='reopen_proposal'){
   if(proposal.status!=='pending'||(await c.query("SELECT 1 FROM crm_order_links WHERE proposal_id=$1 AND state NOT IN ('complete','validation_failed')",[id])).rows.length)throw new CrmError('Não é possível voltar à criação com uma OS em andamento.');
   if(current.state==='in_review'&&!canEditProposalReview(row,actor)&&!await isReviewManager(c,actor))throw new CrmError('Somente o solicitante, o revisor ou um gestor/administrador pode interromper a revisão.');
   await c.query("UPDATE crm_proposal_workflows SET customer_state='waiting',customer_state_at=NULL,state='creating',revision=$2,reviewer=NULL,review_requested_by=NULL,reviewed_by=NULL,reviewed_at=NULL,updated_at=now() WHERE proposal_id=$1",[id,next.revision]);
   await c.query("UPDATE web_tasks SET status='not_started',source_status='Proposta em criação',source_resolved=false,completed_at=NULL,updated_by=$2,updated_at=now(),version=version+1 WHERE id=$1",[row.review_task_id,actor]);
  } else if(input.action==='request_review'){
   if(resumeLost){
    if((await c.query("SELECT 1 FROM crm_order_links WHERE proposal_id=$1 AND (order_id IS NOT NULL OR state NOT IN ('complete','validation_failed'))",[id])).rows.length)throw new CrmError('Não é possível revisar uma proposta com pedido criado ou em andamento.');
    await c.query("UPDATE crm_proposals SET status='pending' WHERE id=$1",[id]);
    proposal.status='pending';
   }
   const reviewer=text(input.reviewer,254,true,'Revisor').toLowerCase(), comment=text(input.comment??'',2000,false,'Comentário da revisão');
   const employee=(await c.query('SELECT * FROM web_user_access WHERE email=$1 AND enabled',[reviewer])).rows[0];
   if(!employee||!canOpenPath(userModules(employee),'/crm'))throw new CrmError('Selecione um funcionário ativo com acesso ao CRM.');
   if(approvalRequest&&!priceManager(employee))throw new CrmError('Selecione um gestor autorizado a aprovar os itens.');
   const task=await assignProposalTask(c,proposal,{...row,revision:next.revision},reviewer,actor,'Aguardando revisão',`Revisar proposta ${proposalCode(proposal)} · Rev.${next.revision}`,comment||(approvalRequest?'Aprovação dos itens abaixo do mínimo solicitada.':'Revisão de proposta solicitada.'));
   await c.query('INSERT INTO web_task_notes(task_id,title,description,automatic,created_by,created_name) VALUES($1,$2,$3,false,$4,coalesce((SELECT display_name FROM web_user_access WHERE email=$4),$4))',[task.id,'Solicitação de revisão',comment||(approvalRequest?'Aprovação dos itens abaixo do mínimo solicitada.':'Revisão de proposta solicitada.'),actor]);
   await c.query("UPDATE crm_proposal_workflows SET customer_state='waiting',customer_state_at=NULL,state=$2,revision=$3,reviewer=$4,review_requested_by=$5,review_task_id=$6,reviewed_by=NULL,reviewed_at=NULL,updated_at=now() WHERE proposal_id=$1",[id,next.state,next.revision,reviewer,actor,task.id]);
  } else {
   if(current.state==='in_review'&&!canEditProposalReview(row,actor)&&!await isReviewManager(c,actor))throw new CrmError('Somente o solicitante, o revisor designado ou um gestor/administrador pode concluir esta revisão.');
   const prices=await checkPrices(c,id,proposal.document,proposal.lead_id||'');
   const pendingCount=prices.items.filter(i=>!i.approved).length;
   if(pendingCount){await c.query('ROLLBACK');return {...current,needsPriceApprovalConfirmation:true,requiresPriceApproval:true,pendingCount,version:proposal.version};}
   await c.query("UPDATE crm_proposal_workflows SET state='reviewed',reviewed_by=$2,reviewed_at=now(),updated_at=now() WHERE proposal_id=$1",[id,actor]);
   const sellerEmail=await proposalSeller(c,proposal.document);
   if(!proposal.document.commercial?.sellerEmail?.trim()){
    proposal.document={...proposal.document,commercial:{...proposal.document.commercial,sellerEmail}};
    await c.query('UPDATE crm_proposals SET document=$2::jsonb WHERE id=$1',[id,JSON.stringify(proposal.document)]);
   }
   await assignProposalTask(c,proposal,row,sellerEmail,actor,'Proposta revisada',`Dar andamento à proposta ${proposalCode(proposal)} · Rev.${next.revision}`,'Proposta revisada. A responsabilidade pelo processo foi transferida ao vendedor para dar continuidade à venda.');
  }
  const updated=(await c.query('UPDATE crm_proposals SET version=version+1,updated_by=$2,updated_at=now() WHERE id=$1 RETURNING version',[id,actor])).rows[0];
  await c.query('INSERT INTO crm_events(opportunity_id,proposal_id,actor,action,details) VALUES($1,$2,$3,$4,$5::jsonb)',[proposal.opportunity_id,id,actor,input.action,JSON.stringify({resumedFromLost:resumeLost,revision:next.revision,reviewer:input.action==='request_review'?input.reviewer:actor})]);
  await c.query('COMMIT');return {...next,version:updated.version,needsPriceApprovalConfirmation:false,pendingCount:0};
 } catch(e){await c.query('ROLLBACK');throw e;} finally{c.release();}
}

export async function cancelProposal(input:any, actor:string) {
 const id=uuid(input?.id), expected=version(input?.version),reason=text(input?.reason,4000,true,'Justificativa do cancelamento');
 const c=await database().connect();
 try {
  await c.query('BEGIN READ WRITE');
  const p=(await c.query('SELECT p.* FROM crm_proposals p JOIN crm_opportunities o ON o.id=p.opportunity_id WHERE p.id=$1 FOR UPDATE OF p,o',[id])).rows[0];
  if(!p||p.version!==expected)throw new CrmError('A proposta foi alterada. Atualize antes de cancelar.');
  if((await c.query('SELECT 1 FROM crm_closings WHERE proposal_id=$1',[id])).rows.length)throw new CrmError('O fechamento acompanha a OS vinculada. Use Em fechamento para revisar os dados.');
  if(p.status!=='pending')throw new CrmError('Esta proposta está encerrada ou possui uma OS em andamento.');
  if((await c.query("SELECT 1 FROM crm_order_links WHERE proposal_id=$1 AND (order_id IS NOT NULL OR state NOT IN ('complete','validation_failed'))",[id])).rows.length)throw new CrmError('Não é possível cancelar uma proposta com pedido criado ou em andamento.');
  if((await c.query("SELECT 1 FROM crm_proposal_email_attempts WHERE proposal_id=$1 AND state IN ('sending','uncertain')",[id])).rows.length)throw new CrmError('Há um envio de e-mail em andamento ou aguardando conferência.');
  const wf=(await c.query('SELECT * FROM crm_proposal_workflows WHERE proposal_id=$1 FOR UPDATE',[id])).rows[0];
  if(wf?.state==='in_review'&&!canEditProposalReview(wf,actor)&&!await isReviewManager(c,actor))throw new CrmError('Somente o solicitante, o revisor ou um gestor/administrador pode cancelar durante a revisão.');
  await c.query("UPDATE web_tasks SET status='not_started',source_status='Proposta cancelada — dar continuidade à oportunidade',source_resolved=false,completed_at=NULL,updated_by=$2,updated_at=now(),version=version+1 WHERE id=$1 AND status<>'completed'",[wf?.review_task_id||null,actor]);
  const updated=(await c.query("UPDATE crm_proposals SET status='cancelled',version=version+1,updated_by=$2,updated_at=now() WHERE id=$1 RETURNING version",[id,actor])).rows[0];
  await c.query("INSERT INTO crm_events(opportunity_id,proposal_id,actor,action,details) VALUES($1,$2,$3,'cancel_proposal',$4::jsonb)",[p.opportunity_id,id,actor,JSON.stringify({reason})]);
  await c.query('COMMIT');return updated;
 }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
}
