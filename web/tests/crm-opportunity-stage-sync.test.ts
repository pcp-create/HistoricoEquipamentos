import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {readFileSync} from 'node:fs';
test('opportunity follows the most advanced active proposal and repairs existing prospecting phases',async()=>{
 const db=new PGlite();try{
 await db.exec(`CREATE TABLE crm_opportunities(id uuid PRIMARY KEY,status text,commercial jsonb,version int DEFAULT 1,updated_at timestamptz);
 CREATE TABLE crm_proposals(id uuid PRIMARY KEY,opportunity_id uuid,status text);
 CREATE TABLE crm_proposal_workflows(proposal_id uuid,state text,customer_state text);
 INSERT INTO crm_opportunities VALUES('00000000-0000-4000-8000-000000000001','open','{"stage":"prospecting"}',1,now());
 INSERT INTO crm_proposals VALUES('00000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000001','pending');`);
 await db.exec(readFileSync(new URL('../sql/145_crm_opportunity_proposal_stage.sql',import.meta.url),'utf8'));
 const phase=async()=> (await db.query<any>('SELECT commercial->>\'stage\' stage FROM crm_opportunities')).rows[0].stage;
 assert.equal(await phase(),'proposal');
 await db.exec(`UPDATE crm_opportunities SET commercial='{"stage":"prospecting"}';`);assert.equal(await phase(),'proposal');
 await db.exec(`INSERT INTO crm_proposal_workflows VALUES('00000000-0000-4000-8000-000000000002','sent','negotiation');`);assert.equal(await phase(),'negotiation');
 await db.exec(`INSERT INTO crm_proposals VALUES('00000000-0000-4000-8000-000000000003','00000000-0000-4000-8000-000000000001','pending');`);assert.equal(await phase(),'negotiation');
 await db.exec(`UPDATE crm_proposal_workflows SET customer_state='accepted';`);assert.equal(await phase(),'financial');
 await db.exec(`UPDATE crm_proposals SET status='won' WHERE id='00000000-0000-4000-8000-000000000002';`);assert.equal(await phase(),'closed');
 await db.exec(`UPDATE crm_proposals SET status='lost';UPDATE crm_opportunities SET status='lost';`);assert.equal(await phase(),'closed');
 }finally{await db.close()}
});
