export const closingStages = [
 ['creating','Em fechamento'],['in_review','Em Revisão'],['reviewed','Aguardando Envio de fechamento'],['sent','Enviado ao Cliente'],['order','Fechamento Aprovado'],
] as const;
export function closingStatus(status:string){return closingStages.find(([key])=>key===(status==='won'?'order':status))?.[1]||status;}
/** Shared editor copy follows the document kind; identifiers and API actions stay stable. */
export function closingText(value:string,closing:boolean){
 if(!closing)return value;
 return value.replace(/\bEsta proposta\b/g,'Este fechamento').replace(/\besta proposta\b/g,'este fechamento').replace(/às propostas/g,'aos fechamentos').replace(/das propostas/g,'dos fechamentos').replace(/nas propostas/g,'nos fechamentos').replace(/\bas propostas\b/g,'os fechamentos').replace(/uma proposta/g,'um fechamento').replace(/da proposta/g,'do fechamento').replace(/na proposta/g,'no fechamento').replace(/\ba proposta\b/g,'o fechamento').replace(/A proposta/g,'O fechamento').replace(/Esta proposta/g,'Este fechamento').replace(/Propostas/g,'Fechamentos').replace(/Proposta/g,'Fechamento').replace(/propostas/g,'fechamentos').replace(/proposta/g,'fechamento').replace(/(fechamento (?:está |foi )?)(concluída|encerrada|alterada|enviada|revisada)/g,(_,prefix,word)=>prefix+word.slice(0,-1)+'o');
}
