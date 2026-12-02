import {respondToProposal} from '@/lib/crm/customer-response';
import {sameOrigin} from '@/lib/auth';
import {CrmError} from '@/lib/crm/model';
export const runtime='nodejs';
export async function POST(req:Request,{params}:{params:Promise<{token:string}>}){
 if(!sameOrigin(req))return Response.json({error:'Origem inválida.'},{status:403});
 try{const raw=await req.text();if(raw.length>300)throw new CrmError('Dados inválidos.');const body=JSON.parse(raw);if(body.action==='accept'&&body.confirmed!==true)throw new CrmError('Confirme que leu e aceita os valores e condições.');return Response.json(await respondToProposal((await params).token,body.action),{headers:{'Cache-Control':'no-store'}});}catch(e){return Response.json({error:e instanceof CrmError?e.message:'Não foi possível registrar sua resposta. Tente novamente.'},{status:400});}
}
