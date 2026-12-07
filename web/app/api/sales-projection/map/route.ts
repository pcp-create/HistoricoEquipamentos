import {requireUser,Unauthorized,Forbidden} from '@/lib/auth';
import {salesProjection} from '@/lib/sales-projection/store';
import {salesMapLocations} from '@/lib/sales-projection/map';
export const runtime='nodejs';
export const maxDuration=60;
export async function GET(request:Request){
 try{
  await requireUser();
  const period=new URL(request.url).searchParams.get('period')||'';
  if(!/^20\d{2}-(0[1-9]|1[0-2])$/.test(period))return Response.json({error:'Selecione um mês válido.'},{status:400});
  const projection=await salesProjection(period);
  return Response.json({locations:await salesMapLocations(projection.details)},{headers:{'Cache-Control':'private, no-store'}});
 }catch(e){return Response.json({error:e instanceof Unauthorized?'Sua sessão expirou.':e instanceof Forbidden?'Acesso não permitido.':'Não foi possível carregar as localizações das OSs.'},{status:e instanceof Unauthorized?401:e instanceof Forbidden?403:503});}
}
