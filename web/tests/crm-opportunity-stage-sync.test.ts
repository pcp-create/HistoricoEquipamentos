import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {readFileSync} from 'node:fs';
test('opportunity follows the most advanced active proposal and repairs existing prospecting phases',async()=>{
 const db=new PGlite();try{
 await db.exec(`CREATE TABLE crm_opportunities(id uuid PRIMARY KEY,status text,commercial jsonb,version int DEFAULT 1,updated_at timestamptz,updated_by text);
 CREATE TABLE crm_events(actor text,action text,opportunity_id uuid,details jsonb);
 CREATE TABLE crm_proposals(id uuid PRIMARY KEY,opportunity_id uuid,status text);
 CREATE TABLE crm_proposal_workflows(proposal_id uuid,state text,customer_state text);
 INSERT INTO crm_opportunities(id,status,commercial,version,updated_at) VALUES('00000000-0000-4000-8000-000000000001','open','{"stage":"prospecting"}',1,now());
 INSERT INTO crm_proposals VALUES('00000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000001','pending');`);
 await db.exec(readFileSync(new URL('../sql/145_crm_opportunity_proposal_stage.sql',import.meta.url),'utf8'));
 const phase=async()=> (await db.query<any>('SELECT commercial->>\'stage\' stage FROM crm_opportunities')).rows[0].stage;
 assert.equal(await phase(),'proposal');
 await db.exec(`INSERT INTO crm_proposal_workflows VALUES('00000000-0000-4000-8000-000000000002','reviewed','waiting');`);
 assert.equal(await phase(),'proposal');
 const migration=readFileSync(new URL('../sql/146_crm_negotiation_stage.sql',import.meta.url),'utf8');
 await db.exec(migration);assert.equal(await phase(),'negotiation');
 assert.equal((await db.query<any>('SELECT count(*)::int n FROM crm_events')).rows[0].n,1);
 await db.exec(migration);assert.equal((await db.query<any>('SELECT count(*)::int n FROM crm_events')).rows[0].n,1);
 await db.exec("UPDATE crm_proposal_workflows SET state='sent'");assert.equal(await phase(),'negotiation');
 await db.exec("UPDATE crm_proposal_workflows SET state='in_review'");assert.equal(await phase(),'proposal');

 await db.exec(`UPDATE crm_opportunities SET commercial='{"stage":"prospecting"}';`);assert.equal(await phase(),'proposal');
 await db.exec(`UPDATE crm_proposal_workflows SET state='sent',customer_state='negotiation';`);assert.equal(await phase(),'negotiation');
 await db.exec(`INSERT INTO crm_proposals VALUES('00000000-0000-4000-8000-000000000003','00000000-0000-4000-8000-000000000001','pending');`);assert.equal(await phase(),'negotiation');
 await db.exec(`UPDATE crm_proposal_workflows SET customer_state='accepted';`);assert.equal(await phase(),'financial');
 await db.exec(`UPDATE crm_proposals SET status='won' WHERE id='00000000-0000-4000-8000-000000000002';`);assert.equal(await phase(),'closed');
 await db.exec(`UPDATE crm_proposals SET status='lost';UPDATE crm_opportunities SET status='lost';`);assert.equal(await phase(),'closed');
 }finally{await db.close()}
});
