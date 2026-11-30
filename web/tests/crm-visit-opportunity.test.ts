import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';
import {readFileSync} from 'node:fs';
import {visitOpportunityContext,transferVisitOpportunity} from '../lib/crm/visit-opportunity';

test('visit handoff prefills CRM and reuses the task with customer, territory and Danieli priority',async()=>{
 const db=new PGlite();const c={query:db.query.bind(db)};
 try{
 await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE TABLE web_user_access(email text PRIMARY KEY,display_name text,enabled boolean,role text,job_title text,modules jsonb);
 INSERT INTO web_user_access VALUES('seller','Vendedor',true,'user','',null),('direct','Direto',true,'user','',null),('territory','Regional',true,'user','',null),('danieli','Danieli Oliveira',true,'user','',null);
 CREATE TABLE web_sales_visits(id uuid PRIMARY KEY,seller text,status text,customer_key text,description text,outcome text,contact text,phone text);
 CREATE TABLE crm_opportunities(id uuid PRIMARY KEY);
 CREATE TABLE m8_customer_directory(person_id bigint,name text,company_id int,payload jsonb);
 INSERT INTO m8_customer_directory VALUES(10,'Cliente',1,'{"municipioNome":"Cidade","ufSigla":"SC"}');
 CREATE TABLE web_customer_registry(company_id int,person_id bigint,assignee text); INSERT INTO web_customer_registry VALUES(1,10,'direct');
 CREATE TABLE web_task_territories(id int,city_key text,uf text,assignee text); INSERT INTO web_task_territories VALUES(1,'CIDADE','SC','territory');
 CREATE TABLE web_tasks(id bigint PRIMARY KEY,source_key text,cycle text,origin text,source_status text,source_resolved boolean,status text,completed_at timestamptz,kanban_column text,assigned_to text,title text,version int DEFAULT 1,updated_at timestamptz,updated_by text,first_assigned_at timestamptz);
 CREATE TABLE web_task_notes(task_id bigint,title text,description text,automatic boolean,created_by text,created_name text);
 CREATE TABLE web_task_notifications(task_id bigint,task_version int,recipient text,assignment_reason text);
 CREATE TABLE web_task_reminder_series(task_id bigint,active boolean);
 CREATE TABLE web_task_reminders(task_id bigint,state text);`);
 await db.exec(readFileSync(new URL('../sql/137_crm_visit_opportunities.sql',import.meta.url),'utf8'));
 for(const [index,expected] of ['direct','territory','danieli'].entries()){
  const visitId=randomUUID(),opportunityId=randomUUID();
  await db.query("INSERT INTO web_sales_visits VALUES($1,'seller','completed','m8:10','Descrição','Resultado','Contato','123')",[visitId]);
  await db.query('INSERT INTO crm_opportunities VALUES($1)',[opportunityId]);
  await db.query("INSERT INTO web_tasks(id,source_key,status,assigned_to) VALUES($1,$2,'completed','seller')",[index+1,`manual:visit:${visitId}`]);
  const context=await visitOpportunityContext(visitId,'seller',c);
  assert.ok(context.initial);
  assert.equal(context.initial.commercial.stage,'proposal');assert.equal(context.initial.commercial.origin,'visit');assert.equal(context.initial.customer_id,'10');
  await assert.rejects(visitOpportunityContext(visitId,'direct',c));
  await transferVisitOpportunity(c,context.visit,{id:opportunityId,number:20,customer_name:'Cliente',notes:'Notas'},'seller',context.customer);
  const task=(await db.query<any>('SELECT * FROM web_tasks WHERE id=$1',[index+1])).rows[0];
  assert.equal(task.assigned_to,expected);assert.equal(task.status,'not_started');assert.equal(task.source_key,`manual:crm-visit:${opportunityId}`);
  assert.equal((await visitOpportunityContext(visitId,'seller',c)).opportunity_id,opportunityId);
  if(index===0)await db.exec('UPDATE web_customer_registry SET assignee=NULL');
  if(index===1)await db.exec('UPDATE web_task_territories SET assignee=NULL');
 }
 assert.equal((await db.query<any>('SELECT count(*)::int count FROM web_tasks')).rows[0].count,3);
 }finally{await db.close()}
});
