import 'server-only';
import {createHash} from 'node:crypto';
import {database} from '../db';
import {m8Session,M8RequestError} from '../service-orders/m8';
import {equipmentEditChanges,equipmentEditFields,equipmentEditId,EquipmentEditError,equipmentOwnership} from './edit-model';
import {equipmentEditCustomers,pendingEquipmentTransfer,prepareEquipmentTransfer,continueEquipmentTransfer} from './customer-transfer';
import {normalizedEquipmentSerial} from './serial';
import {currentFleetLocation,productLocations,saveProductLocation,fleetLocations,type FleetLocation} from './location';

async function snapshot(db:any,api:Awaited<ReturnType<typeof m8Session>>,id:string){
 const local=(await db.query('SELECT * FROM m8_equipment_catalog WHERE equipment_id=$1 AND present',[id])).rows[0];
 if(!local)throw new EquipmentEditError('Equipamento não encontrado.',404);
 const rows=await api('/v1/estoque/equipamento?'+new URLSearchParams({Id:id,Page:'1',PageSize:'1'}));
 const remote=Array.isArray(rows)?rows.find(r=>String(r.id)===id):null;
 if(!remote)throw new EquipmentEditError('O M8 não confirmou o equipamento. Atualize o cadastro antes de editar.',409);
 const products=await api('/v1/estoque/produto?'+new URLSearchParams({Id:id,Page:'1',PageSize:'1'}));
 const product=Array.isArray(products)?products.find(r=>String(r.id)===id):null;
 const settings=(await db.query('SELECT document,version FROM web_equipment_settings WHERE equipment_id=$1',[id])).rows[0]||null;
 const ownership=equipmentOwnership({...local.payload,...remote},settings?.document);
 const locations=ownership==='own'?await productLocations(api,id):[];
 const location=currentFleetLocation(locations);
 const values:Record<string,string>={};
 for(const field of equipmentEditFields)values[field.key]=String(('productDimension' in field||'productField' in field?product?.[field.key]:remote[field.key])??local.payload?.[field.key]??'');
 values.codigoIdentificacaoInterno=String(product?.codigoIdentificacaoInterno||local.payload?.codigoIdentificacaoInterno||'');
 values.modeloGerador ||= local.model||'';
 values.numeroSerieGerador=String(settings?.document?.serialOverride||remote.numeroSerie||remote.numeroSerieGerador||local.serial||local.payload?.numeroSerieGerador||'');
 const customers=await equipmentEditCustomers(db,id),transfer=await pendingEquipmentTransfer(db,id);
 const version=createHash('sha256').update(JSON.stringify({remote,values,settings,customers,transfer,locations})).digest('hex');
 const unavailableFields=equipmentEditFields.filter(f=>('productDimension' in f||'productField' in f?product?.[f.key]:remote[f.key])===undefined&&local.payload?.[f.key]===undefined&&!values[f.key]).map(f=>f.key);
 return {local,values,version,unavailableFields,settings,ownership,customers,transfer,locations,location};
}
export async function readEquipmentEdit(id:unknown,db=database(),session=m8Session){const key=equipmentEditId(id),api=await session(1);const data=await snapshot(db,api,key);return {id:key,values:data.values,version:data.version,unavailableFields:data.unavailableFields,ownership:data.ownership,customers:data.customers,transfer:data.transfer?.document||null,location:data.location.name};}
export async function saveEquipmentEdit(raw:any,actor:string,db=database(),session=m8Session){
 const id=equipmentEditId(raw?.id);
 const ownership=raw?.ownership;
 if(ownership!==undefined&&!['own','customer'].includes(ownership))throw new EquipmentEditError('Selecione equipamento próprio ou de cliente.');
 const changes=(ownership!==undefined||raw?.location!==undefined||raw?.customerChange||raw?.retryCustomerTransfer===true)&&raw?.changes&&typeof raw.changes==='object'&&!Array.isArray(raw.changes)&&Object.keys(raw.changes).length===0?{}:equipmentEditChanges(raw?.changes);
 if(raw?.location!==undefined&&!fleetLocations.includes(raw.location))throw new EquipmentEditError('Selecione uma localização válida para a frota interna.');
 if(typeof raw?.version!=='string'||!/^[a-f0-9]{64}$/.test(raw.version))throw new EquipmentEditError('Reabra a edição para carregar os dados atuais.');
 const api=await session(1),c=await db.connect();let confirmed=false,released=false,committed=false;
 try{
  await c.query('BEGIN READ WRITE');await c.query('SELECT pg_advisory_xact_lock(81014,0)');
  await c.query('SELECT equipment_id FROM m8_equipment_catalog WHERE equipment_id=$1 FOR UPDATE',[id]);
  const before=await snapshot(c,api,id);
  if(before.version!==raw.version)throw new EquipmentEditError('O equipamento foi alterado. Feche e reabra a edição para conferir os dados atuais.',409);
  if(before.transfer&&!raw.retryCustomerTransfer)throw new EquipmentEditError('Conclua a mudança de cliente pendente antes de salvar novas alterações.',409);
  if(raw.retryCustomerTransfer&&(raw.customerChange||Object.keys(changes).length||ownership!==undefined||raw.location!==undefined||!before.transfer))throw new EquipmentEditError('Consulte a mudança pendente sem enviar outras alterações.');
  if(raw.location!==undefined&&ownership!=='own'&&before.ownership!=='own')throw new EquipmentEditError('A localização é reservada a equipamentos de frota interna.');
  if(raw.location!==undefined&&ownership==='customer')throw new EquipmentEditError('Selecione equipamento próprio para alterar a localização.');
  if(raw.customerChange){
   if(before.settings?.document?.inactivation)throw new EquipmentEditError('Reative o equipamento antes de mudar o cliente.');
   await prepareEquipmentTransfer(c,id,raw.customerChange,actor,before.customers);
  }
  const serial=changes.numeroSerieGerador;
  if(serial&&normalizedEquipmentSerial(serial)){
   const duplicate=(await c.query('SELECT equipment_id FROM m8_equipment_catalog WHERE present AND equipment_id<>$1 AND web_equipment_serial_key(serial)=$2 LIMIT 1',[id,normalizedEquipmentSerial(serial)])).rows[0];
   if(duplicate)throw new EquipmentEditError(`Esta série já pertence ao equipamento ${duplicate.equipment_id}.`);
  }
  if('codigoIdentificacaoInterno' in changes&&before.ownership!=='own'&&ownership!=='own')throw new EquipmentEditError('O ID Interno é reservado a equipamentos próprios.');
  const productChanges=Object.fromEntries(Object.entries(changes).filter(([key])=>equipmentEditFields.some(f=>f.key===key&&('productDimension' in f||'productField' in f))).map(([key,value])=>[key,key==='codigoIdentificacaoInterno'?value:Number(value)]));
  const patch=Object.fromEntries(Object.entries(changes).filter(([key])=>!(key in productChanges)).map(([key,value])=>[key,key==='pesoBruto'?Number(value):value]));
  if(Object.keys(productChanges).length){
   const result=await api('/v1/estoque/produto/'+id,productChanges,'PATCH');
   if(String(result?.id)!==id)throw new M8RequestError('O M8 não confirmou as dimensões. Reabra a edição para conferir.',true);
   confirmed=true;
  }
  if(Object.keys(patch).length){
  const result=await api('/v1/estoque/equipamento/'+id,patch,'PATCH');
  if(String(result?.id)!==id)throw new M8RequestError('O M8 não confirmou a alteração. Reabra o cadastro e confira os dados antes de tentar novamente.',true);
  confirmed=true;
  }
  if(raw.location!==undefined&&raw.location!==before.location.name){
   await saveProductLocation(api,id,raw.location as FleetLocation,before.locations);
   confirmed=true;
  }
  const values={...before.values,...changes};
  const equipment={id,name:values.nome,model:values.modeloGerador,serial:values.numeroSerieGerador};
  if(Object.keys(changes).length)await c.query(`UPDATE m8_equipment_catalog SET name=$2,alias=$3,model=$4,models=$5,serial=$6,payload=payload||$7::jsonb,collected_at=clock_timestamp() WHERE equipment_id=$1`,[id,equipment.name,values.apelido,equipment.model,equipment.model?[equipment.model]:[],equipment.serial,JSON.stringify({...changes,...('numeroSerieGerador' in changes?{numeroSerie:equipment.serial}: {})})]);
  if(Object.keys(productChanges).length)await c.query('UPDATE m8_product_catalog SET payload=payload||$2::jsonb WHERE product_id=$1',[id,JSON.stringify(productChanges)]);
  if('nome' in changes)await c.query("UPDATE m8_product_catalog SET name=$2,payload=jsonb_set(payload,'{nome}',to_jsonb($2::text)) WHERE product_id=$1",[id,equipment.name]);
  if((ownership!==undefined&&ownership!==before.ownership)||'numeroSerieGerador' in changes){
   const document={...(before.settings?.document||{}),...(ownership!==undefined?{ownership,fleetOwnership:ownership}:{}),...('numeroSerieGerador' in changes?{serialOverride:equipment.serial}:{})};
   await c.query(`INSERT INTO web_equipment_settings(equipment_id,document,updated_by) VALUES($1,$2,$3) ON CONFLICT(equipment_id) DO UPDATE SET document=$2,updated_by=$3,updated_at=now(),version=web_equipment_settings.version+1`,[id,JSON.stringify(document),actor]);
  }
  await c.query("INSERT INTO web_equipment_events(equipment_id,kind,document,created_by,display_name) VALUES($1,'settings',$2,$3,$3)",[id,JSON.stringify({action:'m8_equipment_edit',before:{...Object.fromEntries(Object.keys(changes).map(k=>[k,before.values[k]])),...(ownership!==undefined?{ownership:before.ownership}:{}),...(raw.location!==undefined?{location:before.location.name}:{})},after:{...changes,...(ownership!==undefined?{ownership}:{}),...(raw.location!==undefined?{location:raw.location}:{})}}),actor]);
  await c.query('COMMIT');committed=true;c.release();released=true;
  return {equipment,...((raw.customerChange||raw.retryCustomerTransfer)?await continueEquipmentTransfer(db,id,session):{})};
 }catch(e){if(!committed)await c.query('ROLLBACK');if(confirmed)throw new EquipmentEditError('Alteração confirmada no M8, mas a atualização local não foi concluída. Atualize a tela e confira o cadastro antes de repetir.',503);throw e;}finally{if(!released)c.release();}
}
