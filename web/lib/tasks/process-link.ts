import {crmOpportunityPath,crmReviewProposalPath} from './crm-review-link';
type Process={kind:string;id:string;href?:string;title?:string;stage?:string};
export function taskProcessLinks(task:{redacted?:boolean;source_key?:string;order_id?:string|number;order_number?:string;processes?:Process[];linked_proposals?:{id:string;title?:string}[]}) {
 if(task.redacted)return [];
 const processes=task.processes||[];
 const orders=processes.filter(p=>p.kind==='order'&&p.href);
 if(orders.length)return orders.map(p=>({href:p.href!,title:p.title||'Ordem de Serviço'}));
 if(task.order_id&&!processes.some(p=>p.kind==='opportunity'||p.kind==='proposal'))return [{href:'/programacao?OS='+encodeURIComponent(task.order_number||task.order_id),title:'Ordem de Serviço'}];
 const proposalPath=crmReviewProposalPath(task.source_key);
 const proposals=processes.filter(p=>p.kind==='proposal'&&p.href);
 const active=proposals.filter(p=>!['cancelled','lost','not_selected'].includes(p.stage||''));
 const proposal=(active.length?active:proposals).at(-1);
 if(proposalPath)return [{href:proposalPath,title:'Proposta'}];
 if(proposal)return [{href:proposal.href!,title:proposal.title||'Proposta'}];
 const linked=task.linked_proposals?.at(-1);
 if(linked)return [{href:'/crm/propostas/'+linked.id,title:linked.title||'Proposta'}];
 const opportunity=processes.find(p=>p.kind==='opportunity'&&p.href);
 const opportunityPath=opportunity?.href||crmOpportunityPath(task.source_key);
 if(opportunityPath)return [{href:opportunityPath,title:opportunity?.title||'Oportunidade'}];
 const visit=processes.find(p=>p.kind==='visit');
 const visitId=visit?.id||/^(?:manual:)?visit:(.+)$/.exec(task.source_key||'')?.[1];
 if(visitId)return [{href:'/visitas?visit='+encodeURIComponent(visitId),title:'Visita'}];
 const operation=processes.find(p=>p.kind==='operation'&&p.href);
 return operation?[{href:operation.href!,title:operation.title||'Operação'}]:[];
}
