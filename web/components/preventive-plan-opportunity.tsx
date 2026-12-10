'use client';
import {useEffect,useState} from 'react';
import dynamic from 'next/dynamic';
import {crmApi} from './crm-api';
const OpportunityDialog=dynamic(()=>import('./crm').then(m=>m.OpportunityDialog),{ssr:false});
export default function PreventivePlanOpportunity({equipment,plan,clients,onClose}:{equipment:string;plan:any;clients:{id:string;name:string;priority?:number}[];onClose:()=>void}){
 const [loaded,setLoaded]=useState<any>(null),[error,setError]=useState('');
 useEffect(()=>{const controller=new AbortController();
 Promise.all([crmApi('?preventiveOpportunity='+encodeURIComponent(plan.id)+'&equipment='+encodeURIComponent(equipment),undefined,controller.signal),crmApi('?catalogs=1',undefined,controller.signal)])
 .then(async([context,catalog])=>{const initial=context.opportunity_id?await crmApi('?opportunity='+context.opportunity_id,undefined,controller.signal):context.initial;const customer=clients.length===1||clients[0]?.priority===0?clients[0]:null;if(!context.opportunity_id&&customer){initial.customer_id=customer.id;initial.customer_name=customer.name;}if(!controller.signal.aborted)setLoaded({initial,catalog});})
 .catch(e=>{if(!controller.signal.aborted)setError(e.message)});
 return()=>controller.abort();},[equipment,plan.id,clients]);
 return loaded?<OpportunityDialog initial={loaded.initial} catalog={loaded.catalog} close={onClose} saved={()=>{}}/>:<div role="status">{error||'Carregando oportunidade…'} <button type="button" onClick={onClose}>Fechar</button></div>;
}
