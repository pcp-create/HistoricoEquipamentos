import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {crmListOrder} from '../lib/crm/list-sort';
test('CRM sorting precedes pagination and orders numeric values, accents and dates',async()=>{
 const db=new PGlite();try{
 await db.exec(`CREATE TABLE records(id int,total_cents numeric,customer_name text,updated_at timestamptz);
 INSERT INTO records SELECT n,n*100,CASE WHEN n=1 THEN 'Álvaro' WHEN n=2 THEN 'Bruno' ELSE 'Zeca' END,'2026-12-01'::timestamptz+n*interval '1 day' FROM generate_series(1,40) n;`);
 const rows=async(col:string,dir:string,offset=0)=>(await db.query<any>(`SELECT * FROM records ORDER BY ${crmListOrder('proposals',col,dir)} LIMIT 30 OFFSET ${offset}`)).rows;
 assert.equal((await rows('8','asc'))[0].id,1);
 assert.equal((await rows('8','desc'))[0].id,40);
 assert.equal((await rows('8','asc',30))[0].id,31);
 assert.equal((await rows('1','asc'))[0].customer_name,'Álvaro');
 assert.equal((await rows('10','desc'))[0].id,40);
 assert.throws(()=>crmListOrder('proposals','0;DROP TABLE records','asc'));
 assert.throws(()=>crmListOrder('proposals','1','desc;--'));
 assert.throws(()=>crmListOrder('contacts','5','asc'));
 }finally{await db.close()}
});
