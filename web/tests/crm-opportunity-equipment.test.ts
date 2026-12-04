import test from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {opportunityEquipment,selectedOpportunityEquipment} from '../lib/crm/opportunity-equipment';
test('opportunity equipment is optional and restricted to its account',async()=>{
 const db=new PGlite();
 try{
 await db.exec(`CREATE TABLE m8_equipment_catalog(equipment_id bigint,name text,model text,serial text,present boolean); CREATE TABLE web_effective_person_equipment(equipment_id bigint,person_id bigint,customer_key text,present boolean); INSERT INTO m8_equipment_catalog VALUES(1,'Compressor','GA','ABC',true),(2,'Secador','','',true); INSERT INTO web_effective_person_equipment VALUES(1,10,'m8:10',true),(2,20,'m8:20',true);`);
 assert.deepEqual(await selectedOpportunityEquipment(db,'',10,null),{equipmentId:'',equipmentName:''});
 assert.equal((await opportunityEquipment('10','','ABC',1,db)).rows[0].id,'1');
 assert.equal((await opportunityEquipment('10','','Secador',1,db)).rows.length,0);
 assert.equal((await selectedOpportunityEquipment(db,'1',10,null)).equipmentId,'1');
 await assert.rejects(selectedOpportunityEquipment(db,'2',10,null),/vinculado/);
 }finally{await db.close()}
});
