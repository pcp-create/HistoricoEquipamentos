import 'server-only';
import {database} from '../db';
import {assertTaskAccess} from '../tasks/privacy';
import {commercialSource} from '../tasks/process-flow';
import {CrmError} from './model';
import {visitOpportunityContext} from './visit-opportunity';
import {crmSellerScope,assertCrmVisibility} from './visibility';

export async function taskOpportunityContext(id:string,actor:string,c:any=database()){
 if(!/^[1-9]\d{0,17}$/.test(id))throw new CrmError('Tarefa inválida.');
 await assertTaskAccess(id,actor,c);
 const task=(await c.query('SELECT * FROM web_tasks WHERE id=$1',[id])).rows[0];
 if(!task)throw new CrmError('Tarefa não encontrada.');
 const source=commercialSource(task.source_key);
 const linked=(await c.query('SELECT opportunity_id::text FROM crm_task_opportunities WHERE task_id=$1',[id])).rows[0];
 let opportunity=source.opportunityId||linked?.opportunity_id;
 if(!opportunity&&task.order_id){
  const orders=(await c.query('SELECT DISTINCT p.opportunity_id::text FROM crm_order_links l JOIN crm_proposals p ON p.id=l.proposal_id WHERE l.order_id=$1 AND l.company_id=$2',[task.order_id,task.order_company])).rows;
  if(orders.length>1)throw new CrmError('Esta OS possui mais de uma oportunidade. Abra o processo desejado na tarefa.');
  opportunity=orders[0]?.opportunity_id;
 }
 if(source.proposalId)opportunity=(await c.query('SELECT opportunity_id::text FROM crm_proposals WHERE id=$1',[source.proposalId])).rows[0]?.opportunity_id;
 if(opportunity){await assertCrmVisibility('opportunity',opportunity,await crmSellerScope(actor));return {opportunity_id:opportunity};}
 if(task.task_type==='approval')throw new CrmError('Conclua a aprovação no fluxo de origem.');
 const visit=/^(?:manual:)?visit:([0-9a-f-]{36})$/i.exec(task.source_key);
 if(visit)return visitOpportunityContext(visit[1],actor,c);
 // Keep technical/operational task identity, attachments and permissions intact.
 return {initial:{sourceTaskId:id,title:task.title,notes:`Origem: TAR-${id}\n${task.customer||''}\n${task.equipment_name||''}`,commercial:{stage:'proposal',sellerEmail:await crmSellerScope(actor)||task.assigned_to||actor}}};
}
export async function linkTaskOpportunity(c:any,taskId:string,opportunityId:string,actor:string){
 await c.query('INSERT INTO crm_task_opportunities(task_id,opportunity_id,created_by) VALUES($1,$2,$3)',[taskId,opportunityId,actor]);
 await c.query("INSERT INTO web_task_notes(task_id,title,description,automatic,created_by,created_name) VALUES($1,'Oportunidade vinculada',$2,true,$3,'Sistema')",[taskId,`Continue o processo comercial em /crm?tab=opportunities&opportunity=${opportunityId}`,actor]);
 await c.query('UPDATE web_tasks SET version=version+1,updated_at=now(),updated_by=$2 WHERE id=$1',[taskId,actor]);
}
