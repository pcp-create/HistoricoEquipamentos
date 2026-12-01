import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {proposalSeller} from '../lib/crm/process-task';

test('proposal seller resolves one active M8 match, preserves manual choice and rejects ambiguity',async()=>{
 const db=new PGlite();
 try{
  await db.exec(`CREATE TABLE web_user_access(email text,phone text,enabled boolean,m8_employee_id bigint);
   INSERT INTO web_user_access VALUES('seller@example.com','47999999999',true,42),('inactive@example.com','47999999999',false,42),('manual@example.com','47999999999',true,43);`);
  const c={query:db.query.bind(db)} as any;
  assert.equal(await proposalSeller(c,{seller:'42'}),'seller@example.com');
  assert.equal(await proposalSeller(c,{seller:'42',commercial:{sellerEmail:'manual@example.com'}}),'manual@example.com');
  await assert.rejects(proposalSeller(c,{seller:'99'}),/vendedor responsável/);
  await assert.rejects(proposalSeller(c,{seller:'42',commercial:{sellerEmail:'inactive@example.com'}}),/vendedor responsável/);
  await db.exec("INSERT INTO web_user_access VALUES('duplicate@example.com','47999999999',true,42)");
  await assert.rejects(proposalSeller(c,{seller:'42'}),/Mais de um usuário/);
  await db.exec("UPDATE web_user_access SET phone='' WHERE email='manual@example.com'");
  await assert.rejects(proposalSeller(c,{seller:'43'}),/WhatsApp/);
 }finally{await db.close()}
});
