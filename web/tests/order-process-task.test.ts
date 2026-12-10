import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {primaryOrderTask} from '../lib/crm/order-process-task';
test('closing chooses the principal commercial task, excludes review tasks and refuses ambiguity',async()=>{
 const db=new PGlite();try{
 await db.exec(`CREATE TABLE web_tasks(id bigint,source_key text,order_company int,order_id bigint);
 CREATE TABLE crm_order_links(proposal_id uuid,company_id int,order_id bigint);
 CREATE TABLE crm_proposals(id uuid,opportunity_id uuid);
 CREATE TABLE crm_task_opportunities(task_id bigint,opportunity_id uuid);
 CREATE TABLE crm_closings(task_id bigint);
 INSERT INTO web_tasks VALUES(1,'manual:schedule-operation:first',1,100),(2,'manual:order-report-task:review',1,100),(3,'manual:schedule-operation:other-company',2,100);`);
 assert.equal((await primaryOrderTask(db,1,'100')).id,1);
 await db.exec("INSERT INTO web_tasks VALUES(4,'manual:schedule-operation:second',1,100)");
 await assert.rejects(primaryOrderTask(db,1,'100'),/mais de uma/);
 const opportunity='11111111-1111-4111-8111-111111111111',proposal='22222222-2222-4222-8222-222222222222';
 await db.query('INSERT INTO crm_proposals VALUES($1,$2)',[proposal,opportunity]);await db.query('INSERT INTO crm_order_links VALUES($1,1,100)',[proposal]);
 await db.query("INSERT INTO web_tasks VALUES(5,'manual:crm-opportunity:'||$1::text,1,100)",[opportunity]);
 assert.equal((await primaryOrderTask(db,1,'100')).id,5);
 await db.exec('INSERT INTO crm_closings VALUES(5)');
 await assert.rejects(primaryOrderTask(db,1,'100'),/outro fechamento/);
 }finally{await db.close()}
});
