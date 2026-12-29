"use client";
import {useEffect,useState,useRef} from 'react';
import {activeCompanyIds,companyName,currentCompanyId} from '@/lib/company-names';
import {finishConversion} from '@/lib/crm/conversion-progress';
import OrderDetailLink from './order-detail-link';
import useModalScrollLock from './use-modal-scroll-lock';
import {crmDate} from './crm-api';
import {apiFetch} from '@/lib/client-api-cache';

const costMoney=(value?:string)=>value!=null&&value!==''&&Number.isFinite(Number(value))?Number(value).toLocaleString('pt-BR',{style:'currency',currency:'BRL'}):'Não informado';
const costDate=(value?:string)=>value&&Number.isFinite(Date.parse(value))?new Date(value).toLocaleDateString('pt-BR',{timeZone:'UTC'}):'Não informada';
export default function CrmInternalOrder({proposalId}:{proposalId:string}){
 const [context,setContext]=useState<any>(null),[open,setOpen]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const [company,setCompany]=useState(''),[notes,setNotes]=useState(''),[internalNotes,setInternalNotes]=useState('');
 const [prices,setPrices]=useState<{code:string;price:string}[]>([]);
 const dialog=useRef<HTMLDialogElement>(null);
 useModalScrollLock(open);
 useEffect(()=>{if(open)dialog.current?.showModal();},[open]);
 async function load(){const r=await apiFetch(`/api/crm/internal-order?id=${encodeURIComponent(proposalId)}`,{cache:'reload'});const data=await r.json();if(!r.ok)throw Error(data.error);setContext(data);return data;}
 useEffect(()=>{void load().catch(e=>setError(e.message));},[proposalId]);
 async function show(){setError('');try{const data=await load();setCompany(currentCompanyId(data.existing?.company_id||data.company));setPrices(data.items.map((item:any)=>({code:item.code,price:item.price})));setNotes(data.notes);setInternalNotes(data.internalNotes);setOpen(true);}catch(e){setError(e instanceof Error?e.message:'Não foi possível carregar.');}}
 async function generate(){setBusy(true);setError('');try{
  const send=async()=>{const r=await apiFetch('/api/crm/internal-order',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:proposalId,company,notes,internalNotes,prices})});const data=await r.json();if(!r.ok)throw Error(data.error);return data;};
  const result=await finishConversion(await send(),send);
  await load();if(result.state==='complete')setOpen(false);else setError(result.message||'Envio aguardando confirmação. Consulte o andamento antes de continuar.');
 }catch(e){setError(e instanceof Error?e.message:'Não foi possível gerar a OS.');await load().catch(()=>{});}finally{setBusy(false);}}
 const existing=context?.existing;
 useEffect(()=>{if(existing?.id&&(!existing.created_at||!existing.actor))void load().catch(e=>setError(e.message));},[existing?.id,existing?.created_at,existing?.actor]);
 return <section className="crm-internal-order-inline">
  {error&&<p role="alert">{error}</p>}
  {existing&&<div className="crm-internal-order-created"><p>OS de Baixa: {existing.order_id?<OrderDetailLink id={String(existing.order_id)} company={existing.company_id}>OS-{existing.order_id}</OrderDetailLink>:'Aguardando criação'} · {existing.state==='complete'?'Criada e vinculada à OS principal':existing.message||'Envio em andamento'}</p><p>{existing.created_at&&Number.isFinite(Date.parse(existing.created_at))?crmDate(existing.created_at):'Data não informada'} · {existing.actor_name||existing.actor||'Criador não informado'}</p></div>}
  {(context?.eligible||existing)&&existing?.state!=='complete'&&<button type="button" className="button" onClick={()=>void show()}> {existing?'Consultar / continuar OS de Baixa':'Gerar OS de Baixa'}</button>}
  {open&&<dialog ref={dialog} className="crm-dialog crm-internal-order-dialog" aria-labelledby="internal-order-title" onCancel={e=>{e.preventDefault();if(!busy)setOpen(false);}}>
   <h2 id="internal-order-title">Gerar OS de Baixa</h2>
   <p>Vinculada à OS principal {context.mainOrder}. Tipo: Baixa Interna · Sem financeiro · Sem ocorrência de transporte · O.S AGUARDANDO SEPARAÇÃO.</p>
   <label>Empresa *<select required value={company} disabled={busy||!!existing} onChange={e=>setCompany(e.target.value)}><option value="">Selecione</option>{activeCompanyIds.map(id=><option value={id} key={id}>{companyName(id)}</option>)}</select></label>
   <h3>Subprodutos e subserviços</h3><p>Os produtos usam o custo médio na empresa da proposta; os serviços usam o custo informado na composição. Ajuste os valores unitários antes de gerar a OS.</p><div className="crm-internal-order-items">{context.items.map((item:any,index:number)=><div className="crm-internal-order-item" key={index}>
    <div className="crm-internal-order-product"><strong>{item.name}</strong><small>{item.kind==='service'?'Serviço':'Produto'} · Cód. {item.code}</small>{item.kind==='material'&&<small>Ref. fabricante: {item.manufacturerReference||'Não informada'}</small>}</div>
    <div><small>Quantidade total</small><strong>{Number(item.quantity).toLocaleString('pt-BR')}</strong></div>
    <div><small>{item.kind==='service'?'Custo informado':'Custo médio unitário'}</small><strong>{costMoney(item.averageUnitCost??item.unitCost)}</strong></div>
    {item.kind==='material'&&<><div><small>Custo da última compra</small><strong>{costMoney(item.lastPurchaseCost)}</strong><small>Compra: {costDate(item.lastPurchaseAt)}</small></div>
    <div><small>Custo fornecedor</small><strong>{costMoney(item.supplierCost)}</strong><small>Atualização: {costDate(item.supplierCostAt)}</small></div></>}
    <label>Valor unitário (R$)<input type="number" min="0" step="0.01" required aria-label={`Valor unitário de ${item.name}`} value={prices[index]?.price??''} disabled={busy||!!existing} onChange={e=>setPrices(rows=>rows.map((row,i)=>i===index?{...row,price:e.target.value}:row))}/></label>
    <div><small>Total</small><strong>{prices[index]?.price!==''&&Number.isFinite(Number(prices[index]?.price))?(Number(item.quantity)*Number(prices[index].price)).toLocaleString('pt-BR',{style:'currency',currency:'BRL'}):'—'}</strong></div>
   </div>)}</div>
   <div className="crm-internal-order-notes"><label>Observações<textarea rows={5} value={notes} disabled={busy||!!existing} onChange={e=>setNotes(e.target.value)}/></label>
   <label>Observações Internas<textarea rows={5} value={internalNotes} disabled={busy||!!existing} onChange={e=>setInternalNotes(e.target.value)}/></label></div>
   {error&&<p role="alert">{error}</p>}
   <footer><button type="button" className="button" disabled={busy} onClick={()=>setOpen(false)}>Cancelar</button><button type="button" className="button primary" disabled={busy||!company||prices.some(item=>!/^\d{1,8}(\.\d{1,2})?$/.test(item.price))||['sending','uncertain','rejected'].includes(existing?.state)} onClick={()=>void generate()}>{busy?'Gerando…':existing?'Continuar envio':'Gerar OS de Baixa'}</button></footer>
  </dialog>}
 </section>;
}
