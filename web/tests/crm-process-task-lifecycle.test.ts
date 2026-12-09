import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {completeBilledOpportunityTasks,opportunityProcessTask} from '../lib/crm/canonical-task';
import {manuallyCompletableTask} from '../lib/tasks/completion-policy';
const oid='00000000-0000-4000-8000-000000000001';
test('opportunity tasks cannot be completed manually, including linked manual tasks',()=>{
 for(const source_key of [`manual:crm-opportunity:${oid}`,`manual:crm-visit:${oid}`,`manual:crm-review:${oid}:review`])assert.equal(manuallyCompletableTask({source_key}),false);
 assert.equal(manuallyCompletableTask({source_key:'manual:other',processes:[{kind:'opportunity'}]}),false);
 assert.equal(manuallyCompletableTask({source_key:'manual:other'}),true);
});
test('same task closes when all orders are processed, independently of operation review; retries are idempotent',async()=>{
 const db=new PGlite();try{
 await db.exec(`CREATE TABLE crm_opportunities(id uuid,status text);
 CREATE TABLE crm_task_opportunities(task_id int,opportunity_id uuid);
 CREATE TABLE web_tasks(id int,source_key text,status text,kanban_column text,source_resolved bool,completed_at timestamptz,source_status text,updated_at timestamptz,updated_by text,version int DEFAULT 1);
 CREATE TABLE crm_proposals(id int,opportunity_id uuid);
 CREATE TABLE crm_order_links(proposal_id int,company_id int,order_id int,state text);
 CREATE TABLE m8_ordens_servico(company_id int,id_m8 int,status text,status_lancamento_id int);
 CREATE TABLE web_service_schedules(id int,company_id int,order_id int);
 CREATE TABLE web_service_operations(schedule_id int,status text);
 CREATE TABLE web_task_notes(task_id int,title text,description text,automatic bool,created_by text,created_name text);
 INSERT INTO crm_opportunities VALUES('${oid}','won');
 INSERT INTO web_tasks(id,source_key,status) VALUES(96,'manual:crm-opportunity:${oid}','in_progress');
 INSERT INTO crm_proposals VALUES(1,'${oid}');
 INSERT INTO crm_order_links VALUES(1,1,10,'complete'),(1,1,11,'complete');
 INSERT INTO m8_ordens_servico VALUES(1,10,'Processado',19),(1,11,'Pendente',51);
 INSERT INTO web_service_schedules VALUES(1,1,10);
 INSERT INTO web_service_operations VALUES(1,'awaiting_review');`);
 assert.equal((await opportunityProcessTask(db,oid)).id,96);
 const state=async()=> (await db.query<any>('SELECT status FROM web_tasks WHERE id=96')).rows[0].status;
 await completeBilledOpportunityTasks(db);assert.equal(await state(),'in_progress');
 await db.exec("UPDATE m8_ordens_servico SET status='Processado',status_lancamento_id=19");
 await completeBilledOpportunityTasks(db);assert.equal(await state(),'completed');
 await db.exec("UPDATE web_service_operations SET status='reviewed'");
 await completeBilledOpportunityTasks(db);assert.equal(await state(),'completed');
 await completeBilledOpportunityTasks(db);
 assert.equal((await db.query('SELECT * FROM web_task_notes')).rows.length,1);
 }finally{await db.close()}
});

import {assignProposalTask} from '../lib/crm/process-task';
import {createOpportunityLossTask} from '../lib/crm/opportunity-loss';
test('review and loss reuse the opportunity task and loss uses the seller manager, not the actor manager',async()=>{
 const db=new PGlite();try{
 await db.exec(`CREATE TABLE web_tasks(id int PRIMARY KEY,source_key text,due_date date,cycle text,origin text,title text,equipment_name text,customer text,priority text,assigned_to text,first_assigned_at timestamptz,created_by text,updated_by text,followers text[] DEFAULT '{}',source_status text,status text,kanban_column text,source_resolved bool,completed_at timestamptz,updated_at timestamptz,version int DEFAULT 1,task_type text,approval_state text,approval_description text,approval_approver text,approval_decided_at timestamptz,approval_decided_by text,approval_reason text);
 CREATE TABLE crm_task_opportunities(task_id int,opportunity_id uuid);
 CREATE TABLE crm_proposal_workflows(proposal_id text,review_task_id int);
 CREATE TABLE web_user_access(email text,display_name text,phone text,enabled bool,managers jsonb);
 CREATE TABLE web_task_notes(task_id int,title text,description text,automatic bool,created_by text,created_name text);
 CREATE TABLE web_task_notifications(task_id int,task_version int,recipient text,kind text,assignment_reason text);
 INSERT INTO web_tasks(id,source_key,status,assigned_to) VALUES(96,'manual:crm-opportunity:${oid}','in_progress','seller');
 INSERT INTO crm_proposal_workflows VALUES('proposal',NULL);
 INSERT INTO web_user_access VALUES('seller','Vendedor','123',true,'["manager"]'),('actor','Administrador','123',true,'["wrong-manager"]'),('manager','Gestor','123',true,'[]');`);
 const proposal={id:'proposal',opportunity_id:oid};
 const task=await assignProposalTask(db as any,proposal,{},'reviewer','actor','Aguardando revisão','Revisar','Revisão solicitada');
 assert.equal(task.id,96);
 assert.equal((await db.query<any>('SELECT review_task_id FROM crm_proposal_workflows')).rows[0].review_task_id,96);
 const result=await createOpportunityLossTask(db,{id:oid,number:96,title:'Teste',customer_name:'Cliente',commercial:{sellerEmail:'seller'}},'actor',{reason:'Preço',actionPlan:'Reavaliar'});
 assert.equal(result.taskId,'96');assert.equal(result.manager,'manager');
 assert.equal((await db.query('SELECT * FROM web_tasks')).rows.length,1);
 const after=(await db.query<any>('SELECT * FROM web_tasks')).rows[0];
 assert.equal(after.status,'not_started');assert.equal(after.approval_state,'pending');assert.equal(after.assigned_to,'manager');
 assert.equal(after.source_key,`manual:crm-opportunity:${oid}`);
 }finally{await db.close()}
});
