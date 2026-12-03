import {crmSellerScope,assertCrmVisibility} from '@/lib/crm/visibility';
import { crmProposalFilename } from "@/lib/crm/proposal-filename-store";
import { proposalPdfDisposition } from "@/lib/crm/proposal-filename";
import {hydratePdfProductTaxes} from '@/lib/crm/product-taxes';
import {requireUser,Unauthorized,Forbidden} from '@/lib/auth';
import {getProposal} from '@/lib/crm/store';
import {proposalPdf} from '@/lib/crm/pdf';
import {CrmError} from '@/lib/crm/model';
import {database} from '@/lib/db';
export const runtime='nodejs';
export const maxDuration=120;
export async function GET(request:Request){
 try{
  const user=await requireUser();const params=new URL(request.url).searchParams,includeTaxes=params.get('taxes')!=='0';await assertCrmVisibility('proposal',params.get('id')||'',await crmSellerScope(user.email));const proposal=await getProposal(params.get('id')||'');
  const db=database(),draft=proposal.document;
  const requestedRevision=params.get('revision');
  if(requestedRevision!==null&&!/^\d{1,9}$/.test(requestedRevision))throw new CrmError('Revisão inválida.');
  if(requestedRevision!==null||proposal.workflow?.state==='sent'){
   const sent=(await db.query('SELECT pdf,revision,document,names FROM crm_proposal_sent_revisions WHERE proposal_id=$1 AND revision=$2',[proposal.id,requestedRevision??proposal.workflow.revision])).rows[0];
   if(!sent)throw new CrmError('A versão enviada não está disponível.');
   return new Response(new Uint8Array(sent.pdf),{headers:{'Content-Type':'application/pdf','Content-Disposition':proposalPdfDisposition(await crmProposalFilename({...proposal,document:sent.document,names:sent.names})),'Cache-Control':'private, no-store'}});
  }
  const [client,equipment]=await Promise.all([proposal.lead_id?db.query("SELECT name,jsonb_build_object('municipioNome',city,'ufSigla',uf) payload FROM web_sales_leads WHERE id=$1",[proposal.lead_id]):db.query('SELECT document,payload FROM m8_customer_directory WHERE person_id=$1 AND company_id=$2 LIMIT 1',[draft.customer||null,draft.company]),draft.equipment?db.query('SELECT name,model,serial FROM m8_equipment_catalog WHERE equipment_id=$1',[draft.equipment]):Promise.resolve({rows:[]})]);
  proposal.document=includeTaxes?await hydratePdfProductTaxes(draft):draft;
  const codes=[...new Set(draft.items.filter((item:any)=>item.kind==='material').map((item:any)=>item.code))];
  const products=codes.length?(await db.query("SELECT product_id::text code,NULLIF(trim(payload->>'ncm'),'') ncm FROM m8_product_catalog WHERE company_id=$1 AND product_id=ANY($2::bigint[])",[draft.company,codes])).rows:[];
  const ncms=Object.fromEntries(products.map((product:any)=>[product.code,product.ncm]));
  const bytes=await proposalPdf(proposal,client.rows[0]||{},equipment.rows[0]||{},ncms,{includeTaxes});
  return new Response(Buffer.from(bytes),{headers:{'Content-Type':'application/pdf','Content-Disposition':proposalPdfDisposition(await crmProposalFilename(proposal)),'Cache-Control':'private, no-store'}});
 }catch(e){return Response.json({error:e instanceof Unauthorized?'Sessão expirada.':e instanceof Forbidden?'Acesso não permitido.':e instanceof CrmError?e.message:'Não foi possível gerar o PDF da proposta.'},{status:e instanceof Unauthorized?401:e instanceof Forbidden?403:e instanceof CrmError?400:503});}
}
