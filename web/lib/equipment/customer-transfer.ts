import 'server-only';
import {matchesSearch} from '../filters';
import {randomUUID} from 'node:crypto';
import {EquipmentEditError,equipmentCustomerChange} from './edit-model';
import {customerForEquipment,saveEquipmentCustomerLink} from './customer-links';
import {equipmentPersonRows,saveEquipmentPersonRows,synchronizeEquipmentActivity,synchronizeEquipmentCustomerLink} from './relationship-integration';
import {m8Session} from '../service-orders/m8';

export async function equipmentEditCustomers(db:any,id:string){
 return (await db.query(`WITH preferred AS (
 SELECT DISTINCT ON(person_id,link_id) person_id,person_name,payload FROM m8_person_equipment
 WHERE equipment_id=$1 AND present ORDER BY person_id,link_id,(company_id=1) DESC,collected_at DESC,company_id
 ) SELECT DISTINCT 'm8:'||person_id::text id,coalesce(person_name,'Cliente '||person_id::text) name FROM preferred p
 WHERE payload->>'ativo' IS DISTINCT FROM 'false' AND NOT EXISTS (
 SELECT 1 FROM web_visit_equipment_inactivations i WHERE i.customer_key='m8:'||p.person_id::text AND i.equipment_key=$1::text AND i.reactivated_at IS NULL AND i.integration_status<>'superseded'
 ) ORDER BY id`,[id])).rows as {id:string;name:string}[];
}
export async function pendingEquipmentTransfer(db:any,id:string){
 return (await db.query(`SELECT id::text,document FROM web_equipment_events WHERE equipment_id=$1 AND document->>'action'='equipment_customer_transfer' AND document->>'status'='pending' ORDER BY created_at DESC LIMIT 1`,[id])).rows[0]||null;
}
export async function prepareEquipmentTransfer(c:any,id:string,raw:any,actor:string,customers:{id:string;name:string}[]){
 const change=equipmentCustomerChange(raw);
 if(!customers.some(row=>row.id===change.from))throw new EquipmentEditError('O cliente atual mudou. Reabra a edição para conferir os vínculos.',409);
 await customerForEquipment(c,change.from,actor);
 const name=await customerForEquipment(c,change.to,actor);
 const document={action:'equipment_customer_transfer',status:'pending',...change,toName:name,fromName:customers.find(row=>row.id===change.from)!.name,actor};
 const event=(await c.query(`INSERT INTO web_equipment_events(equipment_id,kind,document,created_by,display_name) VALUES($1,'settings',$2,$3,$3) RETURNING id::text`,[id,JSON.stringify(document),actor])).rows[0];
 await c.query(`INSERT INTO web_visit_equipment_inactivations(customer_key,equipment_key,reason,actor) VALUES($1,$2,$3,$4)
 ON CONFLICT(customer_key,equipment_key) DO UPDATE SET reason=EXCLUDED.reason,actor=EXCLUDED.actor,created_at=now(),reactivated_at=NULL,integration_status='pending',integration_error=NULL,confirmed_at=NULL`,[change.from,id,change.reason,actor]);
 return {...event,document};
}
async function write<T>(db:any,fn:(c:any)=>Promise<T>){const c=await db.connect();try{await c.query('BEGIN READ WRITE');const result=await fn(c);await c.query('COMMIT');return result;}catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}}

/** Durable intent survives partial ERP success; POST retries use the existing sending marker. */
export async function continueEquipmentTransfer(db:any,id:string,session=m8Session){
 const token=randomUUID();
 const event:any=await write(db,async c=>(await c.query(`UPDATE web_equipment_events SET document=document||jsonb_build_object('lease',$2::text,'leaseAt',now())
 WHERE id=(SELECT id FROM web_equipment_events WHERE equipment_id=$1 AND document->>'action'='equipment_customer_transfer' AND document->>'status'='pending' ORDER BY created_at DESC LIMIT 1)
 AND (document->>'lease' IS NULL OR (document->>'leaseAt')::timestamptz<now()-interval '5 minutes') RETURNING id::text,document`,[id,token])).rows[0]);
 if(!event)return {integrationPending:true,integrationError:'A mudança de cliente está sendo conferida. Aguarde e consulte novamente.'};
 const transfer=event.document;
 let error:string|null=null;
 try{
  const inactive=await synchronizeEquipmentActivity(db,id,transfer.from,session);
  if(inactive.integrationPending)throw Error(inactive.integrationError||'A inativação do cliente anterior aguarda confirmação.');
  await write(db,c=>saveEquipmentCustomerLink(c,{id},transfer.to,transfer.actor,'equipment-edit',null));
  const link=await synchronizeEquipmentCustomerLink(db,id,transfer.to,session);
  if(link.integrationPending)throw Error(link.integrationError||'O novo vínculo aguarda confirmação.');
  const api=await session(1),person=transfer.to.slice(3);
  await write(db,async c=>{
   await c.query('SELECT pg_advisory_xact_lock(83014,hashtext($1))',[id]);
   let rows=equipmentPersonRows(await api('/v1/estoque/equipamento/pessoa/'+person+'?Page=0&PageSize=0'),person);
   const targets=rows.filter(row=>String(row.equipamentoId)===id);
   if(!targets.length)throw Error('O novo vínculo não foi localizado no M8.');
   for(const target of targets)if(!target.ativo)await api('/v1/estoque/equipamento/pessoa/'+target.id,{ativo:'Sim',motivoInativacao:''},'PATCH');
   rows=equipmentPersonRows(await api('/v1/estoque/equipamento/pessoa/'+person+'?Page=0&PageSize=0'),person);
   if(!targets.every(target=>rows.some(row=>row.id===target.id&&row.ativo)))throw Error('O M8 ainda não confirmou a ativação do novo cliente.');
   await saveEquipmentPersonRows(c,rows,person);
   await c.query(`UPDATE web_visit_equipment_inactivations SET reactivated_at=now() WHERE customer_key=$1 AND equipment_key=$2 AND reactivated_at IS NULL`,[transfer.to,id]);
  });
 }catch(e){error=e instanceof Error?e.message.slice(0,1500):'Falha ao confirmar a mudança de cliente.';}
 await write(db,async c=>{await c.query(`UPDATE web_equipment_events SET document=(document-'lease'-'leaseAt')||jsonb_build_object('status',$3::text,'error',$4::text,'checkedAt',now()) WHERE id=$1 AND document->>'lease'=$2`,[event.id,token,error?'pending':'completed',error]);});
 return {integrationPending:!!error,integrationError:error};
}

export async function equipmentCustomerOptions(db:any,query:string,page:number){
 const rows=(await db.query(`SELECT DISTINCT ON(person_id) 'm8:'||person_id::text id,person_id::text AS "displayId",coalesce(name,'Cliente sem nome') name,document,payload->>'fantasia' AS "tradeName" FROM m8_customer_directory ORDER BY person_id,(company_id=1) DESC,collected_at DESC,company_id`)).rows;
 const filtered=rows.filter((row:any)=>matchesSearch([row.id,row.name,row.document,row.tradeName].filter(Boolean).join(' '),query));
 filtered.sort((a:any,b:any)=>a.name.localeCompare(b.name,'pt-BR')||a.id.localeCompare(b.id));
 return {rows:filtered.slice((page-1)*30,(page-1)*30+31)};
}
