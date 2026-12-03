export const defaultCustomerReminder="Olá, *{pessoa_contato}*! Tudo bem? 👋\n\n📅 Passando para lembrar que *{quando}* nosso consultor técnico *{nome_visitante}*, do Grupo RJ, visitará a empresa de vocês, {agendamento}.\n\n🕒 A visita está marcada para *{data_visita}*, às *{hora_visita}*.\n\nSerá um prazer visitá-los! Até {despedida}!\n\n📲 Precisa reagendar? Entre em contato com *{criador_visita}* pelo telefone *{telefone_criador_visita}*.";
export type CustomerReminder={enabled:boolean;days:number;message:string};
export function reminderDate(visit:string|Date,days:number){
 return new Date(new Date(visit).getTime()-days*86400000);
}
export function reminderPhone(phone:string){const digits=phone.replace(/\D/g,'');const value=digits.length===10||digits.length===11?'55'+digits:digits;return /^55\d{10,11}$/.test(value)?value:null;}
export function renderCustomerReminder(template:string,values:{customer:string;visitor:string;creator:string;creatorId?:string;visitorId?:string;creatorPhone?:string;contact?:string;visit:string|Date},now=new Date()){
 const visit=new Date(values.visit),day=(d:Date)=>new Date(d.getTime()-10800000).toISOString().slice(0,10);
 const days=Math.round((Date.parse(day(visit))-Date.parse(day(now)))/86400000);
 const date=visit.toLocaleDateString('pt-BR',{timeZone:'America/Sao_Paulo'});
 const samePerson=!!values.creatorId?.trim()&&!!values.visitorId?.trim()&&values.creatorId.trim().toLowerCase()===values.visitorId.trim().toLowerCase();
 const scheduling=samePerson?'conforme combinado':`conforme agendado com *${values.creator}*`;
 const fields:Record<string,string>={agendamento:scheduling,telefone_criador_visita:values.creatorPhone||'não informado',pessoa_contato:values.contact||'','pessoa de contato':values.contact||'',nome_cliente:values.customer,nome_visitante:values.visitor,criador_visita:values.creator,data_visita:date,hora_visita:visit.toLocaleTimeString('pt-BR',{timeZone:'America/Sao_Paulo',hour:'2-digit',minute:'2-digit'}),quando:days===0?'hoje':days===1?'amanhã':`em ${days} dias`,despedida:days===0?'mais tarde':days===1?'amanhã':date};
 // Keep previously saved standard messages compatible without changing literal names.
 const adapted=samePerson?template.replace(/conforme agendado com (?:\*\{criador_visita\}\*|\{criador_visita\})/g,'conforme combinado'):template;
 return adapted.replace(/\{([^{}]+)\}/g,(all,key)=>fields[key]??all);
}
