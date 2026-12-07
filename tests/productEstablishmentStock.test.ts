import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {readFile} from 'node:fs/promises';
test('stock and reservations use only each establishment; old and new Criciuma stay separate',async()=>{
 const db=new PGlite();try{
 await db.exec('CREATE ROLE anon; CREATE ROLE authenticated; CREATE TABLE m8_ordens_servico(company_id bigint,id_m8 bigint,numero_sequencia bigint,cliente_nome text,equipamento text);');
 for(const f of ['006_m8_product_stock.sql','026_stock_by_establishment.sql'])await db.exec(await readFile(new URL('../supabase/migrations/'+f,import.meta.url),'utf8'));
 for(const company of [1,29164,29165]){
 await db.query("INSERT INTO m8_product_catalog(company_id,product_id,collected_at,payload) VALUES($1,10027,now(),'{}')",[company]);
 for(const establishment of [1,29164,29165])await db.query(`INSERT INTO m8_product_stock(company_id,product_id,establishment_id,stock,available,average_cost,collected_at,payload) VALUES($1,10027,$2,$3,$4,10,now(),$5)`,[company,establishment,establishment===1?152:0,establishment===1?122:0,JSON.stringify({idsOs:establishment===1?'123':''})]);
 }
 await db.exec("INSERT INTO m8_product_catalog(company_id,product_id,collected_at,payload) VALUES(27404,10027,now(),'{}'),(2,10027,now(),'{}'); INSERT INTO m8_product_stock(company_id,product_id,establishment_id,stock,available,collected_at,payload) VALUES(27404,10027,27404,-3,-3,now(),'{}');");
 const rows=(await db.query<any>('SELECT company_id::text,stock::text,available::text,stock_value::text,reserved_orders FROM m8_product_current ORDER BY company_id')).rows;
 assert.deepEqual(rows.map(r=>[r.company_id,r.stock,r.available]),[['1','152','122'],['2',null,null],['27404','-3','-3'],['29164','0','0'],['29165','0','0']]);
 assert.equal(rows[0].reserved_orders.length,1);assert.equal(rows[3].reserved_orders.length,0);assert.equal(rows[4].stock_value,'0');
 }finally{await db.close()}
});
