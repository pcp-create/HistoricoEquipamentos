import 'server-only';
import {CrmError} from './model';
import {opportunityProcessTask} from './canonical-task';
/** Prefer the commercial process identity; report-review tasks are independent. */
export async function primaryOrderTask(c:any,company:number,orderId:string){
 const opportunities=(await c.query(`SELECT DISTINCT p.opportunity_id FROM crm_order_links l JOIN crm_proposals p ON p.id=l.proposal_id WHERE l.company_id=$1 AND l.order_id=$2`,[company,orderId])).rows;
 const candidates=new Map<string,any>();
 for(const row of opportunities){const task=await opportunityProcessTask(c,row.opportunity_id);if(task)candidates.set(String(task.id),task);}
 if(!candidates.size){
  const rows=(await c.query(`SELECT t.* FROM web_tasks t WHERE t.order_company=$1 AND t.order_id=$2 AND t.source_key LIKE 'manual:schedule-operation:%' ORDER BY t.id FOR UPDATE`,[company,orderId])).rows;
  for(const task of rows)candidates.set(String(task.id),task);
 }
 if(candidates.size!==1)throw new CrmError(candidates.size?'Esta OS possui mais de uma tarefa principal. Defina a tarefa principal antes de gerar o fechamento.':'A OS precisa de uma tarefa principal vinculada para gerar o fechamento.');
 const task=[...candidates.values()][0];
 if((await c.query('SELECT 1 FROM crm_closings WHERE task_id=$1',[task.id])).rows.length)throw new CrmError('A tarefa principal já acompanha outro fechamento. Confira o processo vinculado.');
 return task;
}
