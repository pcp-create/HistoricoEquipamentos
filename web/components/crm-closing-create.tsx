'use client';
import {useEffect,useRef,useState} from 'react';
import {useRouter} from 'next/navigation';
import {X} from 'lucide-react';
import OrderSearchSelect from './order-search-select';
import {crmApi} from './crm-api';
import {companyName} from '@/lib/company-names';
import ActionNotice from './action-notice';
import useModalScrollLock from './use-modal-scroll-lock';
export default function CrmClosingCreate({onClose}:{onClose:()=>void}){
 const router=useRouter(),dialog=useRef<HTMLDialogElement>(null),request=useRef(0),id=useRef(crypto.randomUUID());
 const [company,setCompany]=useState('1'),[order,setOrder]=useState<any>(null),[context,setContext]=useState<any>(null),[title,setTitle]=useState(''),[notes,setNotes]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
 useModalScrollLock(true);
 useEffect(()=>{dialog.current?.showModal();},[]);
 async function selectOrder(row:any){const current=++request.current;setOrder(row);setContext(null);setBusy(true);setError('');try{const value=await crmApi('?closingOrder='+encodeURIComponent(row.id)+'&company='+company);if(current===request.current){setContext(value);setTitle(value.title);}}catch(e){if(current===request.current)setError((e as Error).message);}finally{if(current===request.current)setBusy(false);}}
 async function save(e:React.FormEvent){e.preventDefault();if(busy||!context)return;setBusy(true);setError('');try{const result=await crmApi('',{action:'create-closing',id:id.current,company,orderId:context.orderId,title,notes,origin:'Atendimento Emergencial'});router.push('/crm/fechamentos/'+result.id);}catch(e){setError((e as Error).message);setBusy(false);}}
 return <dialog ref={dialog} className="crm-dialog" aria-labelledby="closing-create-title" onCancel={e=>{e.preventDefault();if(!busy)onClose();}}><form onSubmit={save}><header className="crm-list-heading"><h2 id="closing-create-title">Criar fechamento</h2><button type="button" className="button" disabled={busy} aria-label="Fechar" onClick={onClose}><X size={18}/></button></header><fieldset disabled={busy} style={{border:0,padding:0,display:'grid',gap:16}}>
 <label>Empresa *<select value={company} onChange={e=>{request.current++;setCompany(e.target.value);setOrder(null);setContext(null);}}>{['1','2','27404','29164','29165'].map(id=><option key={id} value={id}>{companyName(id)}</option>)}</select></label>
 <OrderSearchSelect label="Ordem de Serviço existente" required value={order?.id||''} selectedLabel={order?`OS ${order.displayId||order.id} · ${order.name}`:''} endpoint={`/api/crm?closingOrders=1&company=${company}`} onChange={row=>void selectOrder(row)}/>
 <label>Título *<input required maxLength={200} value={title} onChange={e=>setTitle(e.target.value)}/></label>
 <label>Tipo de fechamento *<input readOnly value="MCA - Manutenção Corretiva Avulsa"/></label>
 <label>Cliente *<input readOnly value={context?.customerName||''}/></label>
 <label>Equipamento<input readOnly value={context?.equipmentName||''}/></label>
 <label>Origem do fechamento<select defaultValue="Atendimento Emergencial"><option>Atendimento Emergencial</option></select></label>
 <label>Status<select defaultValue="Em fechamento"><option>Em fechamento</option></select></label>
 <label>Vendedor responsável *<input readOnly value={context?.seller?.display_name||context?.seller?.email||''}/></label>
 <label>Observações<textarea rows={4} maxLength={20000} value={notes} onChange={e=>setNotes(e.target.value)}/></label>
 </fieldset>{error&&<ActionNotice type="error" onClose={()=>setError('')}>{error}</ActionNotice>}<div className="crm-actions"><button type="button" className="button" disabled={busy} onClick={onClose}>Cancelar</button><button className="button primary" disabled={busy||!context}>{busy?'Carregando…':'Criar fechamento'}</button></div></form></dialog>;
}
