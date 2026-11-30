import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {preventivePolicy} from '../lib/service-orders/preventive-policy';
import {reviewChecklist} from '../lib/service-scheduling/checklist-review';
test('attendance preventive parameters require an explicit flag and a positive interval when enabled',()=>{
 assert.deepEqual(preventivePolicy({creates_maintenance_plan:false,maintenance_interval_hours:''}),{creates_maintenance_plan:false,maintenance_interval_hours:null});
 assert.equal(preventivePolicy({creates_maintenance_plan:true,maintenance_interval_hours:'4000'}).maintenance_interval_hours,4000);
 for(const hours of ['',0,-1,'abc',Infinity,true])assert.throws(()=>preventivePolicy({creates_maintenance_plan:true,maintenance_interval_hours:hours}));
 assert.throws(()=>preventivePolicy({creates_maintenance_plan:'false'}));
});
test('review uses the OS type and interval, preserves plan contents, creates once and honors disabled configuration',async()=>{
 const db=new PGlite();try{
 await db.exec(`CREATE TABLE m8_equipment_catalog(equipment_id bigint PRIMARY KEY,present boolean);INSERT INTO m8_equipment_catalog VALUES(7,true);
 CREATE TABLE m8_order_equipment_links(equipment_id bigint,company_id int,order_id bigint,stale boolean);INSERT INTO m8_order_equipment_links VALUES(7,1,100,false);
 CREATE TABLE m8_ordens_servico(company_id int,id_m8 bigint,numero_sequencia bigint,payload jsonb,tipo_atendimento_id int,tipo_atendimento_nome text);INSERT INTO m8_ordens_servico VALUES(1,100,1234,'{"produtoEquipamentoId":"7"}',5,'OS preventive');
 CREATE TABLE web_user_access(email text,display_name text);
 CREATE TABLE service_order_registries(kind text,id int,name text,creates_maintenance_plan boolean,maintenance_interval_hours numeric);
 INSERT INTO service_order_registries VALUES('service-types',5,'OS preventive',true,4000);`);
 await db.exec(readFileSync('sql/007_equipment_preventive.sql','utf8'));
 const id=randomUUID();const original={name:'Plano com nome diferente',m8Identifier:'Outro identificador',hours:4000,months:12,lastDate:'2026-01-01',lastMeter:100,notes:'Preservar peças e notas',items:[],lastOrder:'90'};
 await db.query("INSERT INTO web_equipment_plans(id,equipment_id,document,updated_by) VALUES($1,7,$2,'admin')",[id,JSON.stringify(original)]);
 const op:any={id:randomUUID(),position:1,document:{equipmentId:'7',checklistRun:{equipmentId:'7',meterDate:'2026-11-01',template:{id:'t',name:'Checklist corretivo',m8Identifier:'IGNORAR',stages:[{id:'s',name:'S',fields:[{id:'m',label:'Horímetro',type:'meter'}]}]},stages:{s:{status:'submitted',answers:{m:200}}}}}};
 const review=async(operation=op)=>{await db.exec('BEGIN');try{const result=await reviewChecklist(db,operation,{company_id:1,order_id:100},{preventiveTypes:[]},'admin');await db.exec('COMMIT');return result;}catch(e){await db.exec('ROLLBACK');throw e;}};
 const first=await review();let plans=(await db.query<any>('SELECT * FROM web_equipment_plans ORDER BY id')).rows;
 assert.equal(plans.length,1);assert.equal(plans[0].id,id);assert.deepEqual(plans[0].document,{...original,lastDate:'2026-11-01',lastMeter:200,lastOrder:'100'});
 await review({...op,document:first});assert.equal((await db.query<any>('SELECT version FROM web_equipment_plans')).rows[0].version,2);
 await db.exec('UPDATE service_order_registries SET maintenance_interval_hours=8000');op.document.checklistRun.meterDate='2026-11-02';op.document.checklistRun.stages.s.answers.m=250;
 await review();plans=(await db.query<any>('SELECT * FROM web_equipment_plans')).rows;assert.equal(plans.length,2);const created=plans.find(p=>p.document.hours===8000);assert.equal(created.document.lastMeter,250);assert.equal(created.document.name,'Manutenção Preventiva 8.000 horas');
 await db.exec('UPDATE service_order_registries SET creates_maintenance_plan=false');op.document.checklistRun.meterDate='2026-11-03';op.document.checklistRun.stages.s.answers.m=300;const disabled=await review();assert.equal(disabled.checklistRun.reviewApplied.preventiveUpdated,false);assert.equal(disabled.checklistRun.reviewApplied.meterUpdated,true);assert.equal((await db.query<any>('SELECT document FROM web_equipment_plans WHERE id=$1',[created.id])).rows[0].document.lastMeter,250);
 }finally{await db.close();}
});

test('migration preserves previously configured hourly types and defaults other types to No',async()=>{
 const db=new PGlite();try{
 await db.exec(`CREATE TABLE service_order_registries(kind text,id int,name text);INSERT INTO service_order_registries VALUES('service-types',1,'Preventiva'),('service-types',2,'Corretiva');CREATE TABLE web_service_schedule_settings(id int,document jsonb);INSERT INTO web_service_schedule_settings VALUES(1,'{"preventiveTypes":[{"m8Identifier":"Preventiva","hours":4000,"months":12}]}');`);
 await db.exec(readFileSync('sql/138_attendance_preventive_policy.sql','utf8'));
 const rows=(await db.query<any>('SELECT * FROM service_order_registries ORDER BY id')).rows;
 assert.equal(rows[0].creates_maintenance_plan,true);assert.equal(Number(rows[0].maintenance_interval_hours),4000);assert.equal(rows[1].creates_maintenance_plan,false);
 await assert.rejects(db.exec("UPDATE service_order_registries SET creates_maintenance_plan=true WHERE id=2"));
 }finally{await db.close();}
});
