import 'server-only';
import {database} from '../db';
import {CrmError,positive,text,uuid} from './model';
/** Opportunities use equipment belonging to the selected account. */
export async function opportunityEquipment(customer:string,lead:string,q='',page=1,db:any=database()){
 const customerId=customer?positive(customer):null,leadKey=lead?'lead:'+uuid(lead):null;
 if((!customerId&&!leadKey)||(customerId&&leadKey)||!Number.isSafeInteger(page)||page<1||page>100000)throw new CrmError('Selecione um cliente ou lead válido.');
 const search='%'+text(q,150,false,'Pesquisa').replace(/[\\%_]/g,'\\$&')+'%';
 return {rows:(await db.query(`SELECT e.equipment_id::text id,concat_ws(' · ',e.equipment_id,e.name,NULLIF(e.model,''),NULLIF(e.serial,'')) name FROM m8_equipment_catalog e WHERE e.present AND concat_ws(' ',e.equipment_id,e.name,e.model,e.serial) ILIKE $1 AND EXISTS(SELECT 1 FROM web_effective_person_equipment p WHERE p.equipment_id=e.equipment_id AND p.present AND (p.person_id=$2 OR p.customer_key=$3)) ORDER BY e.equipment_id LIMIT 31 OFFSET $4`,[search,customerId,leadKey,(page-1)*30])).rows};
}
export async function selectedOpportunityEquipment(db:any,id:unknown,customer:number|null,lead:string|null){
 if(id==null||id==='')return {equipmentId:'',equipmentName:''};
 const equipment=positive(id);
 const row=(await db.query(`SELECT e.equipment_id::text id,concat_ws(' · ',e.equipment_id,e.name,NULLIF(e.model,''),NULLIF(e.serial,'')) name FROM m8_equipment_catalog e WHERE e.equipment_id=$1 AND e.present AND EXISTS(SELECT 1 FROM web_effective_person_equipment p WHERE p.equipment_id=e.equipment_id AND p.present AND (p.person_id=$2 OR p.customer_key=$3))`,[equipment,customer,lead?'lead:'+lead:null])).rows[0];
 if(!row)throw new CrmError('Selecione um equipamento vinculado ao cliente ou lead da oportunidade.');
 return {equipmentId:row.id,equipmentName:row.name};
}
