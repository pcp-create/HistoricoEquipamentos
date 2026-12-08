import 'server-only';
import {randomUUID} from 'node:crypto';
import {database} from '../db';
import {AdminInputError} from '../admin-store';
import {MAX_ROUTE_STOPS,routeVehicle} from './routing';
export function routeDocument(body:any){
 if(typeof body?.name!=='string'||!body.name.trim()||body.name.trim().length>100||typeof body.roundTrip!=='boolean'||!Array.isArray(body.stops)||body.stops.length<2||body.stops.length>MAX_ROUTE_STOPS)throw new AdminInputError('Informe um nome e de 2 a 10 paradas.');
 let vehicle;try{vehicle=routeVehicle(body.vehicle);}catch{throw new AdminInputError('Selecione Carro ou Caminhão.');}
 const stops=body.stops.map((s:any)=>{
  if(!s||typeof s.key!=='string'||!s.key||s.key.length>120||typeof s.label!=='string'||!s.label.trim()||s.label.length>400||typeof s.latitude!=='number'||!Number.isFinite(s.latitude)||Math.abs(s.latitude)>85||typeof s.longitude!=='number'||!Number.isFinite(s.longitude)||Math.abs(s.longitude)>180)throw new AdminInputError('Uma das paradas é inválida.');
  const text=(v:unknown,max:number)=>typeof v==='string'?v.slice(0,max):'';
  return {key:s.key,label:s.label,customer:text(s.customer,400),address:text(s.address,500),precision:text(s.precision,40),latitude:s.latitude,longitude:s.longitude,reason:'',custom:true};
 });
 if(new Set(stops.map((s:any)=>s.key)).size!==stops.length)throw new AdminInputError('Existem paradas duplicadas.');
 return {name:body.name.trim(),document:{stops,roundTrip:body.roundTrip,vehicle}};
}
export async function savedRoutes(actor:string,db:any=database()){
 return (await db.query('SELECT id,name,document,version,updated_at,owner_email AS creator,owner_email=$1 AS "canEdit" FROM web_sales_saved_routes ORDER BY updated_at DESC,id',[actor])).rows;
}
export async function saveRoute(body:any,actor:string,db:any=database()){
 const data=routeDocument(body);
 if(body.id!==undefined&&(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(body.id)||!Number.isInteger(body.version)||body.version<1))throw new AdminInputError('Rota inválida.');
 const c=await db.connect();
 try{
  await c.query('BEGIN READ WRITE');
  const result=body.id?await c.query('UPDATE web_sales_saved_routes SET name=$4,document=$5,version=version+1,updated_at=now() WHERE id=$1 AND owner_email=$2 AND version=$3 RETURNING id,name,document,version,updated_at',[body.id,actor,body.version,data.name,JSON.stringify(data.document)]):await c.query('INSERT INTO web_sales_saved_routes(id,owner_email,name,document) VALUES($1,$2,$3,$4) RETURNING id,name,document,version,updated_at',[randomUUID(),actor,data.name,JSON.stringify(data.document)]);
  if(!result.rows.length)throw new AdminInputError('A rota foi alterada ou não está disponível. Reabra a rota antes de salvar.');
  await c.query('COMMIT');return {...result.rows[0],creator:actor,canEdit:true};
 }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
}
