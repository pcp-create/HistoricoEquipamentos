import {customerProposal} from '@/lib/crm/customer-response';
export const runtime='nodejs';
export async function GET(_req:Request,{params}:{params:Promise<{token:string}>}){
 try{const p=await customerProposal((await params).token);return new Response(new Uint8Array(p.pdf),{headers:{'Content-Type':'application/pdf','Content-Disposition':'inline; filename="proposta.pdf"','Cache-Control':'private, no-store','Referrer-Policy':'no-referrer','X-Robots-Tag':'noindex'}});}catch{return new Response('Proposta indisponível. Solicite o link atualizado ao vendedor.',{status:404});}
}
