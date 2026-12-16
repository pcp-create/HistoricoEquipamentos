import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';

test('OS flow routes only its ordinary parent task and repairs existing assignments',async()=>{
 const db=new PGlite();
 try{
  await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated;
   CREATE TABLE web_user_access(email text PRIMARY KEY,display_name text,enabled boolean);
   CREATE TABLE web_service_flow_owners(flow_status_id bigint PRIMARY KEY,area text);
   CREATE TABLE web_service_flow_recipients(area text PRIMARY KEY,recipient text);
   CREATE TABLE m8_ordens_servico(company_id integer,id_m8 bigint,status text,status_lancamento_id bigint,status_lancamento_nome text,PRIMARY KEY(company_id,id_m8));
   CREATE TABLE web_tasks(id bigint PRIMARY KEY,source_key text,assigned_to text,status text,source_status text,source_resolved boolean,first_assigned_at timestamptz,completed_at timestamptz,updated_at timestamptz,updated_by text,version integer DEFAULT 0,order_company integer,order_id bigint);
   CREATE TABLE web_order_process_tasks(company_id integer,order_id bigint,task_id bigint);
   CREATE TABLE web_service_flow_periods(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,company_id integer,order_id bigint,flow_status_id bigint,entered_at timestamptz,exited_at timestamptz,historical_start_unknown boolean);
   CREATE TABLE crm_closings(task_id bigint);
   CREATE TABLE web_task_notes(task_id bigint,title text,description text,automatic boolean,created_by text,created_name text);
   CREATE TABLE web_task_notifications(task_id bigint,task_version integer,recipient text,kind text,assignment_reason text);
   INSERT INTO web_user_access VALUES('planner','Planejamento',true),('billing','Narriman',true);
   INSERT INTO web_service_flow_owners VALUES(18,'Faturamento'),(25,'Planejamento'),(26,'Planejamento');
   INSERT INTO web_service_flow_recipients VALUES('Faturamento','billing'),('Planejamento','planner');
   INSERT INTO m8_ordens_servico VALUES(1,15651,'Pendente',18,'18 - LIBERADO PARA FATURAMENTO'),(1,15439,'Pendente',18,'18 - LIBERADO PARA FATURAMENTO'),(1,16000,'Pendente',25,'25 - PLANEJAMENTO');
   INSERT INTO web_tasks(id,source_key,assigned_to,status,source_status,source_resolved) VALUES
    (5228,'manual:order-process:1:15651','planner','in_progress','18 - LIBERADO PARA FATURAMENTO',false),
    (5229,'manual:schedule-operation:one','planner','completed','reviewed',true),
    (2376,'manual:order-report-task:closing','planner','in_progress','18 - LIBERADO PARA FATURAMENTO',false),
    (6000,'manual:order-process:1:16000','planner','in_progress','25 - PLANEJAMENTO',false);
   INSERT INTO web_order_process_tasks VALUES(1,15651,5228),(1,15439,2376),(1,16000,6000);
   INSERT INTO crm_closings VALUES(2376);`);
  await db.exec(readFileSync('sql/163_order_process_flow_assignee.sql','utf8'));
  await db.exec(readFileSync('sql/164_order_process_flow_notes.sql','utf8'));
  await db.exec(`CREATE TRIGGER order_process_parent_sync AFTER UPDATE ON m8_ordens_servico FOR EACH ROW EXECUTE FUNCTION sync_order_process_parent()`);
  const task=async(id:number)=>(await db.query<{assigned_to:string;version:number}>('SELECT assigned_to,version FROM web_tasks WHERE id=$1',[id])).rows[0];
  assert.equal((await task(5228)).assigned_to,'billing');
  assert.equal((await task(2376)).assigned_to,'planner');
  assert.equal((await task(5229)).assigned_to,'planner');
  assert.equal((await db.query('SELECT * FROM web_task_notes WHERE task_id=5228')).rows.length,1);
  await db.exec("INSERT INTO web_service_flow_periods(company_id,order_id,flow_status_id,entered_at,historical_start_unknown) VALUES(1,16000,25,now()-interval '2 days',false)");
  await db.exec("UPDATE m8_ordens_servico SET status_lancamento_id=18,status_lancamento_nome='18 - LIBERADO PARA FATURAMENTO' WHERE id_m8=16000");
  assert.equal((await task(6000)).assigned_to,'billing');
  const flowNotes=await db.query<{description:string}>("SELECT description FROM web_task_notes WHERE task_id=6000 AND title='Situação do processo alterada'");
  assert.equal(flowNotes.rows.length,1);
  assert.match(flowNotes.rows[0].description,/25 - PLANEJAMENTO → 18 - LIBERADO PARA FATURAMENTO/);
  assert.match(flowNotes.rows[0].description,/Tempo na etapa anterior: 2 dia\(s\) 00:00:00/);
  const version=(await task(6000)).version;
  await db.exec("UPDATE m8_ordens_servico SET status_lancamento_nome='18 - LIBERADO PARA FATURAMENTO' WHERE id_m8=16000");
  assert.equal((await task(6000)).version,version);
  assert.equal((await db.query("SELECT * FROM web_task_notes WHERE task_id=6000 AND title='Situação do processo alterada'")).rows.length,1);
  await db.exec("INSERT INTO web_service_flow_periods(company_id,order_id,flow_status_id,entered_at,historical_start_unknown) VALUES(1,16000,18,now()-interval '3 hours',true)");
  await db.exec("UPDATE m8_ordens_servico SET status_lancamento_id=25,status_lancamento_nome='25 - PLANEJAMENTO' WHERE id_m8=16000");
  const uncertainNote=await db.query<{description:string}>("SELECT description FROM web_task_notes WHERE task_id=6000 AND title='Situação do processo alterada' AND description LIKE 'Status Fluxo: 18%'");
  assert.match(uncertainNote.rows[0].description,/Tempo acompanhado na etapa anterior: 0 dia\(s\) 03:00:00. Início histórico desconhecido/);
  await db.exec("UPDATE m8_ordens_servico SET status_lancamento_id=25,status_lancamento_nome='25 - PLANEJAMENTO' WHERE id_m8=16000");
  assert.equal((await db.query("SELECT * FROM web_task_notes WHERE task_id=6000 AND title='Situação do processo alterada'")).rows.length,2);
  assert.equal((await db.query('SELECT * FROM web_task_notifications WHERE task_id=6000')).rows.length,2);
  await db.exec("INSERT INTO m8_ordens_servico VALUES(1,17000,'Pendente',18,'18 - LIBERADO PARA FATURAMENTO')");
  await db.exec("INSERT INTO web_tasks(id,source_key,assigned_to,status,source_status,source_resolved,order_company,order_id) VALUES(7000,'manual:order-process:1:17000','planner','not_started','18 - LIBERADO PARA FATURAMENTO',false,1,17000)");
  await db.exec('INSERT INTO web_order_process_tasks VALUES(1,17000,7000)');
  assert.equal((await task(7000)).assigned_to,'billing');
  await db.exec("INSERT INTO m8_ordens_servico VALUES(1,17001,'Pendente',18,'18 - LIBERADO PARA FATURAMENTO')");
  await db.exec("INSERT INTO web_tasks(id,source_key,assigned_to,status,source_status,source_resolved,order_company,order_id) VALUES(7001,'manual:schedule-operation:legacy','planner','not_started','18 - LIBERADO PARA FATURAMENTO',false,1,17001)");
  await db.exec('INSERT INTO web_order_process_tasks VALUES(1,17001,7001)');
  assert.equal((await task(7001)).assigned_to,'planner');
  await db.exec("UPDATE web_tasks SET source_key='manual:order-process:1:17001' WHERE id=7001");
  assert.equal((await task(7001)).assigned_to,'billing');
  await db.exec("INSERT INTO m8_ordens_servico VALUES(1,18000,'Pendente',25,'25 - PLANEJAMENTO')");
  await db.exec("INSERT INTO web_tasks(id,source_key,assigned_to,status,source_status,source_resolved,order_company,order_id) VALUES(8000,'manual:order-process:1:18000','planner','completed','25 - PLANEJAMENTO',false,1,18000)");
  await db.exec('INSERT INTO web_order_process_tasks VALUES(1,18000,8000)');
  assert.equal((await db.query<{status:string}>('SELECT status FROM web_tasks WHERE id=8000')).rows[0].status,'completed');
  await db.exec("UPDATE m8_ordens_servico SET status_lancamento_id=18,status_lancamento_nome='18 - LIBERADO PARA FATURAMENTO' WHERE id_m8=18000");
  assert.equal((await task(8000)).assigned_to,'billing');
  assert.equal((await db.query<{status:string}>('SELECT status FROM web_tasks WHERE id=8000')).rows[0].status,'not_started');
  await db.exec("INSERT INTO web_service_flow_periods(company_id,order_id,flow_status_id,entered_at,historical_start_unknown) VALUES(1,18000,18,now()-interval '1 hour',false)");
  await db.exec("UPDATE m8_ordens_servico SET status_lancamento_id=26,status_lancamento_nome='26 - REVISÃO' WHERE id_m8=18000");
  assert.equal((await task(8000)).assigned_to,'planner');
  assert.equal((await db.query("SELECT * FROM web_task_notes WHERE task_id=8000 AND title='Situação do processo alterada'")).rows.length,2);
  await db.exec("INSERT INTO web_service_flow_periods(company_id,order_id,flow_status_id,entered_at,historical_start_unknown) VALUES(1,18000,26,now()-interval '30 minutes',false)");
  await db.exec("UPDATE m8_ordens_servico SET status_lancamento_id=25,status_lancamento_nome='25 - PLANEJAMENTO' WHERE id_m8=18000");
  assert.equal((await task(8000)).assigned_to,'planner');
  assert.equal((await db.query("SELECT * FROM web_task_notes WHERE task_id=8000 AND title='Situação do processo alterada'")).rows.length,3);
 }finally{await db.close();}
});
