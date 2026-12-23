// Search display values in SQL before pagination, using the same rows as the list.
const statusLabels:Record<string,string>={open:'Aberta',pending:'Pendente',creating:'Em criação',in_review:'Em revisão',reviewed:'Aguardando Envio',sent:'Enviado ao Cliente',negotiation:'Em Negociação',financial:'Aprovação Financeira',order:'Pedido de Venda',won:'Pedido de Venda',converting:'Criando OS',not_selected:'Outra proposta ganha',lost:'Perdida',cancelled:'Cancelada',complete:'OS criada',preparing:'Preparando',ready:'Pronta para envio',partial:'Envio parcial',sending:'Enviando',uncertain:'Conferência no M8 necessária',rejected:'Envio recusado',validation_failed:'Dados precisam de correção'};
const labels=(field:string,values:Record<string,string>)=>`CASE ${field} ${Object.entries(values).map(([key,label])=>`WHEN '${key}' THEN '${label}'`).join(' ')} ELSE ${field} END`;
const money=(field:string)=>`'R$ '||translate(to_char(${field},'FM999,999,999,990.00'),',.','.,')`;
export function crmListSearchSql(kind:string){
 const common=['title','customer_name'];
 const columns=kind==='opportunities'?[
  'number',"'OP-'||number",'customer_city','customer_state','owner_name','seller_name','type_name',
  `CASE WHEN order_count>0 THEN 'Ganha' WHEN status<>'open' THEN ${labels('status',statusLabels)} ELSE ${labels("COALESCE(commercial->>'stage','prospecting')",{prospecting:'Prospecção',qualification:'Qualificação',proposal:'Proposta',negotiation:'Negociação',financial:'Aprovação financeira',closed:'Encerrada'})} END`,
  "commercial->>'closeDate'","to_char(NULLIF(commercial->>'closeDate','')::date,'DD/MM/YYYY')",
  "COALESCE(effective_amount,NULLIF(commercial->>'amount','')::numeric)",money("COALESCE(effective_amount,NULLIF(commercial->>'amount','')::numeric)"),"CASE WHEN order_count>0 THEN '100%' ELSE (commercial->>'probability')||'%' END",
  "proposal_count||' propostas'","order_count||' OSs'"
 ]:kind==='proposals'?[
  'number',"COALESCE(proposal_code,'PROP-'||number)",'equipment_name','seller_name','creator_name','type_name','opportunity_number',"'OP-'||opportunity_number",'order_id',"'OS-'||order_id",labels('status',statusLabels),'total_cents/100.0',money('total_cents/100.0'),"to_char(updated_at AT TIME ZONE 'America/Sao_Paulo','DD/MM/YYYY HH24:MI:SS')"
 ]:[
  'order_id',"'OS-'||order_id",'customer_trade_name','customer_document',"regexp_replace(customer_document,'[^0-9]','','g')", "regexp_replace(regexp_replace(customer_document,'[^0-9]','','g'),'^(..)(...)(...)(....)(..)$','\\1.\\2.\\3/\\4-\\5')",
  "CASE company_id WHEN 1 THEN 'RJ Industria' WHEN 2 THEN 'Serrana' WHEN 27404 THEN 'Criciúma (Antigo pra histórico)' WHEN 29164 THEN 'Criciúma Filial' WHEN 29165 THEN 'Oeste' ELSE company_id::text END",
  'proposal_number',"COALESCE(proposal_code,'PROP-'||proposal_number)",'opportunity_number',"'OP-'||opportunity_number",labels('status',statusLabels),"to_char(updated_at AT TIME ZONE 'America/Sao_Paulo','DD/MM/YYYY HH24:MI:SS')"
 ];
 const fold=(sql:string)=>`translate(lower(${sql}),'áàâãäéèêëíìîïóòôõöúùûüç','aaaaaeeeeiiiiooooouuuuc')`;
 return `${fold(`concat_ws(' ',${[...common,...columns].join(',')})`)} ILIKE ${fold('$1')} ESCAPE '\\'`;
}
