import {CrmError} from './model';
const text=(expression:string)=>`translate(lower(nullif((${expression})::text,'')),'áàâãäéèêëíìîïóòôõöúùûüç','aaaaaeeeeiiiiooooouuuuc')`;
const statusLabels:Record<string,string>={open:'Aberta',pending:'Pendente',creating:'Em criação',in_review:'Em revisão',reviewed:'Aguardando Envio',sent:'Enviado ao Cliente',negotiation:'Em Negociação',financial:'Aprovação Financeira',order:'Pedido de Venda',converting:'Erro de Integração',won:'Concretizada',not_selected:'Outra proposta ganha',lost:'Perdida',cancelled:'Cancelada',complete:'OS criada',preparing:'Preparando',ready:'Pronta para envio',partial:'Envio parcial',sending:'Enviando',uncertain:'Conferência no M8 necessária',rejected:'Envio recusado',validation_failed:'Dados precisam de correção'};
const label=(expression:string,labels:Record<string,string>)=>`CASE ${expression} ${Object.entries(labels).map(([key,value])=>`WHEN '${key}' THEN '${value}'`).join(' ')} ELSE ${expression} END`;
const proposal=[text("coalesce(proposal_code,number::text)"),text('customer_name'),text('equipment_name'),text('seller_name'),text('creator_name'),'opportunity_number',text('type_name'),text(label('status',statusLabels)),'total_cents','order_id::numeric','updated_at'];
const columns:Record<string,string[]>={
 proposals:proposal,
 closings:proposal.map((value,index)=>index===5?text('closing_origin'):index===7?text(label('status',{creating:'Em fechamento',in_review:'Em Revisão',reviewed:'Aguardando Envio de fechamento',sent:'Enviado ao Cliente',order:'Fechamento Aprovado',won:'Fechamento Aprovado'})):value),
 opportunities:['number',text('customer_name'),text(label("CASE WHEN order_count>0 THEN 'won' WHEN status<>'open' THEN status ELSE coalesce(commercial->>'stage','prospecting') END",{...statusLabels,won:'Ganha',prospecting:'Prospecção',qualification:'Qualificação',proposal:'Proposta',negotiation:'Negociação',closed:'Encerrada'})),"nullif(commercial->>'closeDate','')::date","coalesce(effective_amount,nullif(commercial->>'amount','')::numeric)","CASE WHEN order_count>0 THEN 100 ELSE coalesce(nullif(commercial->>'probability','')::numeric,0) END",text('owner_name'),text('seller_name'),text('type_name'),'proposal_count'],
 orders:['order_id::numeric',text('customer_name'),text('customer_document'),text(label('company_id::text',{'1':'RJ Industria','2':'Serrana','27404':'Criciúma (Antigo pra histórico)','29164':'Criciúma Filial','29165':'Oeste'})),text('coalesce(proposal_code,proposal_number::text)'),'opportunity_number',text(label('status',statusLabels)),'updated_at'],
 contacts:[text('name'),text('customer_name'),text('job_title'),text('phone'),text('email')],
 customers:[text('name'),text('document'),text("concat_ws(' / ',city,uf)"),text('address'),text('phone'),text('email')],
 leads:[text('name'),text('owner_name'),text("concat_ws(' / ',city,uf)"),text('address'),text('email')],
};
/** Only allowlisted expressions reach SQL; sorting precedes pagination. */
export function crmListOrder(kind:string,column='',direction='asc'){
 if(column==='')return ['customers','leads','contacts'].includes(kind)?'lower(name),id':'created_at DESC,id DESC';
 if(!/^\d+$/.test(column)||!columns[kind]?.[Number(column)]||!['asc','desc'].includes(direction))throw new CrmError('Classificação inválida.');
 return `${columns[kind][Number(column)]} ${direction.toUpperCase()} NULLS LAST,id ASC`;
}
