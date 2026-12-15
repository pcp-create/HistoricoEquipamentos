"use client";
import {useEffect,useId,useState} from 'react';
import {materialBalance} from '@/lib/service-scheduling/material-balance';

const itemKey=(item:any)=>`${item.item_company}:${item.item_order}:${item.id_m8}`;
const qty=(value:any)=>Number(value||0).toLocaleString('pt-BR');
export default function OperationPartsReview({operation,data,busy,disabled,mutate}:any){
  const inputId=useId();
  const [selection,setSelection]=useState<any>(null);
  const [quantity,setQuantity]=useState('');
  const [error,setError]=useState('');
  useEffect(()=>{setSelection(null);setQuantity('');setError('');},[operation.id]);
  const items=data.reviewMaterials??data.detail?.materials??[];
  const usageFor=(item:any)=>(data.usage||[]).find((row:any)=>String(row.item_id)===String(item.id_m8)&&String(row.item_company)===String(item.item_company)&&String(row.item_order)===String(item.item_order));
  const canReturn=data.canEditSettings&&!['completed','cancelled'].includes(operation.status);
  const submit=async()=>{
    const value=Number(quantity.trim().replace(',','.'));
    if(!Number.isFinite(value)||value<=0||value>selection.maximum||Math.abs(value*1000-Math.round(value*1000))>0.000001){
      setError(`Informe uma quantidade maior que zero e até ${qty(selection.maximum)}, com até três casas decimais.`);return;
    }
    setError('');
    const saved=await mutate({action:'material_return',operationId:operation.id,version:selection.operationVersion,itemId:String(selection.item.id_m8),item_company:selection.item.item_company,item_order:selection.item.item_order,usageVersion:selection.usageVersion,quantity:value});
    if(saved){setSelection(null);setQuantity('');}
  };
  return <>
    <p>Retiradas desta operação e movimentações da OS. Entregue e Recebido: almoxarifado. Devolvido: registrado pelo técnico no app ou pelo planejador na web.</p>
    <div className="scheduling-table"><table><thead><tr><th>Peça</th><th>Unidade</th><th>Reservado na OS</th><th>Retirado nesta operação</th><th>Entregue</th><th>Devolvido</th><th>Recebido</th><th>Utilizado na OS</th>{canReturn&&<th>Ações</th>}</tr></thead><tbody>
      {items.map((item:any)=>{
        const usage=usageFor(item);
        const balance=materialBalance({...item,usage},operation.id);
        const maximum=Math.max(0,Math.min(balance.own,balance.total-Number(usage?.used||0)));
        return <tr key={itemKey(item)}><td>{item.produto_id} · {item.produto_nome}{item.review_note&&<small className="operation-parts-history-note">{item.review_note} · movimentação preservada</small>}</td><td>{item.unidade_nome}</td><td>{qty(item.quantidade)}</td><td>{qty(balance.ownGross)}</td><td>{qty(item.movement?.delivered)}</td><td>{qty(item.movement?.returnedInApp)}</td><td>{qty(item.movement?.received)}</td><td>{usage?.used==null?'Não informado':qty(usage.used)}</td>{canReturn&&<td><button type="button" disabled={busy||disabled||maximum<=0} aria-label={`Devolver ${item.produto_nome}`} onClick={()=>{setSelection({item,maximum,usageVersion:usage.version,operationVersion:operation.version});setQuantity('');setError('');}}>Devolver</button></td>}</tr>;
      })}
    </tbody></table></div>
    {!items.length&&<p>Nenhuma peça cadastrada nesta OS.</p>}
    {selection&&<div className="operation-parts-return" role="group" aria-label="Registrar devolução de peça">
      <strong>Devolver {selection.item.produto_nome}</strong>
      <p>Disponível para devolução nesta operação: {qty(selection.maximum)} {selection.item.unidade_nome}. Este registro informa a devolução; o recebimento físico é confirmado pelo almoxarifado.</p>
      <label htmlFor={inputId}>Quantidade desta devolução</label>
      <input id={inputId} autoFocus type="text" inputMode="decimal" autoComplete="off" value={quantity} disabled={busy||disabled} aria-invalid={!!error} aria-describedby={error?`${inputId}-error`:undefined} onChange={e=>setQuantity(e.target.value)}/>
      {error&&<p id={`${inputId}-error`} role="alert">{error}</p>}
      <button type="button" disabled={busy||disabled||!quantity.trim()} onClick={()=>void submit()}>Registrar devolução</button>
      <button type="button" disabled={busy} onClick={()=>{setSelection(null);setError('');}}>Cancelar</button>
    </div>}
  </>;
}
