/** Runs within the opportunity transaction, after conversion and delivery guards. */
export async function loseOpportunityProposals(c:any,opportunityId:string,actor:string,reason?:string){
 const rows=(await c.query("UPDATE crm_proposals SET status='lost',version=version+1,updated_at=now(),updated_by=$2 WHERE opportunity_id=$1 AND status='pending' RETURNING id",[opportunityId,actor])).rows;
 for(const proposal of rows){
  await c.query("INSERT INTO crm_events(actor,action,opportunity_id,proposal_id,details) VALUES($1,'proposal_lost',$2,$3,$4::jsonb)",[actor,opportunityId,proposal.id,JSON.stringify({source:'opportunity_lost',reason})]);
 }
 return rows.length;
}

/** Atomic cancellation; callers lock the opportunity and enforce delivery/order guards. */
export async function cancelOpportunityProposals(c:any,opportunityId:string,actor:string,reason:string){
 const rows=(await c.query("UPDATE crm_proposals SET status='cancelled',version=version+1,updated_at=now(),updated_by=$2 WHERE opportunity_id=$1 AND status='pending' RETURNING id",[opportunityId,actor])).rows;
 for(const proposal of rows){
  await c.query("INSERT INTO crm_events(actor,action,opportunity_id,proposal_id,details) VALUES($1,'cancel_proposal',$2,$3,$4::jsonb)",[actor,opportunityId,proposal.id,JSON.stringify({source:'opportunity_cancelled',reason})]);
 }
 const tasks=(await c.query(`UPDATE web_tasks t SET status='completed',source_resolved=true,source_status='Oportunidade cancelada',completed_at=coalesce(completed_at,now()),updated_at=now(),updated_by=$2,version=t.version+1
 WHERE t.status<>'completed' AND EXISTS(SELECT 1 FROM crm_proposal_workflows w JOIN crm_proposals p ON p.id=w.proposal_id WHERE p.opportunity_id=$1 AND p.status IN ('cancelled','lost') AND w.review_task_id=t.id) RETURNING t.id`,[opportunityId,actor])).rows;
 for(const task of tasks)await c.query("INSERT INTO web_task_notes(task_id,title,description,automatic,created_by,created_name) VALUES($1,'Tarefa encerrada por cancelamento da oportunidade',$2,true,$3,'Sistema')",[task.id,'Propostas vinculadas canceladas automaticamente. Motivo: '+reason,actor]);
 return rows.length;
}
