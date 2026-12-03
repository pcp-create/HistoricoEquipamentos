"use client";
import {useEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {X} from 'lucide-react';
import SalesCustomerLocation from './sales-customer-location';
import OrderSearchSelect from './order-search-select';
import ActionNotice from './action-notice';
import {useSessionAccess} from './session-access';
import {crmApi} from './crm-api';
import './sales-visits.css';
import './crm-lead-dialog.css';
export type CreatedLead={id:string;name:string;owner:string;contact?:string;phone?:string};
export default function CrmLeadDialog({users=[],initialOwner='',onClose,onCreated}:{users?:{email:string;display_name:string}[];initialOwner?:string;onClose:()=>void;onCreated:(lead:CreatedLead)=>void}){
 const {visitManager}=useSessionAccess(),dialog=useRef<HTMLDialogElement>(null),id=useRef(crypto.randomUUID()),submitting=useRef(false),reverse=useRef<AbortController|null>(null);
 const [form,setForm]=useState({name:'',city:'',uf:'SC',address:'',owner:visitManager?initialOwner:'',contact:'',phone:''});
 const [point,setPoint]=useState<[number,number]>(),[busy,setBusy]=useState(false),[error,setError]=useState(''),[locationStatus,setLocationStatus]=useState('');
 useEffect(()=>{dialog.current?.showModal();return()=>reverse.current?.abort();},[]);
 async function selectPoint(value:[number,number]){
  reverse.current?.abort();const controller=new AbortController();reverse.current=controller;setPoint(value);setLocationStatus('Consultando endereço…');
  try{const r=await fetch('/api/visits/location-search',{method:'POST',headers:{'Content-Type':'application/json'},signal:controller.signal,body:JSON.stringify({action:'reverse',latitude:value[0],longitude:value[1]})});const b=await r.json();if(!r.ok)throw Error();if(controller.signal.aborted)return;
   if(b.address)setForm(f=>({...f,city:b.address.city||f.city,uf:b.address.uf||f.uf,address:b.address.address||f.address}));
   setLocationStatus('Confira o endereço abaixo. Você pode ajustá-lo manualmente.');
  }catch{if(!controller.signal.aborted)setLocationStatus('Preencha o endereço manualmente. A posição no mapa foi mantida.');}
 }
 async function save(e:React.FormEvent){e.preventDefault();if(submitting.current)return;submitting.current=true;setBusy(true);setError('');reverse.current?.abort();
  try{const lead=await crmApi('',{action:'create-lead',id:id.current,...form,location:point?{latitude:point[0],longitude:point[1]}:undefined});onCreated(lead);}catch(e){setError((e as Error).message);}finally{submitting.current=false;setBusy(false);}
 }
 return createPortal(<dialog ref={dialog} className="crm-dialog crm-opportunity-dialog" aria-label="Novo Lead" onCancel={e=>{e.preventDefault();if(!busy)onClose();}}>
  <header><h2>Novo Lead</h2><button type="button" className="button" aria-label="Fechar cadastro de Lead" disabled={busy} onClick={onClose}><X size={18}/></button></header>
  <form onSubmit={save} className="sales-dialog crm-lead-form">
   {error&&<ActionNotice type="error" onClose={()=>setError('')}>{error}</ActionNotice>}
   <fieldset disabled={busy}>
   {visitManager&&<label>Vendedor responsável<OrderSearchSelect label="Vendedor responsável pelo Lead" hideId searchPlaceholder="Pesquisar pelo nome do vendedor" value={form.owner} placeholder="Usuário que está cadastrando" options={users.map(u=>({id:u.email,name:u.display_name||u.email}))} onChange={u=>setForm(f=>({...f,owner:u.id}))}/></label>}
   <label>Nome do Lead *<input required maxLength={180} value={form.name} onChange={e=>setForm(f=>({...f,name:e.target.value}))}/></label>
   <SalesCustomerLocation draft onSaved={async()=>{}} onPoint={value=>void selectPoint(value)} customer={{key:'lead:'+id.current,name:form.name,document:'',city:form.city,uf:form.uf,address:form.address,lead:true,latitude:null,longitude:null,lastVisit:null,health:'overdue'}}>
    {locationStatus&&<p role="status">{locationStatus}</p>}
    <div className="sales-form-grid">
     <label>Cidade *<input required maxLength={150} value={form.city} onChange={e=>setForm(f=>({...f,city:e.target.value}))}/></label>
     <label>UF *<select required value={form.uf} onChange={e=>setForm(f=>({...f,uf:e.target.value}))}>{'AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO'.split(' ').map(uf=><option key={uf}>{uf}</option>)}</select></label>
     <label>Endereço<input maxLength={300} value={form.address} onChange={e=>setForm(f=>({...f,address:e.target.value}))}/></label>
    </div>
   </SalesCustomerLocation>
   <div className="sales-form-grid"><label>Nome do contato<input maxLength={160} required={!!form.phone} value={form.contact} onChange={e=>setForm(f=>({...f,contact:e.target.value}))}/></label><label>Telefone do contato<input type="tel" maxLength={40} required={!!form.contact} value={form.phone} onChange={e=>setForm(f=>({...f,phone:e.target.value}))}/></label></div>
   <button type="submit" className="button primary">{busy?'Salvando…':'Salvar Lead'}</button> <button type="button" className="button" onClick={onClose}>Cancelar</button>
   </fieldset>
  </form>
 </dialog>,document.body);
}
