'use client';
import {useEffect,useRef,useState} from 'react';
import type * as Leaflet from 'leaflet';
import {MapPin,Search} from 'lucide-react';
import type {RouteStop} from './sales-map-route';
import {MAX_ROUTE_STOPS,routeStopLabel} from '@/lib/sales-projection/routing';
type Place={label:string;latitude:number;longitude:number;precision?:string};
export default function SalesRouteStopEditor({stops,onChange,map}:{stops:RouteStop[];onChange:(stops:RouteStop[])=>void;map:Leaflet.Map|null}){
 const [name,setName]=useState(''),[query,setQuery]=useState(''),[places,setPlaces]=useState<Place[]>([]),[place,setPlace]=useState<Place|null>(null),[position,setPosition]=useState('end'),[picking,setPicking]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const request=useRef<AbortController|null>(null);
 useEffect(()=>()=>request.current?.abort(),[]);
 useEffect(()=>{
  if(!map||!picking)return;
  const container=map.getContainer(),cursor=container.style.cursor;container.style.cursor='crosshair';
  const click=(e:Leaflet.LeafletMouseEvent)=>{setPlace({latitude:e.latlng.lat,longitude:e.latlng.lng,label:`Ponto no mapa (${e.latlng.lat.toFixed(5)}, ${e.latlng.lng.toFixed(5)})`,precision:'confirmed'});setPicking(false);setPlaces([]);};
  map.on('click',click);return()=>{map.off('click',click);container.style.cursor=cursor;};
 },[map,picking]);
 async function search(){
  request.current?.abort();const controller=new AbortController();request.current=controller;setBusy(true);setError('');setPlace(null);setPlaces([]);setPicking(false);
  try{const r=await fetch('/api/sales-projection/route/search',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({query}),signal:controller.signal});const body=await r.json();if(!r.ok)throw Error(body.error||'Falha na pesquisa.');if(!controller.signal.aborted){setPlaces(body.results);if(!body.results.length)setError('Nenhum endereço encontrado. Inclua cidade e estado ou marque no mapa.');}}catch(e){if(!controller.signal.aborted)setError(e instanceof Error?e.message:'Falha na pesquisa.');}finally{if(!controller.signal.aborted)setBusy(false);}
 }
 function add(){
  if(!place||stops.length>=MAX_ROUTE_STOPS)return;
  const stop:RouteStop={key:'custom:'+crypto.randomUUID(),custom:true,label:name.trim()||place.label,customer:'Parada personalizada',address:place.label,latitude:place.latitude,longitude:place.longitude,precision:place.precision||'street',reason:''};
  const index=position==='start'?0:position==='end'?stops.length:Math.max(0,stops.findIndex(s=>s.key===position)+1);
  const next=[...stops];next.splice(index,0,stop);onChange(next);setPlace(null);setPlaces([]);setName('');setQuery('');setError('');setPicking(false);
 }
 return <details className="sales-route-editor"><summary><MapPin size={15}/>Adicionar origem, hotel ou outro ponto</summary><div>
  <label>Nome da parada<input value={name} maxLength={100} placeholder="Ex.: Hotel em Chapecó" onChange={e=>setName(e.target.value)}/></label>
  <label>Endereço, cidade e estado<input value={query} maxLength={300} placeholder="Rua, número, cidade e UF" onChange={e=>{request.current?.abort();setBusy(false);setQuery(e.target.value);setPlaces([]);setPlace(null);setError('');}} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();if(query.trim().length>=3)void search();}}}/></label>
  <button className="button" type="button" disabled={busy||query.trim().length<3} onClick={search}><Search size={15}/>{busy?'Buscando…':'Buscar endereço'}</button>
  {places.length>0&&<ul className="sales-route-search-results">{places.map((p,i)=><li key={i}><button type="button" aria-pressed={place===p} onClick={()=>setPlace(p)}>{p.label}</button></li>)}</ul>}
  <button className="button" type="button" disabled={!map} aria-pressed={picking} onClick={()=>{request.current?.abort();setBusy(false);setPicking(v=>!v);}}>{picking?'Cancelar marcação':'Marcar ponto no mapa'}</button>
  {picking&&<p role="status">Clique no local desejado no mapa e depois adicione a parada.</p>}
  {place&&<p role="status">Selecionado: {place.label}</p>}
  {error&&<p role="alert">{error}</p>}
  <label>Posição na rota<select aria-label="Posição na rota" value={position} onChange={e=>setPosition(e.target.value)}><option value="start">Ponto de partida</option><option value="end">Final da rota</option>{stops.map((s,i)=><option key={s.key} value={s.key}>Após {routeStopLabel(i)}. {s.label}</option>)}</select></label>
  <button className="button" type="button" disabled={!place||stops.length>=MAX_ROUTE_STOPS} onClick={add}>Adicionar parada</button>
  {stops.length>=MAX_ROUTE_STOPS&&<small>Limite de 10 paradas atingido. Remova uma parada para incluir outra.</small>}
 </div></details>;
}
