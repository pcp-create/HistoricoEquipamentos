import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {attachReportLocations} from '../lib/service-scheduling/report-location-store';
import {technicalReport} from '../lib/service-scheduling/technical-report';
import {orderReport} from '../lib/service-scheduling/order-report';

test('reports resolve customer addresses and the workshop covering execution for each selected machine',async()=>{
 const db=new PGlite();
 try {
  await db.exec(`
   CREATE TABLE m8_customer_localities(company_id int,person_id bigint,address_id bigint,address_type text,street text,number text,letter text,complement text,district text,city text,state text,postal_code text,country text,present boolean);
   INSERT INTO m8_customer_localities(company_id,person_id,address_id,address_type,street,number,city,state,present) VALUES(1,5,10,'Padrao','Rua Cliente','100','Rio do Sul','SC',true),(1,5,11,'Entrega','Rua Entrega','200','Blumenau','SC',true);
   CREATE TABLE web_schedule_map_choices(schedule_id bigint,person_id bigint,address_id bigint);
   CREATE TABLE web_field_sessions(operation_id uuid,started_at timestamptz,kind text);
   CREATE TABLE web_workshops(id int,name text);
   INSERT INTO web_workshops VALUES(1,'RJ Compressores'),(2,'RJ Serrana');
   CREATE TABLE web_workshop_visits(id int,equipment_id bigint,workshop_id int,entered_at timestamptz,exited_at timestamptz,reconciled_out_at timestamptz,source jsonb);
   INSERT INTO web_workshop_visits VALUES(1,40,2,'2026-01-01','2026-06-01',NULL,'{}'),(2,40,1,'2026-06-01',NULL,NULL,'{}'),(3,50,1,'2026-01-01',NULL,NULL,'{}'),(4,40,1,'2026-01-02',NULL,NULL,'{"entryKind":"component"}');
  `);
  const make=(id:string,type:string,extra:any={})=>({id,position:1,status:'completed',document:{serviceType:type,checklistRun:{template:{stages:[]},stages:{},submission:{at:'2026-03-01T10:00:00Z',by:'tech'}},...extra}});
  const ops:any[]=[make('00000000-0000-4000-8000-000000000001','Externo'),make('00000000-0000-4000-8000-000000000002','Interno',{equipmentId:'40'}),make('00000000-0000-4000-8000-000000000003','Interno',{equipmentId:'50'}),make('00000000-0000-4000-8000-000000000004','Interno',{equipmentUnassigned:true})];
  const schedule={id:'1',company_id:1,order_id:9},order={cliente_id:5,produto_equipamento_id:50,endereco_entrega_id:10};
  await attachReportLocations(db as any,schedule,order,ops);
  assert.match(ops[0].reportLocation,/Rua Cliente, 100/);
  assert.match(ops[1].reportLocation,/RJ Serrana.*Otacílio Costa/);
  assert.match(ops[2].reportLocation,/RJ Compressores.*Rio do Sul/);
  assert.equal(ops[3].reportLocation,null);
  const location=(op:any)=>technicalReport(op,order).find(s=>s.id==='location')!.groups[0].fields[0].value;
  assert.equal(location(ops[1]),ops[1].reportLocation);
  assert.equal(location(ops[3]),'Não informado');
  const unified=orderReport({schedule,detail:{order},operations:ops},ops.map(op=>op.id));
  const overview=unified.report[0].groups[0].fields.find(f=>f.label==='Local de atendimento')!.value;
  assert.match(String(overview),/Rua Cliente/);assert.match(String(overview),/RJ Serrana/);assert.match(String(overview),/RJ Compressores/);
  await db.exec('INSERT INTO web_schedule_map_choices VALUES(1,5,11)');
  await attachReportLocations(db as any,schedule,order,[ops[0]]);
  assert.match(ops[0].reportLocation,/Rua Entrega/);
  await attachReportLocations(db as any,{...schedule,company_id:2},order,[ops[0]]);
  assert.match(ops[0].reportLocation,/Rua Entrega/);
  await db.exec(`INSERT INTO web_field_sessions VALUES('${ops[1].id}','2026-07-01','work')`);
  await attachReportLocations(db as any,schedule,order,[ops[1]]);
  assert.match(ops[1].reportLocation,/RJ Compressores/);
 } finally {await db.close();}
});
