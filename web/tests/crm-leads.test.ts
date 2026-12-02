import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';
import {createLead} from '../lib/crm/leads';

test('standalone lead saves contact and location without a visit; retries and ownership are protected',async()=>{
 const db=new PGlite();const pool={connect:async()=>({query:db.query.bind(db),release(){}})};
 try{
 await db.exec(`CREATE TABLE web_user_access(email text PRIMARY KEY,enabled boolean,role text,modules jsonb);
 INSERT INTO web_user_access VALUES('seller',true,'user','["crm"]'),('manager',true,'manager','["crm","gestao-visitas"]'),('other',true,'user','["crm"]'),('disabled',false,'user','["crm"]');
 CREATE TABLE web_sales_leads(id uuid PRIMARY KEY,owner text,name text,city text,uf text,address text);
 CREATE TABLE web_sales_customer_locations(customer_key text PRIMARY KEY,latitude numeric,longitude numeric,updated_by text);
 CREATE TABLE web_customer_contacts(id uuid PRIMARY KEY,customer_key text,name text,phone text,created_by text,m8_id bigint);
 CREATE UNIQUE INDEX contacts_unique ON web_customer_contacts(customer_key,name,phone) WHERE m8_id IS NULL;`);
 const input={id:randomUUID(),name:'Novo Lead',city:'Chapecó',uf:'SC',address:'Rua A',contact:'Maria',phone:'(49) 99999-1234',location:{latitude:-27,longitude:-52}};
 const lead=await createLead(input,'seller',pool);assert.equal(lead.name,'Novo Lead');assert.equal(lead.owner,'seller');
 await createLead(input,'seller',pool);
 assert.equal((await db.query<any>('SELECT count(*)::int n FROM web_sales_leads')).rows[0].n,1);
 assert.equal((await db.query<any>('SELECT count(*)::int n FROM web_customer_contacts')).rows[0].n,1);
 assert.equal((await db.query<any>('SELECT customer_key FROM web_sales_customer_locations')).rows[0].customer_key,'lead:'+input.id);
 await assert.rejects(createLead({...input,id:randomUUID(),owner:'other'},'seller',pool));
 await assert.rejects(createLead(input,'other',pool));
 await assert.rejects(createLead({...input,id:randomUUID()},'disabled',pool));
 await assert.rejects(createLead({...input,id:randomUUID(),city:''},'seller',pool),/Cidade/);
 await assert.rejects(createLead({...input,id:randomUUID(),phone:'bad'},'seller',pool),/telefone/);
 const assigned=await createLead({...input,id:randomUUID(),owner:'other'},'manager',pool);assert.equal(assigned.owner,'other');
 // No visit/task tables exist in this database: creating a lead cannot depend on either.
 }finally{await db.close();}
});
