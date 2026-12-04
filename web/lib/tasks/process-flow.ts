/** Pure workflow presentation: navigation never mutates the business state. */
export const processLabels:Record<string,string>={prospecting:'Prospecção',qualification:'Qualificação',proposal:'Proposta',creating:'Em criação',in_review:'Em revisão',reviewed:'Aguardando envio',sent:'Enviado ao cliente',negotiation:'Em negociação',financial:'Aprovação financeira',closed:'Encerrada',order:'Pedido de Venda',won:'Ganha',converting:'Erro de Integração',not_selected:'Outra proposta ganha',lost:'Perdida',cancelled:'Cancelada',execution:'Em execução',review:'Em revisão técnica',reviewed_operation:'Operação revisada',internal:'Liberado para baixa interna',billing:'Liberado para faturamento',scheduled:'Visita agendada',completed:'Concluída'};
export function commercialSource(source:string){
 const opportunity=/^manual:crm-(?:opportunity|visit):([0-9a-f-]{36})$/i.exec(source||'');
 const proposal=/^manual:crm-(?:review|price):([0-9a-f-]{36}):/i.exec(source||'');
 return {opportunityId:opportunity?.[1],proposalId:proposal?.[1]};
}
export function processActions(stage:string,kind:'opportunity'|'proposal'){
 if(['cancelled','lost','not_selected','won','closed'].includes(stage))return ['Consultar processo'];
 if(kind==='opportunity')return ['Continuar oportunidade','Proposta'];
 if(stage==='creating')return ['Editar proposta / solicitar revisão'];
 if(stage==='in_review')return ['Revisar proposta'];
 if(stage==='reviewed')return ['Enviar ao cliente','Confirmar Pedido de Venda'];
 if(['sent','negotiation'].includes(stage))return ['Acompanhar envio / negociação','Confirmar Pedido de Venda'];
 if(stage==='converting')return ['Conferir integração com o M8'];
 if(stage==='order')return ['Consultar pedido / concluir geração da OS'];
 return ['Continuar no CRM'];
}

export function nativeProcess(task:any){
 if(task.source_key?.startsWith('manual:schedule-operation:'))return {kind:'operation',id:task.source_key.split(':')[2],title:`OS-${task.order_number||task.order_id||''} · Operação`,stage:task.source_status,href:'/programacao?OS='+encodeURIComponent(task.order_number||task.order_id||'')};
 if(/^(?:manual:)?visit:/.test(task.source_key||''))return {kind:'visit',id:task.source_key.split(':').at(-1),title:'Visita comercial',stage:task.source_status,href:'/visitas'};
 return null;
}

export function commercialStageName(name:string){
 const key=(name||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toLowerCase();
 return ['proposta','orcamento','enviado ao cliente','aguardando envio','pedido de venda','fechar pedido de venda'].includes(key);
}
