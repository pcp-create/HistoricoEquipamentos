import {requireUser,sameOrigin,Unauthorized,Forbidden} from '@/lib/auth';
import {readEquipmentEdit,saveEquipmentEdit} from '@/lib/equipment/edit';
import {EquipmentEditError} from '@/lib/equipment/edit-model';
import {database} from '@/lib/db';
import {equipmentCustomerOptions} from '@/lib/equipment/customer-transfer';
import {M8RequestError} from '@/lib/service-orders/m8';
export const runtime='nodejs';
export const maxDuration=90;
const json=(data:unknown,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'private, no-store'}});
function failure(e:unknown){if(e instanceof Unauthorized)return json({error:'Entre novamente para continuar.'},401);if(e instanceof Forbidden)return json({error:'Acesso não permitido.'},403);if(e instanceof EquipmentEditError)return json({error:e.message},e.status);if(e instanceof M8RequestError)return json({error:e.message,uncertain:e.uncertain},e.uncertain?503:400);console.error('EQUIPMENT_EDIT_FAILED');return json({error:'Não foi possível confirmar os dados. Reabra o cadastro para conferir antes de tentar novamente.'},503);}
export async function GET(req:Request){try{await requireUser();const params=new URL(req.url).searchParams;if(params.get('search')==='customers')return json(await equipmentCustomerOptions(database(),(params.get('q')||'').slice(0,200),Math.max(1,Math.min(10000,Number.parseInt(params.get('page')||'1',10)||1))));return json(await readEquipmentEdit(params.get('id')));}catch(e){return failure(e);}}
export async function PATCH(req:Request){if(!sameOrigin(req))return json({error:'Origem inválida.'},403);try{const user=await requireUser(),text=await req.text();if(text.length>16000)return json({error:'Dados excedem o limite.'},413);let raw;try{raw=JSON.parse(text);}catch{throw new EquipmentEditError('Dados inválidos.');}return json(await saveEquipmentEdit(raw,user.email));}catch(e){return failure(e);}}
