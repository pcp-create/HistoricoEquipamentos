import {opportunityProcessTask} from './canonical-task';
import 'server-only';
import {CrmError,text} from './model';

export function lossDetails(input:any) {
 const reason=text(input?.reason??'',4000),actionPlan=text(input?.actionPlan??'',4000);
 if(!reason||!actionPlan)throw new CrmError('Informe a justificativa da perda e o plano de ação para evitar novas perdas.');
 return {reason,actionPlan};
}
/** Called inside the opportunity transaction, after its version lock. */
export async function createOpportunityLossTask(c:any,opportunity:any,actor:string,loss:{reason:string;actionPlan:string}) {
 const seller=opportunity.commercial?.sellerEmail||opportunity.created_by;
 const employee=(await c.query('SELECT to_jsonb(u)->\'managers\' managers FROM web_user_access u WHERE email=$1 AND enabled',[seller])).rows[0];
 const managers=Array.isArray(employee?.managers)?employee.managers.filter((email:any)=>typeof email==='string'&&email.toLowerCase()!==seller.toLowerCase()).map((email:string)=>email.trim().toLowerCase()):[];
 const users=managers.length?(await c.query('SELECT email,phone FROM web_user_access WHERE enabled AND lower(email)=ANY($1::text[])',[managers])).rows:[];
 const manager=managers.map((email:string)=>users.find((u:any)=>u.email.toLowerCase()===email)).find(Boolean);
 if(!manager)throw new CrmError('Cadastre um gestor imediato ativo para o vendedor responsável antes de registrar a perda.');
 if(!manager.phone?.trim())throw new CrmError('Cadastre o WhatsApp do gestor imediato para receber a tarefa.');
 const description=`Oportunidade OP-${opportunity.number} · ${opportunity.title}\nCliente: ${opportunity.customer_name}\n\nJustificativa da perda:\n${loss.reason}\n\nPlano de ação para evitar novas perdas:\n${loss.actionPlan}\n\n/crm?tab=opportunities&opportunity=${opportunity.id}`;
 const task=await opportunityProcessTask(c,opportunity.id);
 if(!task)throw new CrmError('A oportunidade não possui uma tarefa vinculada para análise da perda.');
 const updated=(await c.query(`UPDATE web_tasks SET assigned_to=$2,task_type='approval',approval_state='pending',approval_description=$3,approval_approver=$2,
 approval_decided_at=NULL,approval_decided_by=NULL,approval_reason=NULL,source_status='Aguardando análise da perda',
 status='not_started',kanban_column=NULL,source_resolved=false,completed_at=NULL,updated_at=now(),updated_by=$4,version=version+1,
 followers=CASE WHEN assigned_to IS NOT NULL AND NOT assigned_to=ANY(coalesce(followers,ARRAY[]::text[])) THEN array_append(coalesce(followers,ARRAY[]::text[]),assigned_to) ELSE followers END
 WHERE id=$1 RETURNING version`,[task.id,manager.email,description,actor])).rows[0];
 await c.query(`INSERT INTO web_task_notes(task_id,title,description,automatic,created_by,created_name) VALUES($1,'Perda de oportunidade registrada',$2,true,$3,coalesce((SELECT display_name FROM web_user_access WHERE email=$3),$3))`,[task.id,description,actor]);
 await c.query("INSERT INTO web_task_notifications(task_id,task_version,recipient,kind,assignment_reason) VALUES($1,$4,$2,'assignment',$3)",[task.id,manager.email,'Analisar a justificativa da perda e aprovar o plano de ação.',updated.version]);
 return {...loss,taskId:String(task.id),manager:manager.email};
}
