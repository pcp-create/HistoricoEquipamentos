import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {customerProcessSeller} from '../lib/crm/customer-process-seller';

test('seller resolution uses imported data, freshness and explicit portal assignment',async()=>{
 const db=new PGlite();try{
 await db.exec(`CREATE TABLE web_customer_registry(person_id bigint,company_id int,seller_user text,sellers jsonb,synced_at timestamptz);
 CREATE TABLE web_user_access(email text,display_name text,m8_employee_id bigint,phone text,enabled boolean);
 INSERT INTO web_user_access VALUES('fabio','Fabio',26525,null,true),('other','Other',10,null,true);`);
 await assert.rejects(customerProcessSeller(db,1,'22138'),/vendedor/);
 await db.exec(`CREATE TABLE m8_customer_commercial(person_id bigint,sellers jsonb,synced_at timestamptz);
 INSERT INTO m8_customer_commercial VALUES(22138,'[{"vendedorId":26525,"padrao":true}]','2026-12-09');`);
 assert.equal((await customerProcessSeller(db,1,'22138')).email,'fabio');
 await db.exec(`INSERT INTO web_customer_registry VALUES(22138,1,null,'[{"vendedorId":10}]','2026-12-08');`);
 assert.equal((await customerProcessSeller(db,1,'22138')).email,'fabio');
 await db.exec("UPDATE web_customer_registry SET synced_at='2026-12-10'");
 assert.equal((await customerProcessSeller(db,1,'22138')).email,'other');
 await db.exec("UPDATE web_customer_registry SET seller_user='fabio'");
 assert.equal((await customerProcessSeller(db,1,'22138')).email,'fabio');
 await db.exec("UPDATE web_user_access SET enabled=false WHERE email='fabio'");
 await assert.rejects(customerProcessSeller(db,1,'22138'),/vendedor/);
 await db.exec(`UPDATE web_customer_registry SET seller_user=null,synced_at=null;
 UPDATE m8_customer_commercial SET sellers='[{"vendedorId":26525,"padrao":true},{"vendedorId":10,"padrao":true}]'`);
 await assert.rejects(customerProcessSeller(db,1,'22138'),/vendedor/);
 }finally{await db.close()}
});
