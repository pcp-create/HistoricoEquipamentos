import {concludeOrderReview} from './order-alert-review-store';
import {assertTaskAccess} from '../tasks/privacy';
import {primaryOrderTask} from '../crm/order-process-task';
import 'server-only';
import {createReportClosing} from '../crm/closings';
import {createReportOpportunity} from '../crm/report-opportunity';
import {selectedOrderTaskAction,reportProcessAction} from '../tasks/order-actions';
import {repairOrderReportTasks} from '../tasks/order-task-repair';
import {database} from '../db';
import {Forbidden} from '../auth';
import {createTask,TaskInputError} from '../tasks/store';
import {validateAlertTask} from './checklist-alerts';
import {orderReportPdf} from './order-report-store';
export async function createOrderTask(body:any,email:string,deps={pdf:orderReportPdf,create:createTask}){
 if(!/^\d{1,18}$/.test(body?.scheduleId||'')||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(body?.requestId||''))throw new TaskInputError('Solicitação inválida.');
 if(body.operationId!==undefined&&!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(body.operationId))throw new TaskInputError('Operação inválida.');
 let input;try{input=validateAlertTask(body);}catch(e){throw new TaskInputError((e as Error).message);}
 const c=await database().connect();
 try{
  await c.query('BEGIN READ WRITE');
  await c.query('SELECT pg_advisory_xact_lock(728001)');
  const user=(await c.query('SELECT enabled,display_name FROM web_user_access WHERE email=$1',[email])).rows[0];
  if(!user?.enabled)throw new Forbidden();
  const schedule=(await c.query('SELECT * FROM web_service_schedules WHERE id=$1 FOR UPDATE',[body.scheduleId])).rows[0];
  if(!schedule)throw new TaskInputError('Programação não encontrada.');
  await repairOrderReportTasks(c);
  const source=`manual:order-report-task:${schedule.id}:${body.operationId?'operation:'+body.operationId+':':''}${email}:${body.requestId}`;
  const existing=(await c.query('SELECT id::text,action_id FROM web_tasks WHERE source_key=$1',[source])).rows[0];
  if(existing){if(body.actionId&&String(existing.action_id)!==String(body.actionId))throw new TaskInputError('Este envio já criou uma tarefa com outra ação. Consulte a tarefa antes de reenviar.');await c.query('COMMIT');return {taskId:existing.id};}
  const selected=await selectedOrderTaskAction(c,body.actionId);
  const processAction=selected&&reportProcessAction(selected.name);
  if((selected&&!processAction)||(!selected&&(input.taskType!=='approval'||body.orderReview)))throw new TaskInputError('Selecione Gerar fechamento ou Gerar Proposta.');
  const action=selected?{...selected,name:processAction}:null;
  const generatesOpportunity=['gerar proposta','gerar oportunidade','gerar orçamento'].includes(action?.name?.trim().toLocaleLowerCase('pt-BR')||'');
  const generatesClosing=action?.name?.trim().toLocaleLowerCase('pt-BR')==='gerar fechamento';
  if(generatesClosing){
   const prior=(await c.query('SELECT task_id FROM crm_closings WHERE company_id=$1 AND order_id=$2 AND removed_at IS NULL',[schedule.company_id,schedule.order_id])).rows[0];
   if(prior){await assertTaskAccess(String(prior.task_id),email,c);await c.query('COMMIT');return {taskId:String(prior.task_id)};}
  }
  const mainTask=generatesClosing?await primaryOrderTask(c,Number(schedule.company_id),String(schedule.order_id)):null;
  if(mainTask&&!(await c.query('SELECT 1 FROM web_user_access WHERE email=$1 AND enabled',[input.assignedTo])).rows.length)throw new TaskInputError('Selecione um responsável ativo.');
  if(mainTask)await assertTaskAccess(String(mainTask.id),email,c);
  const allOperations=(await c.query("SELECT * FROM web_service_operations WHERE schedule_id=$1 AND status<>'cancelled' ORDER BY position,id FOR UPDATE",[schedule.id])).rows.filter(o=>o.document.checklistId||o.document.checklistRun);
  const operations=body.operationId?allOperations.filter(o=>String(o.id)===String(body.operationId)):allOperations;
  if(!operations.length)throw new TaskInputError('A OS não possui relatório técnico para anexar.');
  if(operations.some(o=>!['reviewed','completed'].includes(o.status)||!o.document.checklistRun))throw new TaskInputError('Conclua a revisão das operações selecionadas antes de gerar a tarefa. O anexo deve ser o relatório final.');
  if(body.orderReview){
   if(!generatesClosing||body.operationId)throw new TaskInputError('A conclusão conjunta da revisão é permitida somente para o fechamento da OS.');
   const settings=(await c.query('SELECT document FROM web_service_schedule_settings WHERE id=1')).rows[0]?.document||{};
   try{await concludeOrderReview(c,schedule,settings,email,body.orderReview);}catch(e){throw new TaskInputError((e as Error).message);}
  }
  const pdf=await deps.pdf({scheduleId:String(schedule.id),operationIds:operations.map(o=>o.id),mode:input.reportMode},email,false,c);
  const order=(await c.query('SELECT numero_sequencia FROM m8_ordens_servico WHERE company_id=$1 AND id_m8=$2',[schedule.company_id,schedule.order_id])).rows[0];
  const result=mainTask?{task:mainTask}:await deps.create({taskType:generatesOpportunity||generatesClosing?'standard':input.taskType,title:`${action? action.name+" · OS":"Tarefa da OS"} ${order?.numero_sequencia||schedule.order_id}${body.operationId?" · Operação "+String(operations[0].position).padStart(2,"0"):""}`,description:input.description,assignedTo:input.assignedTo,priority:'normal',dueDate:'',orderCompany:String(schedule.company_id),orderId:String(schedule.order_id)}, {id:email,email,user_metadata:{display_name:user.display_name||email}},c);
  const taskId=String(result.task.id);
  if(!mainTask)await c.query("UPDATE web_tasks SET source_key=$2,origin=$3,action_id=$4,action_name=$5 WHERE id=$1",[taskId,source,'Revisão de Relatório',action?.id||null,action?.name||null]);
  if(mainTask)await c.query("INSERT INTO web_task_notes(task_id,title,description,automatic,created_by,created_name) VALUES($1,'Fechamento solicitado',$2,false,$3,$4)",[taskId,input.description,email,user.display_name||email]);
  await c.query('INSERT INTO web_task_attachments(task_id,filename,content_type,content,created_by,created_name) VALUES($1,$2,$3,$4,$5,$6)',[taskId,pdf.filename,'application/pdf',Buffer.from(pdf.bytes),email,user.display_name||email]);
  if(generatesClosing){
   await createReportClosing(c,taskId,Number(schedule.company_id),String(schedule.order_id),input.description,email);
   await c.query("UPDATE web_tasks SET assigned_to=$2,updated_by=$3,updated_at=now(),version=version+1 WHERE id=$1",[taskId,input.assignedTo,email]);
  }
  if(generatesOpportunity)await createReportOpportunity(c,taskId,Number(schedule.company_id),String(schedule.order_id),input.description,email);
  await c.query('COMMIT');return {taskId};
 }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
}
