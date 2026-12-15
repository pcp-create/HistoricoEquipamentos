import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
test('cancelled and deleted OS close process tasks, retain proposal generation and resist subsequent refresh',async()=>{
 const db=new PGlite();try{
 await db.exec(`CREATE ROLE anon;CREATE ROLE authenticated;
 CREATE TABLE m8_ordens_servico(company_id int,id_m8 bigint,status text);
 CREATE TABLE web_tasks(id bigint PRIMARY KEY,parent_task_id bigint,order_company int,order_id bigint,action_name text,status text,source_resolved boolean,completed_at timestamptz,kanban_column text,updated_at timestamptz,updated_by text,version int DEFAULT 1);
 CREATE TABLE web_order_process_tasks(company_id int,order_id bigint,task_id bigint);
 CREATE TABLE web_task_notes(task_id bigint,title text,description text,automatic boolean,created_by text,created_name text);
 CREATE TABLE web_task_process_stages(task_id bigint,entered_at timestamptz,exited_at timestamptz);
 CREATE FUNCTION protect_operation_task_completion() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RETURN NEW; END $$;
 INSERT INTO m8_ordens_servico VALUES(1,15639,'Cancelado'),(1,100,'Pendente');
 INSERT INTO web_tasks(id,order_company,order_id,action_name,status) VALUES(1,1,15639,NULL,'not_started'),(2,1,15639,'Gerar Proposta','in_progress'),(3,1,15639,'Gerar Oportunidade','not_started'),(4,1,15639,'Gerar Orçamento','not_started'),(5,1,100,NULL,'not_started');
 INSERT INTO web_order_process_tasks VALUES(1,15639,1);
 INSERT INTO web_tasks(id,parent_task_id,status) VALUES(6,1,'in_progress');
 INSERT INTO web_task_process_stages VALUES(1,now(),NULL);`);
 const sql=readFileSync(new URL('../sql/162_cancelled_order_tasks.sql',import.meta.url),'utf8');await db.exec(sql);
 const statuses=async()=> (await db.query<any>('SELECT id,status FROM web_tasks ORDER BY id')).rows.map(r=>r.status);
 assert.deepEqual(await statuses(),['completed','in_progress','not_started','not_started','not_started','completed']);
 await db.exec("UPDATE m8_ordens_servico SET status='Excluída' WHERE id_m8=100");assert.equal((await statuses())[4],'completed');
 await db.exec("UPDATE web_tasks SET status='not_started',completed_at=NULL,source_resolved=false WHERE id=1");assert.equal((await statuses())[0],'completed');
 assert.equal((await db.query<any>('SELECT count(*)::int n FROM web_task_notes')).rows[0].n,3);
 assert.ok((await db.query<any>('SELECT exited_at FROM web_task_process_stages')).rows[0].exited_at);
 await db.exec(sql);assert.equal((await db.query<any>('SELECT count(*)::int n FROM web_task_notes')).rows[0].n,3);
 }finally{await db.close()}
});
