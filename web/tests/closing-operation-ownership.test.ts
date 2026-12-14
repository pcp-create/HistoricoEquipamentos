import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
test('a transferred task reopens for closing and later operation sync cannot close it',async()=>{
 const db=new PGlite();try{
 await db.exec(`CREATE TABLE web_service_operations(id uuid,status text);
 CREATE TABLE web_service_operation_workflows(operation_id uuid,task_id bigint);
 CREATE TABLE web_tasks(id bigint,source_key text,status text,source_resolved boolean,completed_at timestamptz,kanban_column text,updated_at timestamptz,updated_by text,version int DEFAULT 1);
 CREATE TABLE crm_closings(task_id bigint);
 CREATE TABLE web_task_notes(task_id bigint,title text,description text,automatic boolean,created_by text,created_name text);
 CREATE TABLE web_access_events(event text,email text,actor text,details jsonb);
 CREATE TABLE web_user_access(email text,display_name text);`);
 const original=readFileSync('sql/106_operation_task_completion.sql','utf8');
 for(const name of ['complete_reviewed_operation_tasks','protect_operation_task_completion']){
  const start=original.indexOf('CREATE OR REPLACE FUNCTION '+name);
  await db.exec(original.slice(start,original.indexOf('END $$;',start)+7));
 }
 await db.exec(`CREATE TRIGGER protect BEFORE INSERT OR UPDATE ON web_tasks FOR EACH ROW EXECUTE FUNCTION protect_operation_task_completion();
 INSERT INTO web_service_operations VALUES('11111111-1111-4111-8111-111111111111','reviewed');
 INSERT INTO web_tasks(id,source_key,status) VALUES(1,'manual:schedule-operation:11111111-1111-4111-8111-111111111111','not_started'),(2,'manual:schedule-operation:11111111-1111-4111-8111-111111111111','not_started');
 INSERT INTO crm_closings VALUES(1);`);
 await db.exec(readFileSync('sql/159_closing_operation_task_ownership.sql','utf8'));
 await db.exec("UPDATE web_tasks SET status='not_started',source_resolved=false,completed_at=NULL WHERE id=1");
 await db.query('SELECT complete_reviewed_operation_tasks()');
 assert.deepEqual((await db.query<any>('SELECT status FROM web_tasks ORDER BY id')).rows.map(r=>r.status),['not_started','completed']);
 // Reapplying is safe; linked task remains governed by its closing.
 await db.exec(readFileSync('sql/159_closing_operation_task_ownership.sql','utf8'));
 }finally{await db.close();}
});
