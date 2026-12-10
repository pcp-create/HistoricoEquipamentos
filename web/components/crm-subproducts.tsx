"use client";
import {useState} from 'react';
import {Plus,Trash2} from 'lucide-react';
import QuoteCatalogPicker from './quote-catalog-picker';
import type {OrderItem} from '@/lib/service-orders/model';
import {quoteItemIdentity,type QuoteItem} from '@/lib/quotes/types';
import {withCompositionCost,productCostLabel,compositionSale} from '@/lib/crm/product-cost-model';
const money=(value?:string)=>value!=null&&value!==''&&Number.isFinite(Number(value))&&Number(value)>=0?Number(value).toLocaleString('pt-BR',{style:'currency',currency:'BRL'}):'Não informado';
const costDate=(value?:string)=>{const date=new Date(value||'');return Number.isNaN(date.getTime())?'Não informada':date.toLocaleDateString('pt-BR',{timeZone:'UTC'});};
export default function CrmSubproducts({item,disabled,customer,equipment,onChange}:{item:OrderItem;disabled:boolean;customer:string;equipment:string;onChange:(item:OrderItem)=>void}){
 const [catalog,setCatalog]=useState(false);
 const children=item.subproducts||[];
 const sale=compositionSale(item);
 function update(next:OrderItem[]){
  if(disabled)return;
  // Removing the composition lets the catalogue cost refresh restore the main product's cost.
  onChange(next.length?withCompositionCost({...item,subproducts:next}):{...item,subproducts:[],unitCost:'',unitCostSource:'average',unitCostReason:'missing'});
 }
 function add(value:QuoteItem){
  if(disabled||children.length>=100||value.code===item.code||children.some(child=>child.code===value.code))return;
  update([...children,{kind:'material',code:value.code,name:value.name,quantity:'1',price:'0',quote:{...value,quantity:'1',price:'0',selected:true}}]);
 }
 return <details className="crm-item-section crm-subproducts"><summary>Subprodutos ({children.length})</summary><div className="crm-subproducts-content">
  <p>Materiais internos do kit. Informe a quantidade para uma unidade do produto principal. Na proposta enviada ao cliente aparece somente o item principal.</p>
  <button type="button" className="button" disabled={disabled||children.length>=100} onClick={()=>setCatalog(true)}><Plus size={16}/> Adicionar subproduto</button>
  {children.map(child=><div className="crm-subproduct-row" key={child.code}>
   <div><strong>{child.name}</strong><small>Cód. {child.code} · {child.quote?.unit||'Unidade não informada'}</small><small>Ref. fabricante: {child.manufacturerReference?.trim()||'Não informada'}</small></div>
   <label>Quantidade por kit<input aria-label={`Quantidade por kit: ${child.name}`} type="number" inputMode="decimal" min="0.001" step="0.001" disabled={disabled} value={child.quantity} onChange={e=>update(children.map(row=>row===child?{...row,quantity:e.target.value}:row))}/></label>
   <div><small>Custo médio unitário</small><strong>{money(child.averageUnitCost ?? (child.unitCostSource==='average'?child.unitCost:undefined))}</strong></div>
   <div><small>Custo da última compra</small><strong>{money(child.lastPurchaseCost)}</strong><small>Compra: {costDate(child.lastPurchaseAt)}</small></div>
   <div><small>Custo fornecedor</small><strong>{money(child.supplierCost)}</strong><small>Atualização: {costDate(child.supplierCostAt)}</small></div>
   <div><small>Custo por kit</small><strong>{Number(child.unitCost)>0&&Number(child.quantity)>0?money(String(Number(child.unitCost)*Number(child.quantity))):'Não informado'}</strong><small>Base: {productCostLabel(child.unitCostSource).replace("Custo unitário · ", "").replace("Custo médio unitário", "custo médio")}</small><small>Quantidade total: {(Number(child.quantity)*Number(item.quantity)).toLocaleString('pt-BR')}</small></div>
   <label>Venda unitária (R$)<input aria-label={`Venda unitária: ${child.name}`} type="number" inputMode="decimal" min="0" step="0.01" disabled={disabled} value={child.kitSalePrice??''} placeholder="Opcional" onChange={e=>update(children.map(row=>row===child?{...row,kitSalePrice:e.target.value}:row))}/><small>Venda por kit: {child.kitSalePrice?.trim()?money(String(Number(child.kitSalePrice)*Number(child.quantity))):'Não informada'}</small></label>
   <button type="button" className="button" aria-label={`Remover subproduto: ${child.name}`} disabled={disabled} onClick={()=>update(children.filter(row=>row!==child))}><Trash2 size={16}/></button>
  </div>)}
  {children.length>0&&<p><strong>Custo de uma unidade do kit: {money(item.unitCost)}</strong>{!Number(item.unitCost)&&' · Confira os materiais sem custo ou quantidade válida.'}</p>}
  {sale&&<p><strong>Venda dos subprodutos por kit: {money(String(sale.value))}</strong>{!sale.complete&&' · Soma parcial: há subprodutos sem valor de venda.'}</p>}
  {catalog&&!disabled&&<QuoteCatalogPicker kind="material" historyContext={{customer,equipment}} existing={new Set([`material:${item.code}`,...children.map(child=>quoteItemIdentity({...child.quote,kind:child.kind,code:child.code,key:child.quote?.key||child.code} as QuoteItem))])} onAdd={add} onClose={()=>setCatalog(false)}/>}
 </div></details>;
}
