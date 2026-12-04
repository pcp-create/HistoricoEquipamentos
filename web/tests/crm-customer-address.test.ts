import test from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {crmDirectory} from '../lib/crm/directory';
test('CRM customer address uses active default locality without duplicating customers',async()=>{
 const db=new PGlite();try{
 await db.exec(`CREATE TABLE web_user_access(email text,enabled boolean,role text); INSERT INTO web_user_access VALUES('user@test.com',true,'admin'); CREATE TABLE m8_customer_directory(person_id bigint,company_id integer,name text,document text,payload jsonb,collected_at timestamptz); INSERT INTO m8_customer_directory VALUES(10,1,'Cliente','123','{"municipioNome":"Chapecó","ufSigla":"SC"}',now()),(11,1,'Sem endereço','456','{}',now()); CREATE TABLE m8_customer_localities(person_id bigint,company_id integer,address_id bigint,address_type text,street text,number text,letter text,complement text,district text,postal_code text,present boolean,collected_at timestamptz); INSERT INTO m8_customer_localities VALUES(10,1,1,'Padrao','Rua Bolívia','195','D','','Líder','89805-300',true,now()),(10,1,2,'Entrega','Outro endereço','1','','','','',true,now()),(10,1,3,'Padrao','Endereço antigo','2','','','','',false,now());`);
 const result=await crmDirectory('customers','',1,'user@test.com',db);
 assert.equal(result.total,2);assert.equal(result.rows[0].address,'Rua Bolívia, 195 D, Líder, 89805-300');assert.equal(result.rows[1].address,'');
 }finally{await db.close()}
});
