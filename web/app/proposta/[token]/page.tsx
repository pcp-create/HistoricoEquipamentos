import {customerProposal} from '@/lib/crm/customer-response';
import {proposalCode} from '@/lib/crm/proposal-code';
import ProposalCustomerActions from '@/components/proposal-customer-actions';
export const dynamic='force-dynamic';
export const metadata={title:'Proposta comercial · RJ Compressores',referrer:'no-referrer',robots:{index:false,follow:false}};
export default async function Page({params}:{params:Promise<{token:string}>}){
 const {token}=await params;
 try{
  const proposal=await customerProposal(token);
  return <main style={{maxWidth:800,margin:'32px auto',padding:24}}><h1>Proposta {proposalCode(proposal)}</h1><p>{proposal.customer_name}</p><h2>{proposal.title}</h2><p>Revisão {proposal.revision}</p><p><a href={`/proposta/${token}/pdf`} target="_blank" rel="noreferrer">Visualizar proposta completa (PDF)</a></p><ProposalCustomerActions token={token} accepted={proposal.customer_state==='accepted'||proposal.status==='won'} /></main>;
 }catch{return <main style={{padding:32}}><h1>Proposta indisponível</h1><p>Este link expirou ou a proposta foi atualizada. Solicite o link atual ao vendedor.</p></main>;}
}
