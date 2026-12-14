import {requireUser,sameOrigin,Unauthorized,Forbidden} from '@/lib/auth';
import {crmSellerScope,assertCrmVisibility} from '@/lib/crm/visibility';
import {internalOrderContext,generateInternalOrder} from '@/lib/crm/internal-order';
import {CrmError,uuid} from '@/lib/crm/model';
import {OrderInputError} from '@/lib/service-orders/model';
export const runtime='nodejs';
export const maxDuration=120;
const json=(value:unknown,status=200)=>Response.json(value,{status,headers:{'Cache-Control':'private, no-store'}});
function failure(e:unknown){return json({error:e instanceof Unauthorized?'Sessão expirada.':e instanceof Forbidden?'Acesso não permitido.':e instanceof CrmError||e instanceof OrderInputError?e.message:'Não foi possível concluir. Consulte o andamento antes de tentar novamente.'},e instanceof Unauthorized?401:e instanceof Forbidden?403:e instanceof CrmError||e instanceof OrderInputError?400:503);}
export async function GET(req:Request){try{const user=await requireUser();const id=uuid(new URL(req.url).searchParams.get('id'));await assertCrmVisibility('proposal',id,await crmSellerScope(user.email));return json(await internalOrderContext(id));}catch(e){return failure(e);}}
export async function POST(req:Request){if(!sameOrigin(req))return json({error:'Origem inválida.'},403);try{const user=await requireUser();const raw=await req.text();if(raw.length>25000)throw new CrmError('Solicitação muito grande.');const body=JSON.parse(raw);const id=uuid(body.id);await assertCrmVisibility('proposal',id,await crmSellerScope(user.email));return json(await generateInternalOrder({...body,id},user.email));}catch(e){return failure(e);}}
