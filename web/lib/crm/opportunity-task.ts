import {opportunityProcessTask} from './canonical-task';
import 'server-only';
import {crmStageDefinitions} from './stage-limits';
import {CrmError} from './model';
import {opportunityEstimator} from './visit-opportunity';

/** Runs atomically with creation; retries return the existing opportunity. */
export async function createOpportunityTask(c:any,opportunity:any,actor:string){
 const customer=opportunity.customer_id
  ? (await c.query("SELECT payload->>'municipioNome' city,payload->>'ufSigla' uf FROM m8_customer_directory WHERE person_id=$1 ORDER BY company_id LIMIT 1",[opportunity.customer_id])).rows[0]
  : (await c.query('SELECT city,uf FROM web_sales_leads WHERE id=$1',[opportunity.lead_id])).rows[0];
 const toEstimator=opportunity.commercial?.stage==='proposal';
 const seller=opportunity.commercial?.sellerEmail||opportunity.created_by||actor;
 const responsible=!toEstimator?(await c.query('SELECT email,display_name FROM web_user_access WHERE email=$1 AND enabled',[seller])).rows[0]:await opportunityEstimator(c,opportunity.customer_id,customer||{});
 if(!responsible)throw new CrmError('Selecione um vendedor ativo para a oportunidade.');
 const task=(await c.query(`INSERT INTO web_tasks(source_key,cycle,origin,title,equipment_name,customer,source_status,priority,assigned_to,first_assigned_at,created_by,updated_by,followers)
 VALUES($1,'manual','CRM',$2,'',$3,'manual','normal',$4,now(),$5,$5,$6::text[]) RETURNING id,version`,[
  `manual:crm-opportunity:${opportunity.id}`,
  `Dar andamento à oportunidade · OP-${opportunity.number} · ${opportunity.customer_name}`.slice(0,160),
  opportunity.customer_name,responsible.email,actor,responsible.email===actor?[]:[actor]
 ])).rows[0];
 await c.query("INSERT INTO web_task_notes(task_id,title,description,automatic,created_by,created_name) VALUES($1,'Oportunidade criada no CRM',$2,true,$3,'Sistema')",[
  task.id,`Oportunidade OP-${opportunity.number}: ${opportunity.title}\nResponsável: ${responsible.display_name}.\n/crm?tab=opportunities&opportunity=${opportunity.id}\n${opportunity.notes||''}`,actor
 ]);
 await c.query("INSERT INTO web_task_notifications(task_id,task_version,recipient,assignment_reason) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING",[
  task.id,task.version,responsible.email,`Dar andamento à oportunidade OP-${opportunity.number}, criada no CRM.`
 ]);
 await syncOpportunityTask(c,opportunity,actor);
 return task;
}

/** Keep the same task number when changing phase, seller or expected closing date. */
export async function syncOpportunityTask(c:any,opportunity:any,actor:string){
 const task=await opportunityProcessTask(c,opportunity.id);
 if(!task)return;
 // Later CRM stages own the assignee; saving an opportunity must not reset it.
 if(opportunity.status==='lost'||(await c.query('SELECT 1 FROM crm_proposal_workflows w JOIN crm_proposals p ON p.id=w.proposal_id WHERE p.opportunity_id=$1 AND w.review_task_id=$2',[opportunity.id,task.id])).rows.length){
  await c.query("UPDATE web_task_reminders SET state='cancelled' WHERE task_id=$1 AND created_by='CRM:fechamento' AND state='pending' AND attempts=0",[task.id]);
  return;
 }
 const stage=opportunity.commercial?.stage||'prospecting';
 const early=['prospecting','qualification'].includes(stage);
 let recipient=opportunity.commercial?.sellerEmail||opportunity.created_by||actor;
 if(stage==='proposal'){
  const customer=opportunity.customer_id?(await c.query("SELECT payload->>'municipioNome' city,payload->>'ufSigla' uf FROM m8_customer_directory WHERE person_id=$1 ORDER BY company_id LIMIT 1",[opportunity.customer_id])).rows[0]:(await c.query('SELECT city,uf FROM web_sales_leads WHERE id=$1',[opportunity.lead_id])).rows[0];
  recipient=(await opportunityEstimator(c,opportunity.customer_id,customer||{})).email;
 }
 const due=early?opportunity.commercial?.closeDate||null:null;
 const closed=opportunity.status==='cancelled';
 const changed=task.assigned_to!==recipient;
 const updated=(await c.query(`UPDATE web_tasks SET assigned_to=$2,due_date=$3,customer=$4,
 status=CASE WHEN $5 THEN 'completed' WHEN source_resolved OR assigned_to IS DISTINCT FROM $2 THEN 'not_started' ELSE status END,
 completed_at=CASE WHEN $5 THEN coalesce(completed_at,now()) ELSE NULL END,source_resolved=$5,
 followers=CASE WHEN assigned_to IS NOT NULL AND assigned_to<>$2 AND NOT assigned_to=ANY(coalesce(followers,ARRAY[]::text[])) THEN array_append(coalesce(followers,ARRAY[]::text[]),assigned_to) ELSE followers END,
 updated_by=$6,updated_at=now(),version=version+1 WHERE id=$1 RETURNING version`,[task.id,recipient,due,opportunity.customer_name,closed,actor])).rows[0];
 if(changed&&!closed){
  const reason=`Responsabilidade transferida pela fase da oportunidade OP-${opportunity.number}: ${crmStageDefinitions.opportunity.find(([key])=>key===stage)?.[1]||stage}.`;
  await c.query("INSERT INTO web_task_notes(task_id,title,description,automatic,created_by,created_name) VALUES($1,'Fase da oportunidade alterada',$2,true,$3,'Sistema')",[task.id,reason,actor]);
  await c.query('INSERT INTO web_task_notifications(task_id,task_version,recipient,assignment_reason) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING',[task.id,updated.version,recipient,reason]);
 }
 // Only cancel reminders owned by this rule; manually scheduled reminders remain intact.
 await c.query("UPDATE web_task_reminders SET state='cancelled' WHERE task_id=$1 AND created_by='CRM:fechamento' AND state='pending' AND attempts=0",[task.id]);
 const days=opportunity.commercial?.alertDays;
 if(!closed&&early&&due&&days!==null&&days!==undefined&&days!==''){
  const at=new Date(due+'T09:00:00-03:00');at.setUTCDate(at.getUTCDate()-Number(days));
  await c.query(`INSERT INTO web_task_reminders(task_id,scheduled_at,recipient,created_by) VALUES($1,$2,$3,'CRM:fechamento')
   ON CONFLICT(task_id,scheduled_at,recipient) DO UPDATE SET state=CASE WHEN web_task_reminders.created_by='CRM:fechamento' AND web_task_reminders.attempts=0 THEN 'pending' ELSE web_task_reminders.state END`,[task.id,at.toISOString(),recipient]);
 }
}
