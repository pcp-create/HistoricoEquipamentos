"use client";
import dynamic from 'next/dynamic';
import {useEffect,useState} from 'react';
import {ArrowUpRight} from 'lucide-react';
import {crmApi} from './crm-api';
const OpportunityDialog=dynamic(()=>import('./crm').then(module=>module.OpportunityDialog),{ssr:false});
export default function TaskProcessLink({href,title,onChanged}:{href:string;title:string;onChanged?:()=>void}){
 const [open,setOpen]=useState(false),[loaded,setLoaded]=useState<any>(null),[error,setError]=useState('');
 const path=new URL(href,'https://local.invalid');
 const opportunityId=path.pathname==='/crm'?path.searchParams.get('opportunity'):null;
 useEffect(()=>{
  if(!open||!opportunityId)return;
  const controller=new AbortController();setLoaded(null);setError('');
  Promise.all([crmApi('?opportunity='+encodeURIComponent(opportunityId),undefined,controller.signal),crmApi('?catalogs=1',undefined,controller.signal)])
   .then(([initial,catalog])=>{if(!controller.signal.aborted)setLoaded({initial,catalog})})
   .catch(e=>{if(!controller.signal.aborted){setError(e.message);setOpen(false)}});
  return ()=>controller.abort();
 },[open,opportunityId]);
 return <span onClick={e=>e.stopPropagation()} onPointerDown={e=>e.stopPropagation()}>
  <a className="task-process-link" href={href} title={title} onPointerDown={e=>e.stopPropagation()} onClick={e=>{
   e.stopPropagation();
   if(opportunityId&&!e.ctrlKey&&!e.metaKey&&!e.shiftKey&&!e.altKey&&e.button===0){e.preventDefault();setOpen(true)}
  }}>Abrir processo <ArrowUpRight size={15} aria-hidden="true"/></a>
  {open&&!loaded&&<span role="status">Carregando oportunidade… <button type="button" onClick={e=>{e.stopPropagation();setOpen(false)}}>Cancelar</button></span>}
  {error&&<small role="alert">{error}</small>}
  {open&&loaded&&<OpportunityDialog initial={loaded.initial} catalog={loaded.catalog} close={()=>{setOpen(false);onChanged?.()}} saved={()=>onChanged?.()}/>}
 </span>;
}
