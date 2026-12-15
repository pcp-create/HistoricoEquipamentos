import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {mutateSchedule} from '../lib/service-scheduling/store';
import {materialBalance} from '../lib/service-scheduling/material-balance';
import {materialMovementTotals} from '../lib/service-scheduling/material-movements';

const operationId='10000000-0000-4000-8000-000000000001';
const otherId='20000000-0000-4000-8000-000000000002';
test('planner returns preserve gross withdrawals and other allocations, validate balances and audit atomically',async()=>{
 const db=new PGlite(),g=globalThis as any,previous=g.historyPool;
 g.historyPool={connect:async()=>({query:db.query.bind(db),release(){}})};
 try{
  await db.exec(`
   CREATE TABLE web_user_access(email text,role text,enabled boolean);
   INSERT INTO web_user_access VALUES('planner','user',true),('disabled','admin',false);
   CREATE TABLE web_service_schedule_settings(id int,document jsonb); INSERT INTO web_service_schedule_settings VALUES(1,'{}');
   CREATE TABLE web_service_schedules(id bigint,company_id int,order_id bigint); INSERT INTO web_service_schedules VALUES(1,1,100);
   CREATE TABLE web_service_operations(id uuid,schedule_id bigint,position int,status text,document jsonb,version int,updated_at timestamptz,updated_by text);
   CREATE TABLE m8_os_produtos(company_id int,ordem_servico_id bigint,id_m8 bigint,quantidade numeric,esta_excluido boolean,produto_nome text,unidade_nome text);
   INSERT INTO m8_os_produtos VALUES(1,100,10,10,false,'Filtro','UN'),(2,200,20,5,false,'Óleo','L');
   CREATE TABLE web_service_item_usage(schedule_id bigint,item_company int,item_order bigint,item_id bigint,withdrawn numeric,used numeric,allocations jsonb,operation_id uuid,version int,updated_by text,updated_at timestamptz);
   CREATE TABLE web_service_operation_events(operation_id uuid,action text,actor text,description text);
   CREATE TABLE web_access_events(event text,email text,actor text,details jsonb);
   CREATE TABLE web_order_links(company_id int,order_id bigint,linked_company_id int,linked_order_id bigint);
  `);
  await db.query("INSERT INTO web_service_operations VALUES($1,1,1,'reviewed','{}',1,now(),'tech')",[operationId]);
  const allocations=[{operationId,position:1,quantity:4,gross:5,returned:1,by:'tech',name:'Técnico',at:'2026-12-01T10:00:00Z'},{operationId:otherId,quantity:2,gross:2,returned:0,by:'other'}];
  await db.query('INSERT INTO web_service_item_usage VALUES(1,1,100,10,6,1,$1,$2,1,\'tech\',now())',[JSON.stringify(allocations),operationId]);
  const input:any={action:'material_return',scheduleId:'1',operationId,version:1,itemId:'10',item_company:1,item_order:'100',usageVersion:1,quantity:1.5};
  await assert.rejects(mutateSchedule(input,'disabled'),/./);
  for(const quantity of [0,-1,NaN,1.0001,5,'1'])await assert.rejects(mutateSchedule({...input,quantity},'planner'));
  await assert.rejects(mutateSchedule({...input,scheduleId:'9'},'planner'),/não encontrada/);
  await assert.rejects(mutateSchedule({...input,operationId:otherId},'planner'),/não encontrada/);
  await assert.rejects(mutateSchedule({...input,item_company:2,item_order:'200',itemId:'20'},'planner'),/não pertence/);
  await assert.rejects(mutateSchedule({...input,usageVersion:0},'planner'),/alteradas/);
  const result=await mutateSchedule(input,'planner');
  assert.equal(result.operation.status,'reviewed');assert.equal(result.operation.version,2);
  const balance=materialBalance({quantidade:10,usage:result.item},operationId);
  assert.equal(balance.ownGross,5);assert.equal(balance.ownReturned,2.5);assert.equal(balance.own,2.5);assert.equal(balance.total,4.5);
  assert.deepEqual(result.item.allocations[1],allocations[1]);assert.equal(result.item.allocations[0].by,'tech');
  assert.equal(materialMovementTotals([result.item],0,2.5).returned,2.5);
  assert.equal((await db.query<{actor:string}>('SELECT * FROM web_service_operation_events')).rows[0].actor,'planner');
  const audit=(await db.query<{details:any}>('SELECT details FROM web_access_events')).rows[0].details as any;
  assert.equal(audit.quantity,1.5);assert.equal(Number(audit.before.withdrawn),6);assert.equal(Number(audit.after.withdrawn),4.5);
  await assert.rejects(mutateSchedule(input,'planner'),/outro usuário/);
  const next={...input,version:2,usageVersion:2};
  await db.exec('UPDATE web_service_item_usage SET used=4');
  await assert.rejects(mutateSchedule({...next,quantity:1},'planner'),/já utilizada/);
  assert.equal((await db.query<{count:number}>('SELECT count(*) FROM web_access_events')).rows[0].count,1);
  await db.exec("UPDATE web_service_item_usage SET used=0; INSERT INTO web_order_links VALUES(1,100,2,200)");
  await db.query("INSERT INTO web_service_item_usage VALUES(1,2,200,20,2,NULL,$1,$2,1,'tech',now())",[JSON.stringify([{operationId,quantity:2,by:'tech',at:'2026-12-01T10:00:00Z'}]),operationId]);
  const linked=await mutateSchedule({...next,item_company:2,item_order:'200',itemId:'20',usageVersion:1,quantity:2},'planner');
  assert.equal(Number(linked.item.withdrawn),0);assert.equal(linked.item.allocations[0].gross,2);assert.equal(linked.item.allocations[0].returned,2);
  await db.exec("UPDATE web_service_operations SET status='completed'");
  await assert.rejects(mutateSchedule({...input,version:3,usageVersion:2},'planner'),/concluída/);
 }finally{g.historyPool=previous;await db.close();}
});
