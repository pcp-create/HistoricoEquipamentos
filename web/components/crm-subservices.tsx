"use client";
import {useState} from 'react';
import {Plus,Trash2} from 'lucide-react';
import QuoteCatalogPicker from './quote-catalog-picker';
import type {OrderItem} from '@/lib/service-orders/model';
import {quoteItemIdentity,type QuoteItem} from '@/lib/quotes/types';
import {withCompositionCost} from '@/lib/crm/product-cost-model';

export default function CrmSubservices({item,disabled,customer,equipment,onChange}:{item:OrderItem;disabled:boolean;customer:string;equipment:string;onChange:(item:OrderItem)=>void}){
 const [catalog,setCatalog]=useState(false);
 const children=item.subservices||[];
 function update(next:OrderItem[]){if(!disabled)onChange(next.length?withCompositionCost({...item,subservices:next}):{...item,subservices:[],unitCost:'',unitCostReason:'missing'});}
 function add(value:QuoteItem){
  if(disabled||children.length>=100||value.code===item.code||children.some(child=>child.code===value.code))return;
  update([...children,{kind:'service',code:value.code,name:value.name,quantity:'1',price:'0',unitCost:'',quote:{...value,quantity:'1',price:'0',selected:true}}]);
 }
 return <details className="crm-item-section crm-subproducts"><summary>Subserviços ({children.length})</summary><div className="crm-subproducts-content">
  <p>Serviços internos para uma unidade do serviço principal. Somente o serviço principal aparece na proposta enviada ao cliente.</p>
  <button type="button" className="button" disabled={disabled||children.length>=100} onClick={()=>setCatalog(true)}><Plus size={16}/> Adicionar subserviço</button>
  {children.map(child=><div className="crm-subproduct-row" key={child.code}>
   <div><strong>{child.name}</strong><small>Cód. {child.code} · {child.quote?.unit||'Unidade não informada'}</small></div>
   <label>Quantidade por serviço<input aria-label={`Quantidade por serviço: ${child.name}`} type="number" inputMode="decimal" min="0.001" step="0.001" disabled={disabled} value={child.quantity} onChange={e=>update(children.map(row=>row===child?{...row,quantity:e.target.value}:row))}/></label>
   <label>Custo unitário (R$) *<input aria-label={`Custo unitário do subserviço: ${child.name}`} type="number" inputMode="decimal" min="0" step="0.01" disabled={disabled} value={child.unitCost||''} onChange={e=>update(children.map(row=>row===child?{...row,unitCost:e.target.value}:row))}/></label>
   <div><small>Quantidade total na OS de baixa</small><strong>{Number.isFinite(Number(child.quantity)*Number(item.quantity))?(Number(child.quantity)*Number(item.quantity)).toLocaleString('pt-BR'):'—'}</strong></div>
   <button type="button" className="button" aria-label={`Remover subserviço: ${child.name}`} disabled={disabled} onClick={()=>update(children.filter(row=>row!==child))}><Trash2 size={16}/></button>
  </div>)}
  {children.length>0&&<p><strong>Custo de uma unidade do serviço principal: {item.unitCost?Number(item.unitCost).toLocaleString('pt-BR',{style:'currency',currency:'BRL'}):'Não informado'}</strong></p>}
  {catalog&&!disabled&&<QuoteCatalogPicker kind="service" historyContext={{customer,equipment}} existing={new Set([`service:${item.code}`,...children.map(child=>quoteItemIdentity({...child.quote,kind:child.kind,code:child.code,key:child.quote?.key||child.code} as QuoteItem))])} onAdd={add} onClose={()=>setCatalog(false)}/>}
 </div></details>;
}
