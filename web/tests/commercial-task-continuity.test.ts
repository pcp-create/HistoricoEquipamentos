import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
test('commercial task follows proposal and order flow, preserves identity and records stage durations',async()=>{
 const db=new PGlite();const o='11111111-1111-4111-8111-111111111111',p='22222222-2222-4222-8222-222222222222';
 try{
 await db.exec(`CREATE ROLE anon;CREATE ROLE authenticated;
 CREATE TABLE web_tasks(id bigint PRIMARY KEY,source_key text,title text,origin text,source_status text,status text DEFAULT 'not_started',order_company int,order_id bigint,order_number text,assigned_to text,source_resolved boolean DEFAULT false,completed_at timestamptz,updated_at timestamptz,updated_by text,version int DEFAULT 1);
 CREATE TABLE web_task_notes(task_id bigint,title text,description text,automatic bool,created_by text,created_name text);
 CREATE TABLE crm_opportunities(id uuid PRIMARY KEY,number int,status text,commercial jsonb);
 CREATE TABLE crm_task_opportunities(task_id bigint,opportunity_id uuid);
 CREATE TABLE crm_proposals(id uuid PRIMARY KEY,opportunity_id uuid,status text,title text,proposal_code text,created_at timestamptz DEFAULT now());
 CREATE TABLE crm_proposal_workflows(proposal_id uuid,state text,customer_state text);
 CREATE TABLE crm_order_links(proposal_id uuid,company_id int,order_id bigint);
 CREATE TABLE m8_ordens_servico(company_id int,id_m8 bigint,numero_sequencia bigint,status text,status_lancamento_id bigint,status_lancamento_nome text);
 CREATE TABLE web_service_flow_owners(flow_status_id bigint,area text);
 CREATE TABLE web_service_flow_recipients(area text,recipient text);
 CREATE TABLE web_user_access(email text,enabled bool);
 CREATE TABLE web_service_schedules(id int,company_id int,order_id bigint);
 CREATE TABLE web_service_operations(id uuid,schedule_id int);
 CREATE TABLE web_sales_visits(id uuid,status text,purpose_id bigint);
 CREATE TABLE web_sales_visit_purposes(id bigint,name text);
 INSERT INTO web_user_access VALUES('buyer',true);
 INSERT INTO web_service_flow_owners VALUES(22,'Compras');
 INSERT INTO web_service_flow_recipients VALUES('Compras','buyer');
 `);
 await db.exec(readFileSync('sql/148_commercial_task_continuity.sql','utf8'));
 await db.exec(readFileSync('sql/150_planning_process_assignee.sql','utf8'));
 await db.exec(readFileSync('sql/156_cancelled_commercial_tasks.sql','utf8'));
 await db.exec(`INSERT INTO crm_opportunities VALUES('${o}',75,'open','{"stage":"prospecting"}');
 INSERT INTO web_tasks(id,source_key) VALUES(1,'manual:crm-opportunity:${o}');`);
 const task=async()=> (await db.query<any>('SELECT * FROM web_tasks WHERE id=1')).rows[0];
 assert.match((await task()).source_status,/Prospecção/);
 await db.exec(`INSERT INTO crm_proposals(id,opportunity_id,status,title,proposal_code) VALUES('${p}','${o}','pending','Proposta','MAN0039');
 INSERT INTO crm_proposal_workflows VALUES('${p}','sent','negotiation');`);
 assert.match((await task()).source_status,/Em negociação/);
 // Proposal cancellation alone must not end an open opportunity.
 await db.exec(`UPDATE crm_proposals SET status='cancelled' WHERE id='${p}'`);
 assert.notEqual((await task()).status,'completed');
 await db.exec(`UPDATE crm_opportunities SET status='cancelled' WHERE id='${o}'`);
 assert.equal((await task()).status,'completed');
 assert.equal((await task()).source_resolved,true);
 assert.ok((await task()).completed_at);
 const cancellationNotes=async()=> (await db.query("SELECT * FROM web_task_notes WHERE title='Tarefa encerrada por cancelamento do processo'")).rows.length;
 assert.equal(await cancellationNotes(),1);
 await db.query('SELECT refresh_commercial_task($1::uuid)',[o]);
 assert.equal(await cancellationNotes(),1);
 // A live proposal prevents closure even if the opportunity was cancelled.
 await db.exec(`UPDATE crm_proposals SET status='pending' WHERE id='${p}'`);
 assert.notEqual((await task()).status,'completed');
 await db.exec(`INSERT INTO crm_order_links VALUES('${p}',1,15683);`);
 assert.match((await task()).source_status,/Aguardando sincronização/);
 await db.exec("INSERT INTO m8_ordens_servico VALUES(1,15683,15683,'Pendente',22,'O.S. Faltando peças')");
 assert.equal((await task()).order_id,15683);assert.equal((await task()).assigned_to,'buyer');
 assert.match((await task()).source_status,/Faltando peças/);
 await db.exec(`UPDATE crm_proposals SET status='cancelled' WHERE id='${p}'`);
 assert.notEqual((await task()).status,'completed'); // Existing OS takes precedence.

 const count=async()=>Number((await db.query<any>('SELECT count(*) n FROM web_task_process_stages')).rows[0].n);
 const before=await count();await db.query('SELECT refresh_commercial_task($1::uuid)',[o]);assert.equal(await count(),before);
 await db.exec("UPDATE m8_ordens_servico SET status='Processado'");
 assert.equal((await task()).status,'completed');
 await db.exec("UPDATE m8_ordens_servico SET status='Pendente'");
 assert.notEqual((await task()).status,'completed');
 assert.ok((await db.query<any>('SELECT * FROM web_task_process_stages WHERE exited_at IS NOT NULL')).rows.every(x=>Number(x.duration_seconds)>=0));
 assert.equal((await db.query('SELECT * FROM web_tasks')).rows.length,1);
 await db.exec(`INSERT INTO web_service_schedules VALUES(1,1,15683);
 INSERT INTO web_service_operations VALUES('33333333-3333-4333-8333-333333333333',1);
 INSERT INTO web_tasks(id,source_key,status) VALUES(2,'manual:schedule-operation:33333333-3333-4333-8333-333333333333','in_progress');`);
 await db.query('SELECT reconcile_commercial_processes()');
 assert.equal((await db.query<any>('SELECT status FROM web_tasks WHERE id=2')).rows[0].status,'completed');
 assert.equal((await task()).id,1);
 const notes=Number((await db.query<any>('SELECT count(*) n FROM web_task_notes')).rows[0].n);
 await db.query('SELECT reconcile_commercial_processes()');
 assert.equal(Number((await db.query<any>('SELECT count(*) n FROM web_task_notes')).rows[0].n),notes);
 const visit='44444444-4444-4444-8444-444444444444',next='55555555-5555-4555-8555-555555555555';
 await db.exec(`INSERT INTO web_sales_visit_purposes VALUES(1,'Visita técnica');INSERT INTO web_sales_visits VALUES('${visit}','scheduled',1);
 INSERT INTO web_tasks(id,source_key) VALUES(3,'visit:${visit}');
 INSERT INTO crm_opportunities VALUES('${next}',76,'open','{"stage":"qualification"}');
 UPDATE web_tasks SET source_key='manual:crm-visit:${next}' WHERE id=3;`);
 const history=(await db.query<any>('SELECT label,exited_at FROM web_task_process_stages WHERE task_id=3 ORDER BY id')).rows;
 assert.equal(history[0].label,'Visita técnica');assert.ok(history[0].exited_at);
 assert.match(history[1].label,/Qualificação/);

 await db.exec(`INSERT INTO web_user_access VALUES('atendimento2@rjcompressores.com.br',true),('atendimento@rjcompressores.com.br',true);
 INSERT INTO web_service_flow_owners VALUES(8,'Planejamento');
 INSERT INTO web_tasks(id,source_key,assigned_to,order_company,order_id) VALUES
 (10,'manual:crm-review:${p}:revision','buyer',1,15683),
 (11,'manual:crm-review:${p}:ana','atendimento@rjcompressores.com.br',1,15683),
 (12,'manual:order-report-task:review','buyer',1,15683);
 UPDATE m8_ordens_servico SET status_lancamento_id=8,status_lancamento_nome='Serviço agendado';`);
 assert.equal((await task()).assigned_to,'atendimento2@rjcompressores.com.br');
 const assigned=async(id:number)=>(await db.query<any>('SELECT assigned_to FROM web_tasks WHERE id=$1',[id])).rows[0].assigned_to;
 assert.equal(await assigned(10),'atendimento2@rjcompressores.com.br');
 assert.equal(await assigned(11),'atendimento@rjcompressores.com.br');
 assert.equal(await assigned(12),'buyer');
 await db.exec("UPDATE web_tasks SET assigned_to='atendimento@rjcompressores.com.br' WHERE id=1");
 await db.query('SELECT refresh_commercial_task($1::uuid)',[o]);
 assert.equal((await task()).assigned_to,'atendimento@rjcompressores.com.br');
 const assignmentNotes=(await db.query("SELECT * FROM web_task_notes WHERE title='Responsável ajustado pelo fluxo da OS'")).rows.length;
 await db.query('SELECT refresh_commercial_task($1::uuid)',[o]);
 assert.equal((await db.query("SELECT * FROM web_task_notes WHERE title='Responsável ajustado pelo fluxo da OS'")).rows.length,assignmentNotes);
 }finally{await db.close()}
});
