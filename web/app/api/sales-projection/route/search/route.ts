import {requireUser,sameOrigin,Unauthorized,Forbidden} from '@/lib/auth';
export const runtime='nodejs';
export async function POST(request:Request){
 const json=(body:unknown,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'private, no-store'}});
 if(!sameOrigin(request))return json({error:'Origem inválida.'},403);
 try{
  await requireUser();
  const raw=await request.text();if(raw.length>1500)return json({error:'Pesquisa muito longa.'},400);
  let input;try{input=JSON.parse(raw);}catch{return json({error:'Pesquisa inválida.'},400);}
  const query=typeof input?.query==='string'?input.query.trim():'';
  if(query.length<3||query.length>300)return json({error:'Digite um endereço com 3 a 300 caracteres.'},400);
  if(!process.env.GEOAPIFY_API_KEY)return json({error:'Busca indisponível. Marque o ponto no mapa.'},503);
  const params=new URLSearchParams({text:query,filter:'countrycode:br',format:'json',lang:'pt',limit:'5',apiKey:process.env.GEOAPIFY_API_KEY});
  const response=await fetch('https://api.geoapify.com/v1/geocode/search?'+params,{signal:AbortSignal.timeout(10000),cache:'no-store'});
  if(!response.ok)throw Error();
  const body=await response.json();
  return json({results:(body.results||[]).filter((r:{lat:number;lon:number})=>Number.isFinite(r.lat)&&Math.abs(r.lat)<=85&&Number.isFinite(r.lon)&&Math.abs(r.lon)<=180).map((r:{formatted:string;lat:number;lon:number;result_type:string})=>({label:String(r.formatted).slice(0,400),latitude:r.lat,longitude:r.lon,precision:['building','amenity'].includes(r.result_type)?'address':r.result_type}))});
 }catch(e){return json({error:e instanceof Unauthorized?'Sessão expirada.':e instanceof Forbidden?'Acesso não permitido.':'Não foi possível buscar o endereço. Tente novamente ou marque no mapa.'},e instanceof Unauthorized?401:e instanceof Forbidden?403:503);}
}
