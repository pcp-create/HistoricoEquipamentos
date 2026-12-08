import {requireUser,sameOrigin,Unauthorized,Forbidden} from '@/lib/auth';
import {AdminInputError} from '@/lib/admin-store';
import {savedRoutes,saveRoute} from '@/lib/sales-projection/saved-routes';
export const runtime='nodejs';
const json=(body:unknown,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'private, no-store'}});
function failure(e:unknown){return json({error:e instanceof AdminInputError?e.message:e instanceof Unauthorized?'Sessão expirada.':e instanceof Forbidden?'Acesso não permitido.':'Não foi possível acessar as rotas salvas. Tente novamente.'},e instanceof AdminInputError?400:e instanceof Unauthorized?401:e instanceof Forbidden?403:503);}
export async function GET(){try{const user=await requireUser();return json({routes:await savedRoutes(user.email)});}catch(e){return failure(e);}}
export async function POST(request:Request){
 if(!sameOrigin(request))return json({error:'Origem inválida.'},403);
 try{const user=await requireUser();const raw=await request.text();if(raw.length>25000)return json({error:'Rota muito longa.'},400);let body;try{body=JSON.parse(raw);}catch{return json({error:'Dados inválidos.'},400);}return json({route:await saveRoute(body,user.email)});}catch(e){return failure(e);}
}
