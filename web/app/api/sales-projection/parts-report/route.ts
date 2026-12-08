import {requireUser,Unauthorized,Forbidden} from '@/lib/auth';
import {salesProjection} from '@/lib/sales-projection/store';
import {partsReport} from '@/lib/service-scheduling/parts-report-store';
export const runtime='nodejs';
export const maxDuration=60;
export async function POST(request:Request){
 const headers={'Cache-Control':'private, no-store'};
 try{
  const user=await requireUser();
  const body=await request.json();
  if(!/^20\d{2}-(0[1-9]|1[0-2])$/.test(body.period)||!Array.isArray(body.keys)||body.keys.length>10000||body.keys.some((k:unknown)=>typeof k!=='string'))return Response.json({error:'Filtros inválidos.'},{status:400,headers});
  const projection=await salesProjection(body.period),wanted=new Set<string>(body.keys);
  const selected=[...new Map(projection.details.filter(r=>r.kind==='salesPending'&&wanted.has(`${r.fields?.sourceCompany||r.company}:${r.id}`)).map(r=>[`${r.fields?.sourceCompany||r.company}:${r.id}`,{company:Number(r.fields?.sourceCompany||r.company),id:String(r.id)}])).values()];
  return Response.json(await partsReport(user.email,selected),{headers});
 }catch(e){const status=e instanceof Unauthorized?401:e instanceof Forbidden?403:503;return Response.json({error:status===401?'Sessão expirada.':status===403?'Acesso não permitido.':'Não foi possível consultar materiais, estoque e compras. Tente novamente.'},{status,headers});}
}
