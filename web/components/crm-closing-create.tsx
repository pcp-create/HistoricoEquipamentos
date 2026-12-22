'use client';
import {useEffect,useRef,useState} from 'react';
import {useRouter} from 'next/navigation';
import {ArrowRight,X} from 'lucide-react';
import OrderSearchSelect from './order-search-select';
import {activeCompanyIds,companyName} from '@/lib/company-names';
import useModalScrollLock from './use-modal-scroll-lock';
export default function CrmClosingCreate({onClose}:{onClose:()=>void}){
 const router=useRouter(),dialog=useRef<HTMLDialogElement>(null),id=useRef(crypto.randomUUID());
 const [company,setCompany]=useState('1'),[customer,setCustomer]=useState<any>(null),[equipment,setEquipment]=useState<any>(null);
 useModalScrollLock(true);
 useEffect(()=>{dialog.current?.showModal();},[]);
 function save(e:React.FormEvent){e.preventDefault();if(!customer||!equipment)return;const params=new URLSearchParams({closing:id.current,company,customer:customer.id,equipment:equipment.id,customerName:customer.name,equipmentName:equipment.name});router.push('/OrdemServico/nova?'+params);}
 return <dialog ref={dialog} className="crm-dialog crm-closing-create" aria-labelledby="closing-create-title" onCancel={e=>{e.preventDefault();onClose();}}><form onSubmit={save}><header className="crm-list-heading"><h2 id="closing-create-title">Criar fechamento</h2><button type="button" className="button" aria-label="Fechar" onClick={onClose}><X size={18}/></button></header><fieldset style={{border:0,padding:0,display:'grid',gap:16}}>
 <p>Selecione cliente e equipamento. Complete os dados da nova OS na próxima etapa; após a criação, ela será vinculada automaticamente ao fechamento.</p>
 <label>Empresa *<select value={company} onChange={e=>{setCompany(e.target.value);setCustomer(null);setEquipment(null);}}>{activeCompanyIds.map(value=><option key={value} value={value}>{companyName(value)}</option>)}</select></label>
 <OrderSearchSelect label="Cliente *" required customerIdentity value={customer?.id||''} selectedLabel={customer?.name||''} endpoint="/api/service-orders?lookup=customers" onChange={row=>{setCustomer(row);setEquipment(null);}}/>
 <OrderSearchSelect label="Equipamento *" required value={equipment?.id||''} selectedLabel={equipment?.name||''} disabled={!customer} endpoint={customer?`/api/crm?opportunityEquipment=1&customer=${customer.id}`:undefined} onChange={setEquipment}/>
 </fieldset><div className="crm-actions crm-closing-create-actions"><button type="button" className="button crm-closing-create-cancel" onClick={onClose}>Cancelar</button><button className="button primary crm-closing-create-continue" disabled={!customer||!equipment}>Continuar para criar OS e fechamento<ArrowRight size={18} aria-hidden="true"/></button></div></form></dialog>;
}
