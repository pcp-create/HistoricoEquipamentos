'use client';
import {useState} from 'react';
import {Save,FolderOpen} from 'lucide-react';
import type {RouteVehicle} from '@/lib/sales-projection/routing';
import type {RouteStop} from './sales-map-route';
type SavedRoute={id:string;name:string;version:number;document:{stops:RouteStop[];roundTrip:boolean;vehicle?:RouteVehicle}};
export default function SalesSavedRoutes({stops,roundTrip,vehicle,onLoad}:{stops:RouteStop[];roundTrip:boolean;vehicle:RouteVehicle;onLoad:(stops:RouteStop[],roundTrip:boolean,vehicle:RouteVehicle)=>void}){
 const [name,setName]=useState(''),[active,setActive]=useState<SavedRoute|null>(null),[routes,setRoutes]=useState<SavedRoute[]>([]),[open,setOpen]=useState(false),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[error,setError]=useState(''),[pending,setPending]=useState<SavedRoute|null>(null);
 async function list(){setBusy(true);setError('');try{const r=await fetch('/api/sales-projection/saved-routes',{cache:'no-store'});const b=await r.json();if(!r.ok)throw Error(b.error);setRoutes(b.routes);setOpen(true);}catch(e){setError(e instanceof Error?e.message:'Falha ao carregar rotas.');}finally{setBusy(false);}}
 async function save(copy=false){setBusy(true);setMessage('');setError('');try{const r=await fetch('/api/sales-projection/saved-routes',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name,stops,roundTrip,vehicle,...(active&&!copy?{id:active.id,version:active.version}:{})})});const b=await r.json();if(!r.ok)throw Error(b.error);setActive(b.route);setMessage('Rota salva no sistema.');setOpen(false);}catch(e){setError(e instanceof Error?e.message:'Falha ao salvar rota.');}finally{setBusy(false);}}
 function load(route:SavedRoute){onLoad(route.document.stops,route.document.roundTrip,route.document.vehicle||'car');setName(route.name);setActive(route);setOpen(false);setPending(null);setMessage('Rota carregada. Clique em Calcular rota para atualizar os quilômetros e o tempo.');setError('');}
 return <div className="sales-saved-routes">
  <label>Nome da rota<input maxLength={100} value={name} placeholder="Ex.: Clientes e hotel — Oeste" onChange={e=>setName(e.target.value)}/></label>
  <div className="sales-saved-actions"><button className="button" type="button" disabled={busy||stops.length<2||!name.trim()} onClick={()=>save()}><Save size={15}/>{active?'Salvar alterações':'Salvar rota'}</button>{active&&<button className="button" type="button" disabled={busy||stops.length<2||!name.trim()} onClick={()=>save(true)}>Salvar cópia</button>}<button className="button" type="button" disabled={busy} onClick={list}><FolderOpen size={15}/>Minhas rotas</button></div>
  {busy&&<p role="status">Aguarde…</p>}{message&&<p role="status">{message}</p>}{error&&<p role="alert">{error}</p>}
  {open&&<div><strong>Minhas rotas salvas</strong><p>As paradas usam as localizações gravadas ao salvar.</p>{!routes.length&&<p>Nenhuma rota salva.</p>}<ul>{routes.map(route=><li key={route.id}><span>{route.name} · {route.document.stops.length} paradas</span><button className="button" type="button" onClick={()=>stops.length?setPending(route):load(route)}>Abrir</button></li>)}</ul><button className="button" type="button" onClick={()=>{setOpen(false);setPending(null);}}>Fechar lista</button></div>}
  {pending&&<div role="alert"><p>Abrir “{pending.name}” substituirá a rota atual. Alterações não salvas serão descartadas.</p><button className="button" type="button" onClick={()=>load(pending)}>Substituir rota atual</button><button className="button" type="button" onClick={()=>setPending(null)}>Cancelar</button></div>}
 </div>;
}
