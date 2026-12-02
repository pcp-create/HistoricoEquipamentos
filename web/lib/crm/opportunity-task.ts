import 'server-only';
import {opportunityEstimator} from './visit-opportunity';

/** Runs atomically with creation; retries return the existing opportunity. */
export async function createOpportunityTask(c:any,opportunity:any,actor:string){
 const customer=opportunity.customer_id
  ? (await c.query("SELECT payload->>'municipioNome' city,payload->>'ufSigla' uf FROM m8_customer_directory WHERE person_id=$1 ORDER BY company_id LIMIT 1",[opportunity.customer_id])).rows[0]
  : (await c.query('SELECT city,uf FROM web_sales_leads WHERE id=$1',[opportunity.lead_id])).rows[0];
 const responsible=await opportunityEstimator(c,opportunity.customer_id,customer||{});
 const task=(await c.query(`INSERT INTO web_tasks(source_key,cycle,origin,title,equipment_name,customer,source_status,priority,assigned_to,first_assigned_at,created_by,updated_by,followers)
 VALUES($1,'manual','CRM',$2,'',$3,'manual','normal',$4,now(),$5,$5,$6::text[]) RETURNING id,version`,[
  `manual:crm-opportunity:${opportunity.id}`,
  `Dar andamento à oportunidade · OP-${opportunity.number} · ${opportunity.customer_name}`.slice(0,160),
  opportunity.customer_name,responsible.email,actor,responsible.email===actor?[]:[actor]
 ])).rows[0];
 await c.query("INSERT INTO web_task_notes(task_id,title,description,automatic,created_by,created_name) VALUES($1,'Oportunidade criada no CRM',$2,true,$3,'Sistema')",[
  task.id,`Oportunidade OP-${opportunity.number}: ${opportunity.title}\nOrçamentista: ${responsible.display_name}.\n/crm?tab=opportunities&opportunity=${opportunity.id}\n${opportunity.notes||''}`,actor
 ]);
 await c.query("INSERT INTO web_task_notifications(task_id,task_version,recipient,assignment_reason) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING",[
  task.id,task.version,responsible.email,`Dar andamento à oportunidade OP-${opportunity.number}, criada no CRM.`
 ]);
 return task;
}
