import {test} from 'node:test';import assert from 'node:assert/strict';import {PGlite} from '@electric-sql/pglite';import {readFileSync} from 'node:fs';
import {manuallyCompletableTask} from '../lib/tasks/completion-policy';import {hydrateProcessDeadlines} from '../lib/tasks/process-deadlines';
test('closing requires processed OS and uses two business days; other report tasks remain independent',async()=>{
 const task:any={source_key:'manual:order-report-task:1',action_name:'Efetuar Fechamento',created_at:'2026-12-04T15:00:00Z'};
 assert.equal(manuallyCompletableTask(task),false);assert.equal(manuallyCompletableTask({...task,action_name:'Gerar Orçamento'}),true);
 await hydrateProcessDeadlines({},[task]);assert.equal(task.due_at,'2026-12-08T15:00:00.000Z');
 const db=new PGlite();try{
 await db.exec(`CREATE ROLE anon;CREATE ROLE authenticated;CREATE TABLE m8_ordens_servico(company_id int,id_m8 bigint,status text);CREATE TABLE web_tasks(id bigint,order_company int,order_id bigint,status text,kanban_column text,completed_at timestamptz,source_resolved bool,updated_at timestamptz,updated_by text,version int,source_key text,action_name text);CREATE TABLE web_task_notes(task_id bigint,title text,description text,automatic bool,created_by text,created_name text);INSERT INTO m8_ordens_servico VALUES(1,10,'Pendente'),(2,10,'Processado');INSERT INTO web_tasks(id,order_company,order_id,status,version,source_key,action_name) VALUES(1,1,10,'not_started',1,'manual:order-report-task:1','Efetuar Fechamento'),(2,1,10,'not_started',1,'manual:order-report-task:2','Gerar Orçamento');`);
 await db.exec(readFileSync('sql/152_order_closing_tasks.sql','utf8'));assert.equal((await db.query<any>('SELECT status FROM web_tasks WHERE id=1')).rows[0].status,'not_started');
 await db.exec("UPDATE m8_ordens_servico SET status='Processado' WHERE company_id=1");assert.equal((await db.query<any>('SELECT status FROM web_tasks WHERE id=1')).rows[0].status,'completed');assert.equal((await db.query<any>('SELECT status FROM web_tasks WHERE id=2')).rows[0].status,'not_started');
 await db.exec("UPDATE m8_ordens_servico SET status='Processado' WHERE company_id=1");assert.equal((await db.query('SELECT * FROM web_task_notes')).rows.length,1);
 }finally{await db.close();}
});
