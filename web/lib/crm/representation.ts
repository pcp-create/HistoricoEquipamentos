import {CrmError,text} from './model';
export const representationSuppliers=[{id:'21662',name:'METALPLAN EQUIPAMENTOS LTDA'},{id:'21695',name:'ELGI COMPRESSORES DO BRASIL IMP. EXP.L'}];
export function representationDetails(raw:any,typeCode:string){
 if(typeCode!=='VEQ')return null;
 if(!raw||raw.mode==='direct')return {mode:'direct'};
 if(raw.mode!=='representation')throw new CrmError('Selecione Representação ou Venda direta.');
 const supplier=representationSuppliers.find(s=>s.id===String(raw.supplierId));
 if(!supplier)throw new CrmError('Selecione o fornecedor da representação.');
 const money=(v:unknown,label:string)=>{const value=text(v??'',20,true,label);if(!/^\d{1,10}(\.\d{1,2})?$/.test(value))throw new CrmError(label+': informe um valor válido.');return Math.round(Number(value)*100);};
 const saleCents=money(raw.saleValue,'Valor de venda do equipamento'),discountCents=money(raw.discountValue||'0','Desconto');
 if(saleCents<=0||discountCents>saleCents)throw new CrmError('Informe uma venda maior que zero e um desconto que não ultrapasse o valor da venda.');
 const deliveryDate=text(raw.deliveryDate??'',10,true,'Data prevista de entrega do equipamento');
 if(!/^\d{4}-\d{2}-\d{2}$/.test(deliveryDate)||!Number.isFinite(Date.parse(deliveryDate))||new Date(deliveryDate).toISOString().slice(0,10)!==deliveryDate)throw new CrmError('Data prevista de entrega do equipamento inválida.');
 return {mode:'representation',supplierId:supplier.id,supplierName:supplier.name,saleValue:(saleCents/100).toFixed(2),discountValue:(discountCents/100).toFixed(2),netValue:((saleCents-discountCents)/100).toFixed(2),deliveryDate,commissionValue:null,commissionStatus:'pending_rule'};
}
