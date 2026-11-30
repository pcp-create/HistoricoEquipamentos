import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {readFileSync} from 'node:fs';
test('codes backfill by opportunity type and allocate independently without reuse',async()=>{
 const db=new PGlite();
 try{
 await db.exec(`CREATE TABLE crm_opportunity_types(id bigint PRIMARY KEY,code text); INSERT INTO crm_opportunity_types VALUES(1,'MAN'),(2,'LOC');
 CREATE TABLE crm_opportunities(id int PRIMARY KEY,type_id bigint); INSERT INTO crm_opportunities VALUES(1,1),(2,2),(3,1);
 CREATE TABLE crm_proposals(id int PRIMARY KEY,number bigint GENERATED ALWAYS AS IDENTITY,opportunity_id int);
 INSERT INTO crm_proposals(id,opportunity_id) VALUES(1,1),(2,2),(3,3);`);
 const migration=readFileSync(new URL('../sql/136_crm_proposal_codes.sql',import.meta.url),'utf8');
 await db.exec(migration);
 assert.deepEqual((await db.query('SELECT proposal_code FROM crm_proposals ORDER BY number')).rows.map((r:any)=>r.proposal_code),['MAN0001','LOC0001','MAN0002']);
 await db.exec('INSERT INTO crm_proposals(id,opportunity_id) VALUES(4,2),(5,1)');
 assert.deepEqual((await db.query('SELECT proposal_code FROM crm_proposals WHERE id>3 ORDER BY number')).rows.map((r:any)=>r.proposal_code),['LOC0002','MAN0003']);
 await db.exec(migration);
 await db.exec('DELETE FROM crm_proposals WHERE id=5; INSERT INTO crm_proposals(id,opportunity_id) VALUES(6,1)');
 assert.equal((await db.query<any>('SELECT proposal_code FROM crm_proposals WHERE id=6')).rows[0].proposal_code,'MAN0004');
 }finally{await db.close()}
});
