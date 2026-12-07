/** Runs within the opportunity transaction, after conversion and delivery guards. */
export async function loseOpportunityProposals(c:any,opportunityId:string,actor:string,reason?:string){
 const rows=(await c.query("UPDATE crm_proposals SET status='lost',version=version+1,updated_at=now(),updated_by=$2 WHERE opportunity_id=$1 AND status='pending' RETURNING id",[opportunityId,actor])).rows;
 for(const proposal of rows){
  await c.query("INSERT INTO crm_events(actor,action,opportunity_id,proposal_id,details) VALUES($1,'proposal_lost',$2,$3,$4::jsonb)",[actor,opportunityId,proposal.id,JSON.stringify({source:'opportunity_lost',reason})]);
  await c.query("UPDATE web_tasks SET status='completed',source_resolved=true,source_status='Proposta perdida com a oportunidade',completed_at=now(),updated_at=now(),updated_by=$2,version=version+1 WHERE id=(SELECT review_task_id FROM crm_proposal_workflows WHERE proposal_id=$1) AND status<>'completed'",[proposal.id,actor]);
 }
 return rows.length;
}
