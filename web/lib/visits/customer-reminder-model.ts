export const defaultCustomerReminder='Olá, {nome_cliente}! Tudo bem?\n\nPassando para lembrar que {quando} nosso consultor técnico {nome_visitante} do Grupo RJ estará passando na empresa de vocês, conforme agendado com {criador_visita}.\nA visita está marcada para {data_visita}, às {hora_visita}.\nSerá um prazer visitá-los! Até {despedida}!';
export type CustomerReminder={enabled:boolean;days:number;message:string};
export function reminderDate(visit:string|Date,days:number){
 const local=new Date(new Date(visit).getTime()-10800000).toISOString().slice(0,10);
 return new Date(new Date(local+'T06:00:00-03:00').getTime()-days*86400000);
}
export function reminderPhone(phone:string){const digits=phone.replace(/\D/g,'');const value=digits.length===10||digits.length===11?'55'+digits:digits;return /^55\d{10,11}$/.test(value)?value:null;}
export function renderCustomerReminder(template:string,values:{customer:string;visitor:string;creator:string;visit:string|Date},now=new Date()){
 const visit=new Date(values.visit),day=(d:Date)=>new Date(d.getTime()-10800000).toISOString().slice(0,10);
 const days=Math.round((Date.parse(day(visit))-Date.parse(day(now)))/86400000);
 const date=visit.toLocaleDateString('pt-BR',{timeZone:'America/Sao_Paulo'});
 const fields:Record<string,string>={nome_cliente:values.customer,nome_visitante:values.visitor,criador_visita:values.creator,data_visita:date,hora_visita:visit.toLocaleTimeString('pt-BR',{timeZone:'America/Sao_Paulo',hour:'2-digit',minute:'2-digit'}),quando:days===0?'hoje':days===1?'amanhã':`em ${days} dias`,despedida:days===0?'mais tarde':days===1?'amanhã':date};
 return template.replace(/\{([^{}]+)\}/g,(all,key)=>fields[key]??all);
}
