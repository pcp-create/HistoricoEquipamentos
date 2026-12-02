import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {opportunitySellerNameSql,proposalSellerNameSql} from '../lib/crm/seller-sql';

test('commercial sellers resolve separately from creators and proposal overrides without duplicating records',async()=>{
 const db=new PGlite();
 try{
  await db.exec(`CREATE TABLE web_user_access(email text,display_name text,m8_employee_id int);
   INSERT INTO web_user_access VALUES ('creator@test','Criador',1),('seller@test','Vendedora',2),('other@test','Outro vendedor',3),('duplicate@test','Outro vendedor',3);
   CREATE TABLE crm_opportunities(id int,commercial jsonb,created_by text);
   INSERT INTO crm_opportunities VALUES(1,'{"sellerEmail":"SELLER@test"}','creator@test');
   CREATE TABLE crm_proposals(id int,document jsonb);
   INSERT INTO crm_proposals VALUES(1,'{"commercial":{"sellerName":"Vendedor M8"},"seller":"3"}'),(2,'{"seller":"3"}'),(3,'{"commercial":{"sellerEmail":"seller@test"}}'),(4,'{}');`);
  const result=await db.query(`SELECT p.id,${opportunitySellerNameSql} opportunity_seller,${proposalSellerNameSql} proposal_seller FROM crm_opportunities o CROSS JOIN crm_proposals p ORDER BY p.id`);
  assert.deepEqual(result.rows.map((r:any)=>[r.opportunity_seller,r.proposal_seller]),[['Vendedora','Vendedor M8'],['Vendedora','Outro vendedor'],['Vendedora','Vendedora'],['Vendedora','Vendedora']]);
  await db.exec(`UPDATE crm_opportunities SET commercial='{}'`);
  assert.equal((await db.query<{name:string}>(`SELECT ${opportunitySellerNameSql} name FROM crm_opportunities o`)).rows[0].name,'Não informado');
  await db.exec(`UPDATE crm_opportunities SET commercial='{"sellerEmail":"missing@test"}'`);
  assert.equal((await db.query<{name:string}>(`SELECT ${opportunitySellerNameSql} name FROM crm_opportunities o`)).rows[0].name,'missing@test');
 }finally{await db.close();}
});
