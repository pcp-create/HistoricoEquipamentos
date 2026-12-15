import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {readEquipmentEdit,saveEquipmentEdit} from '../lib/equipment/edit';
import {equipmentEditChanges,equipmentEditId} from '../lib/equipment/edit-model';
import {M8RequestError} from '../lib/service-orders/m8';
import {canOpenPath} from '../lib/user-modules';

test('equipment edit permits only documented fields and existing module access',()=>{
 assert.throws(()=>equipmentEditId('../10'));assert.throws(()=>equipmentEditId(0));assert.throws(()=>equipmentEditChanges({nome:''}));assert.throws(()=>equipmentEditChanges({company:2}));assert.throws(()=>equipmentEditChanges({numeroSerie:'123'}));assert.throws(()=>equipmentEditChanges({nome:'x'.repeat(201)}));
 for(const module of ['crm','assistencia-tecnica','equipamentos','oficina','visitas','gestao-visitas'])assert.equal(canOpenPath([module],'/api/equipment-edit'),true);
 assert.equal(canOpenPath(['tarefas'],'/api/equipment-edit'),false);
});
test('PATCH preserves other ERP fields, detects conflicts and duplicates, audits and updates local catalog only on confirmation',async()=>{
 const pg=new PGlite();const db:any={query:pg.query.bind(pg),connect:async()=>({query:pg.query.bind(pg),release(){}})};
 let failure=false;let patches:any[]=[];let remote:any={id:10,nome:'Compressor',apelido:'Máquina',numeroSerie:'ABC12345',dataAtualizacao:'2026-12-03',familiaId:5};
 const session:any=async()=>async(path:string,body?:any,method?:string)=>{if(body){patches.push({path,body,method});if(failure)throw new M8RequestError('Resposta incerta',true);Object.assign(remote,body);return {id:10};}return [remote];};
 try{await pg.exec(`CREATE TABLE m8_person_equipment(company_id int,person_id bigint,link_id bigint,equipment_id bigint,person_name text,payload jsonb,present boolean,collected_at timestamptz);
 CREATE TABLE web_visit_equipment_inactivations(customer_key text,equipment_key text,reactivated_at timestamptz,integration_status text);
 CREATE TABLE m8_equipment_catalog(equipment_id bigint PRIMARY KEY,name text,alias text,model text,models text[],serial text,payload jsonb,present boolean,collected_at timestamptz);CREATE TABLE web_equipment_settings(equipment_id bigint PRIMARY KEY,document jsonb,version integer NOT NULL DEFAULT 1,updated_by text,updated_at timestamptz DEFAULT now());CREATE TABLE m8_product_catalog(product_id bigint,name text,payload jsonb);CREATE TABLE web_equipment_events(id bigserial,created_at timestamptz DEFAULT now(),equipment_id bigint,kind text,document jsonb,created_by text,display_name text);CREATE FUNCTION web_equipment_serial_key(text) RETURNS text LANGUAGE sql IMMUTABLE AS $$SELECT upper(regexp_replace($1,'[^a-zA-Z0-9]','','g'))$$;
 INSERT INTO m8_equipment_catalog VALUES(10,'Compressor','Máquina','GA10',ARRAY['GA10'],'ABC12345','{"nome":"Compressor","familiaId":5}',true,now()),(11,'Outro','','',ARRAY[]::text[],'DUP12345','{}',true,now());INSERT INTO m8_product_catalog VALUES(10,'Compressor','{"precoVenda":100}');`);
 await pg.exec(`UPDATE m8_equipment_catalog SET payload=payload||'{"familiaId":3}'::jsonb WHERE equipment_id=10;INSERT INTO web_equipment_settings(equipment_id,document) VALUES(10,'{"ownership":"own","hoursDay":8,"meter":1234,"inactivation":{"reason":"Teste"}}');`);
 const own=await readEquipmentEdit('10',db,session);assert.equal(own.ownership,'own');
 await saveEquipmentEdit({id:'10',version:own.version,changes:{},ownership:'customer'},'seller',db,session);
 assert.equal(patches.length,0);
 const settings=(await pg.query<any>('SELECT document FROM web_equipment_settings WHERE equipment_id=10')).rows[0].document;
 assert.equal(settings.ownership,'customer');assert.equal(settings.fleetOwnership,'customer');assert.equal(settings.hoursDay,8);assert.equal(settings.meter,1234);assert.equal(settings.inactivation.reason,'Teste');
 assert.equal((await readEquipmentEdit('10',db,session)).ownership,'customer');
 await assert.rejects(saveEquipmentEdit({id:'10',version:own.version,changes:{},ownership:'own'},'seller',db,session),/foi alterado/);
 const customer=await readEquipmentEdit('10',db,session);
 await saveEquipmentEdit({id:'10',version:customer.version,changes:{},ownership:'own'},'seller',db,session);
 assert.equal((await readEquipmentEdit('10',db,session)).ownership,'own');
 await pg.exec(`DELETE FROM web_equipment_events;UPDATE m8_equipment_catalog SET payload=payload||'{"familiaId":5}'::jsonb WHERE equipment_id=10;`);
 const original=await readEquipmentEdit('10',db,session);
 await assert.rejects(saveEquipmentEdit({id:'10',version:original.version,changes:{numeroSerieGerador:'DUP12345'}},'seller',db,session),/já pertence/);assert.equal(patches.length,0);
 remote.apelido='Alterado no ERP';await assert.rejects(saveEquipmentEdit({id:'10',version:original.version,changes:{nome:'Novo'}},'seller',db,session),/foi alterado/);assert.equal(patches.length,0);
 const current=await readEquipmentEdit('10',db,session);failure=true;await assert.rejects(saveEquipmentEdit({id:'10',version:current.version,changes:{nome:'Novo'}},'seller',db,session),/incerta/);assert.equal((await pg.query<any>('SELECT name FROM m8_equipment_catalog WHERE equipment_id=10')).rows[0].name,'Compressor');
 failure=false;const result=await saveEquipmentEdit({id:'10',version:current.version,changes:{nome:'Novo'}},'seller',db,session);assert.equal(result.equipment.name,'Novo');assert.deepEqual(patches.at(-1),{path:'/v1/estoque/equipamento/10',method:'PATCH',body:{nome:'Novo'}});assert.equal(remote.familiaId,5);
 const local:any=(await pg.query<any>('SELECT * FROM m8_equipment_catalog WHERE equipment_id=10')).rows[0];assert.equal(local.name,'Novo');assert.equal(local.payload.familiaId,5);assert.equal(local.serial,'ABC12345');assert.equal((await pg.query<any>('SELECT * FROM web_equipment_events')).rows.length,1);
 }finally{await pg.close();}
});
