import {requireUser,sameOrigin,Unauthorized,Forbidden} from '@/lib/auth';
import {salesProjection} from '@/lib/sales-projection/store';
import {salesMapLocations} from '@/lib/sales-projection/map';
import {salesOrderMapKey,type SalesMapLocation} from '@/lib/sales-projection/map-model';
import {validPoint} from '@/lib/service-scheduling/map-model';
import {routeVehicle,validRouteStops,parseRoadRoute,type RouteInputStop} from '@/lib/sales-projection/routing';
export const runtime='nodejs';
export const maxDuration=60;
export async function POST(request:Request){
 const headers={'Cache-Control':'private, no-store'};
 const fail=(error:string,status=400)=>Response.json({error},{status,headers});
 if(!sameOrigin(request))return fail('Origem inválida.',403);
 try{
  await requireUser();
  const raw=await request.text();if(raw.length>4000)return fail('Rota muito longa.');
  let body;try{body=JSON.parse(raw);}catch{return fail('Rota inválida.');}
  if(!body||!/^20\d{2}-(0[1-9]|1[0-2])$/.test(body.period)||!validRouteStops(body.stops)||typeof body.roundTrip!=='boolean')return fail('Selecione de 2 a 10 pontos válidos para montar a rota.');
  let vehicle;try{vehicle=routeVehicle(body.vehicle);}catch{return fail('Selecione Carro ou Caminhão.');}
  if(!process.env.GEOAPIFY_API_KEY)return fail('O serviço de rotas não está configurado.',503);
  const stops:RouteInputStop[]=body.stops;
  const wanted=new Set(stops.flatMap(s=>s.kind==='order'?[s.key]:[]));
  const locations:SalesMapLocation[]=wanted.size?await salesMapLocations((await salesProjection(body.period)).details.filter(r=>wanted.has(salesOrderMapKey(r)))):[];
  const points=stops.map(s=>s.kind==='custom'?s:locations.find(l=>l.key===s.key));
  if(points.some(p=>!p||!validPoint(p.latitude,p.longitude)))return fail('Uma das OSs não possui localização válida. Atualize o mapa.');
  if(body.roundTrip)points.push(points[0]);
  const params=new URLSearchParams({waypoints:points.map(p=>`${p!.latitude},${p!.longitude}`).join('|'),mode:vehicle==='truck'?'truck':'drive',units:'metric',traffic:'approximated',apiKey:process.env.GEOAPIFY_API_KEY});
  const response=await fetch('https://api.geoapify.com/v1/routing?'+params,{cache:'no-store',signal:AbortSignal.timeout(20000)});
  if(!response.ok)return fail('Não foi possível calcular a rota agora. Tente novamente em instantes.',503);
  return Response.json(parseRoadRoute(await response.json(),points.length-1),{headers});
 }catch(e){return fail(e instanceof Unauthorized?'Sua sessão expirou.':e instanceof Forbidden?'Acesso não permitido.':'Não foi possível encontrar um trajeto rodoviário entre estes pontos. Tente novamente ou revise as localizações.',e instanceof Unauthorized?401:e instanceof Forbidden?403:503);}
}
