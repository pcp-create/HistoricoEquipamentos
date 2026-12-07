import 'server-only';
import {createHash} from 'node:crypto';
import {database} from '../db';
import {addressIdentity,chooseLocality,localityText,validPoint} from '../service-scheduling/map-model';
import type {Detail} from './model';
import {salesOrderMapKey} from './map-model';

/** Uses the same address selection and invalidation rules as the scheduling map. */
export async function salesMapLocations(details:Detail[],db:any=database()){
 const keys=[...new Map(details.filter(r=>r.kind.startsWith('sales')).map(r=>[salesOrderMapKey(r),{company:Number(r.fields?.sourceCompany||r.company),id:String(r.id)}])).values()];
 if(!keys.length)return [];
 const orders=(await db.query(`SELECT o.company_id,o.id_m8::text id,o.cliente_id::text person_id,o.endereco_entrega_id::text delivery_id,c.address_id::text choice_id
 FROM jsonb_to_recordset($1::jsonb) k(company integer,id text)
 JOIN m8_ordens_servico o ON o.company_id=k.company AND o.id_m8=k.id::bigint
 LEFT JOIN LATERAL (SELECT mc.address_id FROM web_service_schedules s JOIN web_schedule_map_choices mc ON mc.schedule_id=s.id AND mc.person_id=o.cliente_id WHERE s.company_id=o.company_id AND s.order_id=o.id_m8 AND s.active ORDER BY s.id DESC LIMIT 1) c ON true`,[JSON.stringify(keys)])).rows;
 const addresses=(await db.query(`SELECT l.person_id::text,l.address_id::text,l.address_type,l.street,l.number,l.letter,l.complement,l.district,l.city,l.state,l.postal_code,l.country,p.address_hash,p.latitude,p.longitude,p.precision
 FROM m8_customer_localities l LEFT JOIN web_customer_map_points p ON p.person_id=l.person_id AND p.address_id=l.address_id WHERE l.company_id=1 AND l.present AND l.person_id=ANY($1::bigint[])`,[[...new Set(orders.map((o:any)=>o.person_id).filter(Boolean))]])).rows;
 return orders.map((o:any)=>{
  const selected=chooseLocality(addresses.filter((a:any)=>a.person_id===o.person_id),o.delivery_id,o.choice_id),a=selected.address as any;
  const valid=!!a&&a.address_hash===createHash('sha256').update(addressIdentity(a)).digest('hex')&&validPoint(a.latitude,a.longitude);
  return {key:`${o.company_id}:${o.id}`,latitude:valid?a.latitude:null,longitude:valid?a.longitude:null,address:a?localityText(a):'',precision:valid?a.precision:null,reason:valid?selected.reason:a?'Endereço sem localização válida':selected.reason};
 });
}
