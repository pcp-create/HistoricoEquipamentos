import 'server-only';
/** Stable identity: the opportunity task wins over later proposal review tasks. */
export async function opportunityProcessTask(c:any,opportunityId:string){
 return (await c.query(`SELECT t.* FROM web_tasks t WHERE t.source_key IN ('manual:crm-opportunity:'||$1::text,'manual:crm-visit:'||$1::text)
 OR EXISTS(SELECT 1 FROM crm_task_opportunities l WHERE l.task_id=t.id AND l.opportunity_id=$1::uuid)
 ORDER BY CASE WHEN t.source_key IN ('manual:crm-opportunity:'||$1::text,'manual:crm-visit:'||$1::text) THEN 0 ELSE 1 END,t.id LIMIT 1 FOR UPDATE OF t`,[opportunityId])).rows[0];
}

/** Completion follows the ERP order status, independently of flow/review. */
export async function completeBilledOpportunityTasks(c:any){
 const rows=(await c.query(`SELECT t.id FROM web_tasks t JOIN crm_opportunities o
 ON t.source_key IN ('manual:crm-opportunity:'||o.id,'manual:crm-visit:'||o.id)
 OR EXISTS(SELECT 1 FROM crm_task_opportunities x WHERE x.task_id=t.id AND x.opportunity_id=o.id)
 WHERE t.status<>'completed' AND o.status NOT IN ('lost','cancelled')
 AND EXISTS(SELECT 1 FROM crm_order_links l JOIN crm_proposals p ON p.id=l.proposal_id WHERE p.opportunity_id=o.id AND l.order_id IS NOT NULL)
 AND NOT EXISTS(SELECT 1 FROM crm_order_links l JOIN crm_proposals p ON p.id=l.proposal_id
 LEFT JOIN m8_ordens_servico os ON os.company_id=l.company_id AND os.id_m8=l.order_id
 WHERE p.opportunity_id=o.id AND (l.state NOT IN ('complete','validation_failed') OR (l.order_id IS NOT NULL AND (
 os.id_m8 IS NULL OR os.status NOT IN ('Processado','Processada')))))
 FOR UPDATE OF t`)).rows;
 for(const id of new Set(rows.map((row:any)=>row.id))){
  await c.query("UPDATE web_tasks SET status='completed',kanban_column=NULL,source_resolved=true,completed_at=now(),source_status='OSs processadas',updated_at=now(),updated_by='Sistema',version=version+1 WHERE id=$1",[id]);
  await c.query("INSERT INTO web_task_notes(task_id,title,description,automatic,created_by,created_name) VALUES($1,'Processo comercial concluído','Todas as OSs vinculadas atingiram o status Processado.',true,'Sistema','Sistema')",[id]);
 }
}
