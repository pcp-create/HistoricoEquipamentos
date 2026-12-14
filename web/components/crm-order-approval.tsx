"use client";
import {useEffect,useRef,useState,useId} from 'react';
import {createPortal} from 'react-dom';
import {ClipboardList,X} from 'lucide-react';
import {crmDate} from './crm-api';

export default function CrmOrderApproval({proposalId,links,current}:{proposalId:string;links:any[];current:boolean}){
 const [open,setOpen]=useState(false),[pinned,setPinned]=useState(false),[position,setPosition]=useState({top:0,left:0});
 const button=useRef<HTMLButtonElement>(null),timer=useRef<ReturnType<typeof setTimeout>|null>(null);const id=useId();
 const cancel=()=>{if(timer.current)clearTimeout(timer.current);};
 function show(){cancel();const box=button.current?.getBoundingClientRect();if(box)setPosition({top:Math.min(box.bottom+6,window.innerHeight-200),left:Math.max(12,Math.min(box.right-420,window.innerWidth-432))});setOpen(true);}
 function leave(){cancel();if(!pinned)timer.current=setTimeout(()=>setOpen(false),200);}
 function close(){cancel();setOpen(false);setPinned(false);}
 useEffect(()=>()=>{if(timer.current)clearTimeout(timer.current);},[]);
 useEffect(()=>{if(!open)return;const escape=(e:KeyboardEvent)=>{if(e.key==='Escape'){setOpen(false);setPinned(false);button.current?.focus();}};document.addEventListener('keydown',escape);return()=>document.removeEventListener('keydown',escape);},[open]);
 return <><button ref={button} type="button" data-stage="order" aria-current={current?'step':undefined} aria-expanded={open} aria-controls={open?id:undefined} aria-haspopup="dialog" onMouseEnter={show} onMouseLeave={leave} onFocus={show} onBlur={leave} onClick={()=>{show();setPinned(true);}}><ClipboardList size={17} aria-hidden="true"/><span>Pedido de Venda</span></button>
 {open&&createPortal(<section id={id} role="dialog" aria-label="Informações de aprovação do pedido de venda" className="crm-order-approval" style={position} onMouseEnter={cancel} onMouseLeave={leave} onFocus={cancel} onClick={()=>setPinned(true)}>
 <header><strong>Aprovação do Pedido de Venda</strong><button type="button" aria-label="Fechar informações de aprovação" onClick={e=>{e.stopPropagation();close();}}><X size={18}/></button></header>
 {links.map(link=>{const c=link.confirmation;return <article key={link.id}><h4>{link.order_id?`OS-${link.order_id}`:'Pedido em integração'}</h4>{c?<dl>
 <dt>Aprovado por</dt><dd>{c.approver||'Não informado'}</dd>
 <dt>Confirmado no sistema por</dt><dd>{c.confirmedBy||link.actor_name||link.actor}</dd>
 <dt>Data da confirmação</dt><dd>{crmDate(c.confirmedAt||link.created_at)}</dd>
 <dt>Condição de pagamento</dt><dd>{link.payment_name||c.payment||'Não informada'}{c.paymentConfirmed?' · Confirmada':''}</dd>
 <dt>Tipo de OS</dt><dd>{link.order_type||'Não informado'}</dd>
 <dt>Pedido de compras</dt><dd>{c.purchaseOrder||'Não informado'}</dd>
 {c.purchaseAttachmentId&&<><dt>Anexo</dt><dd><a href={`/api/crm/attachments?proposal=${encodeURIComponent(proposalId)}&id=${encodeURIComponent(c.purchaseAttachmentId)}`} target="_blank" rel="noreferrer">Abrir pedido de compras</a></dd></>}
 <dt>Observações adicionais</dt><dd>{c.notes||'Não informadas'}</dd>
 </dl>:<p>Informações de aprovação não registradas para este pedido.</p>}</article>})}
 {!pinned&&<small>Clique para manter aberto.</small>}
 </section>,document.body)}</>;
}
