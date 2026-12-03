import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {crmListSearchSql} from '../lib/crm/list-search';
test('global CRM search matches displayed columns, dates, labels and formatted values',async()=>{
 const db=new PGlite();
 try{
 await db.exec(`CREATE TABLE records(title text,customer_name text,number int,customer_city text,customer_state text,owner_name text,seller_name text,type_name text,order_count int,proposal_count int,status text,commercial jsonb,effective_amount numeric,proposal_code text,equipment_name text,creator_name text,opportunity_number int,order_id int,total_cents int,updated_at timestamptz,customer_trade_name text,customer_document text,company_id int,proposal_number int);
 INSERT INTO records VALUES('Titulo','Razao',23,'Chapecó','SC','Danieli','Adriani Xavier','Manutenção',0,3,'reviewed','{"stage":"qualification","closeDate":"2026-12-04","probability":75,"amount":"16500"}',NULL,'MAN0023','Compressor XP','Maick',49,15660,1650000,'2026-12-03T12:15:00Z','Loja Exemplo','12345678000190',27404,23);`);
 const cases={opportunities:['OP-23','Adriani','Danieli','chapeco','Qualificacao','04/12/2026','16.500,00','75%','3 propostas'],proposals:['MAN0023','Compressor XP','Maick','OP-49','OS-15660','Aguardando Envio','16.500,00','03/12/2026','09:15:00'],orders:['OS-15660','Loja Exemplo','12.345.678/0001-90','12345678000190','criciuma','MAN0023','OP-49','OS criada','03/12/2026']};
 for(const [kind,queries] of Object.entries(cases)){await db.query('UPDATE records SET status=$1',[kind==='opportunities'?'open':kind==='orders'?'complete':'reviewed']);for(const q of queries){const result=await db.query('SELECT * FROM records WHERE '+crmListSearchSql(kind),['%'+q+'%']);assert.equal(result.rows.length,1,kind+': '+q);}}
 for(const kind of Object.keys(cases))assert.equal((await db.query('SELECT * FROM records WHERE '+crmListSearchSql(kind),['%inexistente%'])).rows.length,0);
 }finally{await db.close();}
});
