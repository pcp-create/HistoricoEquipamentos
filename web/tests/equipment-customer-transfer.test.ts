import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {readEquipmentEdit,saveEquipmentEdit} from '../lib/equipment/edit';
import {equipmentOwnership,equipmentEditChanges,equipmentCustomerChange} from '../lib/equipment/edit-model';
import {equipmentRegistrationInput,equipmentRegistrationPayload} from '../lib/workshop/equipment-registration-model';
import {M8RequestError} from '../lib/service-orders/m8';

test('ERP classification and optional customer dimensions',()=>{
 assert.equal(equipmentOwnership({grupoEstoqueId:97},{ownership:'unknown'}),'customer');
 assert.equal(equipmentOwnership({familiaId:3},{ownership:'unknown'}),'own');
 assert.equal(equipmentOwnership({familiaId:3},{fleetOwnership:'customer'}),'customer');
 assert.equal(equipmentOwnership({grupoEstoqueId:97},{ownership:'own'}),'own');
 assert.equal(equipmentOwnership({},{}),'unknown');
 assert.deepEqual(equipmentEditChanges({produtoAltura:'1,235',pesoBruto:'120'}),{produtoAltura:'1.235',pesoBruto:'120'});
 for(const value of ['','-1','NaN','0','1.0001','1000000001'])assert.throws(()=>equipmentEditChanges({produtoAltura:value}));
 for(const change of [{from:'m8:20',to:'m8:20',reason:'Venda'},{from:'m8:20',to:'lead:30',reason:'Venda'},{from:'m8:20',to:'m8:30',reason:' '}])assert.throws(()=>equipmentCustomerChange(change));
 const input=equipmentRegistrationInput({ownership:'customer',type:'screw',model:'GA10',serial:'SN12345',height:'1,2',width:'0.8',length:'2',weight:'200.5'});
 const p=equipmentRegistrationPayload(input,{family:1,unit:1});
 assert.equal(p.produtoAltura,1.2);assert.equal(p.produtoLargura,0.8);assert.equal(p.produtoComprimento,2);assert.equal(p.pesoBruto,200.5);
});
async function fixture(){
 const pg=new PGlite();
 await pg.exec(`
 CREATE TABLE m8_equipment_catalog(equipment_id bigint PRIMARY KEY,name text,alias text,model text,models text[],serial text,payload jsonb,present boolean,collected_at timestamptz);
 CREATE TABLE web_equipment_settings(equipment_id bigint PRIMARY KEY,document jsonb,version int DEFAULT 1,updated_by text,updated_at timestamptz);
 CREATE TABLE m8_product_catalog(product_id bigint,name text,payload jsonb);
 CREATE TABLE web_equipment_events(id bigserial PRIMARY KEY,equipment_id bigint,kind text,document jsonb,created_by text,display_name text,created_at timestamptz DEFAULT now());
 CREATE TABLE m8_person_equipment(company_id int,person_id bigint,link_id bigint,equipment_id bigint,person_name text,equipment_name text,payload jsonb,present boolean,collected_at timestamptz,PRIMARY KEY(company_id,person_id,link_id));
 CREATE TABLE web_visit_equipment_inactivations(customer_key text,equipment_key text,reason text,actor text,created_at timestamptz DEFAULT now(),reactivated_at timestamptz,integration_status text DEFAULT 'pending',integration_error text,confirmed_at timestamptz,PRIMARY KEY(customer_key,equipment_key));
 CREATE TABLE web_equipment_customer_links(equipment_id bigint,customer_key text,customer_name text,actor text,source text,registration_id uuid,task_id bigint,confirmed_at timestamptz,integration_state text DEFAULT 'pending',integration_error text,integration_lease uuid,integration_lease_at timestamptz,PRIMARY KEY(equipment_id,customer_key));
 CREATE TABLE web_user_access(email text,enabled boolean,role text);INSERT INTO web_user_access VALUES('planner',true,'employee');
 CREATE TABLE m8_customer_directory(person_id bigint,name text,collected_at timestamptz);INSERT INTO m8_customer_directory VALUES(20,'Anterior',now()),(30,'Novo',now()),(40,'Outro',now());
 INSERT INTO m8_equipment_catalog VALUES(10,'Compressor','','GA10',ARRAY['GA10'],'ABC123','{"grupoEstoqueId":97,"produtoAltura":1.2}',true,now());
 INSERT INTO web_equipment_settings(equipment_id,document) VALUES(10,'{"ownership":"unknown"}');`);
 const links:any[]=[{id:120,pessoaId:20,pessoaNome:'Anterior',equipamentoId:10,ativo:true,motivoInativacao:''},{id:140,pessoaId:40,pessoaNome:'Outro',equipamentoId:10,ativo:true,motivoInativacao:''}];
 for(const row of links)for(const company of [1,2])await pg.query('INSERT INTO m8_person_equipment VALUES($1,$2,$3,10,$4,NULL,$5,true,now())',[company,row.pessoaId,row.id,row.pessoaNome,JSON.stringify(row)]);
 const remote:any={id:10,nome:'Compressor',apelido:'',numeroSerie:'ABC123',grupoEstoqueId:97,pesoBruto:200};
 const writes:any[]=[];const failure={inactive:false,post:false};
 const session:any=async()=>async(path:string,body?:any,method?:string)=>{
  if(!body){if(path.includes('/equipamento/pessoa/')){const person=Number(path.split('/').at(-1)!.split('?')[0]);return structuredClone(links.filter(row=>row.pessoaId===person));}return [structuredClone(remote)];}
  writes.push({path,body,method});
  if(path==='/v1/estoque/equipamento/pessoa'){
   links.push({id:130,pessoaId:body.pessoaId,pessoaNome:'Novo',equipamentoId:body.equipamentoId,ativo:true,motivoInativacao:''});
   if(failure.post)throw new M8RequestError('Resposta incerta',true);return {id:130};
  }
  if(path.includes('/equipamento/pessoa/')){const link=links.find(row=>String(row.id)===path.split('/').at(-1));if(failure.inactive&&body.ativo==='Nao')throw Error('M8 indisponível');Object.assign(link,{ativo:body.ativo==='Sim',motivoInativacao:body.motivoInativacao});return {id:link.id};}
  Object.assign(remote,body);return {id:10};
 };
 const db:any={query:pg.query.bind(pg),connect:async()=>({query:pg.query.bind(pg),release(){}})};
 return {pg,db,session,links,writes,failure};
}
const change={from:'m8:20',to:'m8:30',reason:'Venda do equipamento'};
test('transfer inactivates selected client with reason, assigns new client, preserves other links and measures',async()=>{
 const f=await fixture();try{
 const before=await readEquipmentEdit('10',f.db,f.session);
 assert.equal(before.ownership,'customer');assert.equal(before.values.produtoAltura,'1.2');assert.equal(before.customers.length,2);
 await assert.rejects(saveEquipmentEdit({id:'10',version:before.version,changes:{},customerChange:{...change,from:'m8:999'}},'planner',f.db,f.session),/cliente atual mudou/);assert.equal(f.writes.length,0);
 const result=await saveEquipmentEdit({id:'10',version:before.version,changes:{produtoAltura:'1.5',pesoBruto:'250'},customerChange:change},'planner',f.db,f.session);
 assert.equal(result.integrationPending,false);
 const old=f.links.find(row=>row.pessoaId===20);assert.equal(old.ativo,false);assert.equal(old.motivoInativacao,change.reason);assert.equal(f.links.find(row=>row.pessoaId===40).ativo,true);assert.equal(f.links.find(row=>row.pessoaId===30).ativo,true);
 assert.ok(f.writes.findIndex(row=>row.body.ativo==='Nao')<f.writes.findIndex(row=>row.path==='/v1/estoque/equipamento/pessoa'));
 assert.deepEqual(f.writes.find(row=>row.path==='/v1/estoque/equipamento/10').body,{pesoBruto:250});
 assert.deepEqual(f.writes.find(row=>row.path==='/v1/estoque/produto/10').body,{produtoAltura:1.5});
 const after=await readEquipmentEdit('10',f.db,f.session);assert.equal(after.values.produtoAltura,'1.5');assert.deepEqual(after.customers.map(row=>row.id),['m8:30','m8:40']);assert.equal(after.transfer,null);
 const inactive:any=(await f.pg.query('SELECT * FROM web_visit_equipment_inactivations')).rows[0];assert.equal(inactive.reason,change.reason);assert.equal(inactive.integration_status,'confirmed');
 const events:any=(await f.pg.query("SELECT document FROM web_equipment_events WHERE document->>'action'='equipment_customer_transfer'")).rows;assert.equal(events.length,1);assert.equal(events[0].document.status,'completed');assert.equal(events[0].document.actor,'planner');
 await assert.rejects(saveEquipmentEdit({id:'10',version:before.version,changes:{nome:'Conflito'}},'planner',f.db,f.session),/foi alterado/);
 }finally{await f.pg.close();}
});
test('failure in old client stops assignment; uncertain POST is confirmed without duplication on retry',async()=>{
 const f=await fixture();try{
 const before=await readEquipmentEdit('10',f.db,f.session);f.failure.inactive=true;
 const result=await saveEquipmentEdit({id:'10',version:before.version,changes:{},customerChange:change},'planner',f.db,f.session);
 assert.equal(result.integrationPending,true);assert.equal(f.writes.filter(row=>row.path==='/v1/estoque/equipamento/pessoa').length,0);
 let current=await readEquipmentEdit('10',f.db,f.session);assert.equal(current.transfer.reason,change.reason);
 await assert.rejects(saveEquipmentEdit({id:'10',version:current.version,changes:{nome:'Mudança'}},'planner',f.db,f.session),/Conclua a mudança/);
 f.failure.inactive=false;f.failure.post=true;
 assert.equal((await saveEquipmentEdit({id:'10',version:current.version,changes:{},retryCustomerTransfer:true},'planner',f.db,f.session)).integrationPending,true);
 f.failure.post=false;current=await readEquipmentEdit('10',f.db,f.session);
 assert.equal((await saveEquipmentEdit({id:'10',version:current.version,changes:{},retryCustomerTransfer:true},'planner',f.db,f.session)).integrationPending,false);
 assert.equal(f.writes.filter(row=>row.path==='/v1/estoque/equipamento/pessoa').length,1);
 }finally{await f.pg.close();}
});
test('reactivates a historical target without creating another link',async()=>{
 const f=await fixture();try{
 f.links.push({id:130,pessoaId:30,pessoaNome:'Novo',equipamentoId:10,ativo:false,motivoInativacao:'Antigo'});
 await f.pg.exec("INSERT INTO web_visit_equipment_inactivations(customer_key,equipment_key,reason,actor,integration_status) VALUES('m8:30','10','Antigo','planner','confirmed')");
 const before=await readEquipmentEdit('10',f.db,f.session);
 assert.equal((await saveEquipmentEdit({id:'10',version:before.version,changes:{},customerChange:change},'planner',f.db,f.session)).integrationPending,false);
 assert.equal(f.links.find(row=>row.pessoaId===30).ativo,true);assert.equal(f.writes.filter(row=>row.path==='/v1/estoque/equipamento/pessoa').length,0);
 assert.ok((await f.pg.query<any>("SELECT reactivated_at FROM web_visit_equipment_inactivations WHERE customer_key='m8:30'")).rows[0].reactivated_at);
 }finally{await f.pg.close();}
});
