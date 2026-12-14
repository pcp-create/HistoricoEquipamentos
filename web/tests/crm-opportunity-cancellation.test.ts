import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {cancelOpportunityProposals} from '../lib/crm/opportunity-proposals';
test('cancelling closes pending proposals and review tasks atomically with audit and rollback',async()=>{
 const db=new PGlite();try{
 await db.exec(`CREATE TABLE crm_proposals(id text,opportunity_id text,status text,version int DEFAULT 1,updated_at timestamptz,updated_by text);
 CREATE TABLE crm_events(actor text,action text,opportunity_id text,proposal_id text,details jsonb);
 CREATE TABLE crm_proposal_workflows(proposal_id text,review_task_id int);
 CREATE TABLE web_tasks(id int,status text,source_resolved boolean,source_status text,completed_at timestamptz,updated_at timestamptz,updated_by text,version int DEFAULT 1);
 CREATE TABLE web_task_notes(task_id int,title text,description text,automatic boolean,created_by text,created_name text);
 INSERT INTO crm_proposals(id,opportunity_id,status) VALUES('a','op','pending'),('b','op','cancelled'),('c','other','pending');
 INSERT INTO crm_proposal_workflows VALUES('a',1);INSERT INTO web_tasks(id,status) VALUES(1,'in_progress');`);
 await db.exec('BEGIN');
 assert.equal(await cancelOpportunityProposals(db,'op','actor','Preço'),1);
 assert.deepEqual((await db.query<any>('SELECT status FROM crm_proposals ORDER BY id')).rows.map(r=>r.status),['cancelled','cancelled','pending']);
 assert.equal((await db.query<any>('SELECT status FROM web_tasks')).rows[0].status,'completed');
 assert.equal((await db.query<any>('SELECT details FROM crm_events')).rows[0].details.reason,'Preço');
 assert.equal(await cancelOpportunityProposals(db,'op','actor','Preço'),0);
 assert.equal((await db.query<any>('SELECT * FROM web_task_notes')).rows.length,1);
 await db.exec('ROLLBACK');assert.equal((await db.query<any>("SELECT status FROM crm_proposals WHERE id='a'")).rows[0].status,'pending');
 }finally{await db.close()}
});
