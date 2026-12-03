import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {crmDirectory} from '../lib/crm/directory';
test('CRM lists all leads for active users independently of visits permissions',async()=>{
 const db=new PGlite(),g=globalThis as any,old=g.historyPool;g.historyPool={query:db.query.bind(db)};
 try{
 await db.exec(`CREATE TABLE web_user_access(email text,enabled boolean,role text,display_name text);INSERT INTO web_user_access VALUES('seller',true,'user','Vendedor'),('other',true,'user','Outro'),('manager',true,'manager','Gestor');
 CREATE TABLE m8_customer_directory(person_id bigint,name text,document text,payload jsonb,collected_at timestamptz DEFAULT now(),company_id int);INSERT INTO m8_customer_directory VALUES(1,'Cliente','123','{"municipioNome":"Lages","ufSigla":"SC"}',now(),1),(1,'Cliente','123','{}',now(),2);
 CREATE TABLE web_sales_leads(id uuid,name text,city text,uf text,address text,created_at timestamptz DEFAULT now(),owner text);INSERT INTO web_sales_leads(id,name,owner) VALUES('11111111-1111-4111-8111-111111111111','Meu lead','seller'),('22222222-2222-4222-8222-222222222222','Lead privado','other');
 CREATE TABLE web_contact_job_types(id bigint,name text,m8_id bigint);INSERT INTO web_contact_job_types VALUES(1,'Compras',8);
 CREATE TABLE web_customer_contacts(id uuid,customer_key text,m8_id bigint,job_version int,job_type_override_id bigint,job_title text,cargo_id bigint,field_overrides jsonb,name text,phone text,email text,additional_phone text,document text,notes text,integration_state text,sync_requested boolean DEFAULT false,sync_error text,deleted_at timestamptz);
 INSERT INTO web_customer_contacts(id,customer_key,job_version,job_type_override_id,field_overrides,name,phone,email,integration_state) VALUES('33333333-3333-4333-8333-333333333333','m8:1',2,1,'{"name":"Contato ajustado","email":"novo@example.com"}','Contato original','49999999999','antigo@example.com','synced'),('44444444-4444-4444-8444-444444444444','lead:22222222-2222-4222-8222-222222222222',1,NULL,'{}','Privado','','','local');`);
 assert.equal((await crmDirectory('customers','',1,'seller')).total,1);
 assert.equal((await crmDirectory('leads','',1,'seller')).total,2);
 assert.equal((await crmDirectory('leads','',1,'manager')).total,2);
 const contacts=await crmDirectory('contacts','novo@example.com',1,'seller');assert.equal(contacts.total,1);assert.equal(contacts.rows[0].name,'Contato ajustado');assert.equal(contacts.rows[0].job_title,'Compras');
 assert.equal((await crmDirectory('contacts','',1,'seller')).total,1);assert.equal((await crmDirectory('contacts','',1,'manager')).total,2);
 await assert.rejects(()=>crmDirectory('contacts','',1,'missing'));
 }finally{g.historyPool=old;await db.close()}
});

test('customer directory searches legal/trade names, M8 ID and formatted CNPJ before pagination',async()=>{
 const db=new PGlite();
 try{
 await db.exec(`CREATE TABLE web_user_access(email text,enabled boolean,role text);INSERT INTO web_user_access VALUES('seller',true,'user');
 CREATE TABLE m8_customer_directory(person_id bigint,name text,document text,payload jsonb,collected_at timestamptz,company_id int);
 INSERT INTO m8_customer_directory VALUES(27976,'RAZAO SOCIAL LTDA','12345678000190','{"nomeFantasia":"Loja Exemplo"}',now(),1),
 (27976,'Registro antigo','00000000000000','{}',now()-interval '1 day',2),
 (42,'Empresa Alternativa','98.765.432/0001-10','{"nomeFantasia":" ","fantasia":"Outra Marca"}',now(),1);
 INSERT INTO m8_customer_directory SELECT n,'Empresa '||n,'','{"apelido":"Marca comum"}',now(),1 FROM generate_series(100,134) n;`);
 for(const q of ['razao social','loja exemplo','27976','12345678000190','12.345.678/0001-90']){
  const found=await crmDirectory('customers',q,1,'seller',db);assert.equal(found.total,1,q);assert.equal(found.rows[0].id,'27976');assert.equal(found.rows[0].name,'RAZAO SOCIAL LTDA');assert.equal(found.rows[0].tradeName,'Loja Exemplo');
 }
 for(const q of ['Outra Marca','98765432000110','98.765.432/0001-10'])assert.equal((await crmDirectory('customers',q,1,'seller',db)).rows[0].id,'42');
 const second=await crmDirectory('customers','Marca comum',2,'seller',db);assert.equal(second.total,35);assert.equal(second.rows.length,5);
 assert.equal((await crmDirectory('customers','%',1,'seller',db)).total,0);
 }finally{await db.close();}
});
