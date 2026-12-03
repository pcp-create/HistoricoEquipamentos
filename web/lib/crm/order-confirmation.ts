import {CrmError,text,uuid} from './model';
export function orderConfirmation(raw:any,payment:string){
 if(!raw || raw.paymentConfirmed!==true)throw new CrmError('Confirme a condição de pagamento antes de gerar a OS.');
 if(!payment || String(raw.payment)!==String(payment))throw new CrmError('A condição de pagamento foi alterada. Reabra a confirmação do pedido.');
 const approver=text(raw.approver,160);
 if(!approver)throw new CrmError('Informe o nome de quem aprovou o pedido.');
 return {payment:String(payment),paymentConfirmed:true,approver,notes:text(raw.notes??'',2000),purchaseOrder:text(raw.purchaseOrder??'',200,false,'Pedido de Compras'),purchaseAttachmentId:raw.purchaseAttachmentId?uuid(raw.purchaseAttachmentId):''};
}

// Sent revisions/PDFs remain immutable; the current proposal reflects payment agreed at order confirmation.
export function currentProposalDocument(current:any,snapshot?:any){
 return snapshot?{...snapshot,payment:current.payment,commercial:{...snapshot.commercial,paymentName:current.commercial?.paymentName||''}}:current;
}

export function confirmationInternalNotes(header:string,confirmation:ReturnType<typeof orderConfirmation>,actorName:string,at:Date,paymentName:string){
 return [header,`Pedido confirmado por: ${actorName} — ${at.toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'})} (Brasília)
Pedido aprovado por: ${confirmation.approver}
Condição de pagamento confirmada: ${paymentName}${confirmation.purchaseOrder ? '\nPedido de Compras: '+confirmation.purchaseOrder : ''}${confirmation.notes ? '\nObservações adicionais do pedido: '+confirmation.notes : ''}`].filter(Boolean).join('\n\n');
}
