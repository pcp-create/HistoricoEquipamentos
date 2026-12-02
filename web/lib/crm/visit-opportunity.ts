import 'server-only';
import {database} from '../db';
import {CrmError,uuid} from './model';
import {visitIdentity} from '../visits/store';
import {canManageVisits} from '../access-roles';
import {Forbidden} from '../auth';
import {cityKey} from '../tasks/territories';

export async function visitOpportunityContext(id:string,actor:string,c:any=database()) {
 uuid(id);
 const user=await visitIdentity(c,actor);
 const visit=(await c.query('SELECT * FROM web_sales_visits WHERE id=$1',[id])).rows[0];
 if(!visit || (visit.seller!==actor&&!canManageVisits(user)))throw new Forbidden();
 if(visit.status!=='completed')throw new CrmError('Registre a realização da visita antes de gerar a oportunidade.');
 const linked=(await c.query('SELECT opportunity_id FROM crm_visit_opportunities WHERE visit_id=$1',[id])).rows[0];
 if(linked)return {opportunity_id:linked.opportunity_id,visit};
 const lead=visit.customer_key.startsWith('lead:');
 const customer=lead?(await c.query('SELECT name,city,uf FROM web_sales_leads WHERE id=$1',[visit.customer_key.slice(5)])).rows[0]:(await c.query("SELECT name,company_id,payload->>'municipioNome' city,payload->>'ufSigla' uf FROM m8_customer_directory WHERE person_id=$1 ORDER BY company_id LIMIT 1",[visit.customer_key.slice(3)])).rows[0];
 if(!customer)throw new CrmError('Cliente da visita não encontrado.');
 return {visit,initial:{sourceVisitId:id,customer_id:lead?'':visit.customer_key.slice(3),lead_id:lead?visit.customer_key.slice(5):'',customer_name:customer.name,company_id:customer.company_id||1,title:`Visita comercial — ${customer.name}`.slice(0,200),notes:[visit.description,visit.outcome,visit.phone?`Telefone: ${visit.phone}`:''].filter(Boolean).join('\n'),commercial:{sellerEmail:visit.seller||'',origin:'visit',stage:'proposal',contact:visit.contact||''}},customer};
}
export async function opportunityEstimator(c:any,customerId:any,customer:any){
 const direct=!!customerId?(await c.query('SELECT assignee FROM web_customer_registry WHERE company_id=1 AND person_id=$1',[customerId])).rows[0]?.assignee:null;
 const territory=direct?null:(await c.query('SELECT assignee FROM web_task_territories WHERE city_key=$1 AND uf=$2 ORDER BY id LIMIT 1',[cityKey(customer.city||''),String(customer.uf||'').toUpperCase()])).rows[0]?.assignee;
 let email=direct||territory;
 if(!email){
  const defaults=(await c.query("SELECT email FROM web_user_access WHERE enabled AND (lower(display_name)='danieli' OR lower(display_name) LIKE 'danieli %') ORDER BY email")).rows;
  if(defaults.length!==1)throw new CrmError('Não foi possível identificar a orçamentista Danieli. Confira seu cadastro de usuário.');
  email=defaults[0].email;
 }
 const responsible=(await c.query('SELECT email,display_name FROM web_user_access WHERE email=$1 AND enabled',[email])).rows[0];
 if(!responsible)throw new CrmError('O orçamentista configurado está inativo. Atualize o cadastro do cliente ou a Divisão Comercial.');
 return responsible;
}
export async function transferVisitOpportunity(c:any,visit:any,opportunity:any,actor:string,customer:any) {
 const responsible=await opportunityEstimator(c,visit.customer_key.startsWith('m8:')?visit.customer_key.slice(3):null,customer);
 const email=responsible.email;
 const task=(await c.query("SELECT * FROM web_tasks WHERE source_key=ANY($1::text[]) ORDER BY id LIMIT 1 FOR UPDATE",[[`visit:${visit.id}`,`manual:visit:${visit.id}`]])).rows[0];
 if(!task)throw new CrmError('Tarefa da visita não encontrada.');
 const updated=(await c.query(`UPDATE web_tasks SET source_key=$2,cycle='manual',origin='Visita comercial',source_status='manual',source_resolved=false,status='not_started',completed_at=NULL,kanban_column=NULL,assigned_to=$3,title=$4,version=version+1,updated_at=now(),updated_by=$5,first_assigned_at=COALESCE(first_assigned_at,now()) WHERE id=$1 RETURNING *`,[task.id,`manual:crm-visit:${opportunity.id}`,email,`Desenvolver proposta · OP-${opportunity.number} · ${opportunity.customer_name}`.slice(0,160),actor])).rows[0];
 await c.query('INSERT INTO crm_visit_opportunities(visit_id,opportunity_id,task_id,created_by) VALUES($1,$2,$3,$4)',[visit.id,opportunity.id,task.id,actor]);
 await c.query("INSERT INTO web_task_notes(task_id,title,description,automatic,created_by,created_name) VALUES($1,'Oportunidade gerada na visita',$2,true,$3,'Sistema')",[task.id,`Oportunidade OP-${opportunity.number}. Orçamentista: ${responsible.display_name}.\n/CRM: /crm?tab=opportunities&opportunity=${opportunity.id}\n${opportunity.notes||''}`,actor]);
 await c.query("INSERT INTO web_task_notifications(task_id,task_version,recipient,assignment_reason) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING",[task.id,updated.version,email,`Desenvolver proposta da oportunidade OP-${opportunity.number}, originada da visita comercial.`]);
 await c.query("UPDATE web_task_reminder_series SET active=false WHERE task_id=$1",[task.id]);
 await c.query("UPDATE web_task_reminders SET state='cancelled' WHERE task_id=$1 AND state='pending'",[task.id]);
}
