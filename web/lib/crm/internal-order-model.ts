import type {OrderDraft,OrderItem} from '../service-orders/model';
import {CrmError} from './model';
import {activeCompanyIds} from '../company-names';

export function internalOrderItems(document:OrderDraft):OrderItem[]{
 return (document.items||[]).flatMap(parent=>(parent.kind==='service'?parent.subservices||[]:parent.subproducts||[]).map(child=>{
  const quantity=Number(parent.quantity)*Number(child.quantity);
  if(!Number.isFinite(quantity)||quantity<=0||Math.abs(quantity*1000-Math.round(quantity*1000))>0.00001)throw new CrmError('Confira as quantidades dos subitens; são permitidas até três casas decimais.');
  return {kind:parent.kind==='service'?'service':'material',code:child.code,name:child.name,quantity:String(Math.round(quantity*1000)/1000),price:parent.kind==='service'?Number(child.unitCost||0).toFixed(2):child.price,unitCost:child.unitCost,kitSalePrice:child.kitSalePrice,notes:child.notes,internalNotes:child.internalNotes};
 }));
}
export function internalOrderDraft(document:OrderDraft,company:string,notes:string,internalNotes:string):OrderDraft{
 if(!activeCompanyIds.includes(company))throw new CrmError('Selecione a empresa da OS de baixa.');
 const items=internalOrderItems(document);
 if(!items.length)throw new CrmError('A proposta não possui subprodutos ou subserviços.');
 return {...document,company,type:'1',payment:'4',situation:'4',freight:'9',flowStatus:'51',notes,internalNotes,items};
}

/** A missing cost is different from an explicitly recorded zero cost. */
export function withInternalOrderAverageCosts(draft:OrderDraft,costs:{code:string;unitCost:string;costAt?:string|null}[]):OrderDraft{
 return {...draft,items:draft.items.map(item=>{
  if(item.kind==='service')return item;
  const row=costs.find(cost=>cost.code===item.code);
  if(!row||row.unitCost.trim()===''||!Number.isFinite(Number(row.unitCost))||Number(row.unitCost)<0||Number(row.unitCost)>=100000000)throw new CrmError(`Custo médio não informado para o produto ${item.code} na empresa da proposta. Atualize o cadastro antes de gerar a OS de baixa.`);
  return {...item,price:Number(row.unitCost).toFixed(2),unitCost:row.unitCost,unitCostSource:'average' as const,unitCostAt:row.costAt||undefined};
 })};
}

export function internalOrderPrices(draft:OrderDraft,prices:unknown):OrderDraft{
 if(!Array.isArray(prices)||prices.length!==draft.items.length)throw new CrmError('Confira os valores de todos os subprodutos.');
 return {...draft,items:draft.items.map((item,index)=>{
  const value=prices[index];
  if(value?.code!==item.code||typeof value.price!=='string'||!/^\d{1,8}(\.\d{1,2})?$/.test(value.price)||Number(value.price)*Number(item.quantity)>100000000)throw new CrmError(`Informe um valor unitário válido para o produto ${item.code}.`);
  return {...item,price:Number(value.price).toFixed(2)};
 })};
}
