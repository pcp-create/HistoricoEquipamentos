'use client';
import {useEffect,useRef,useState} from 'react';
import type * as Leaflet from 'leaflet';
import {ArrowUp,ArrowDown,X,Route,ExternalLink} from 'lucide-react';
import {googleRouteUrl,routeStopLabel,type RoadRoute,type RouteVehicle} from '@/lib/sales-projection/routing';
import type {SalesMapLocation} from '@/lib/sales-projection/map-model';
import SalesSavedRoutes from './sales-saved-routes';
import SalesRouteStopEditor from './sales-route-stop-editor';
export type RouteStop=SalesMapLocation&{label:string;customer:string;custom?:boolean};
const km=(meters:number)=>(meters/1000).toLocaleString('pt-BR',{maximumFractionDigits:1})+' km';
const duration=(seconds:number)=>{const minutes=Math.ceil(seconds/60);return minutes>=60?`${Math.floor(minutes/60)} h ${minutes%60} min`:`${minutes} min`;};
export default function SalesMapRoute({stops,onChange,period,map,lib}:{stops:RouteStop[];onChange:(stops:RouteStop[])=>void;period:string;map:Leaflet.Map|null;lib:typeof Leaflet|null}){
 const [roundTrip,setRoundTrip]=useState(false),[result,setResult]=useState<RoadRoute|null>(null),[loading,setLoading]=useState(false),[error,setError]=useState('');
 const [vehicle,setVehicle]=useState<RouteVehicle>('car');
 const controller=useRef<AbortController|null>(null);
 const signature=JSON.stringify([period,roundTrip,vehicle,stops.map(s=>[s.key,s.latitude,s.longitude])]);
 useEffect(()=>{controller.current?.abort();setResult(null);setError('');setLoading(false);return()=>controller.current?.abort();},[signature]);
 useEffect(()=>{
  if(!map||!lib)return;
  const layer=lib.layerGroup().addTo(map);
  stops.forEach((stop,index)=>{const badge=document.createElement('span');badge.textContent=routeStopLabel(index);badge.className='sales-route-number';lib.marker([stop.latitude!,stop.longitude!],{zIndexOffset:1000,icon:lib.divIcon({html:badge,className:'sales-route-marker',iconSize:[24,24],iconAnchor:[12,38]})}).bindTooltip(`${routeStopLabel(index)}. ${stop.label}`).addTo(layer);});
  if(result){
   lib.polyline(result.lines,{color:'#241080',weight:7,opacity:1,lineCap:'round',lineJoin:'round',interactive:false}).addTo(layer);
   lib.polyline(result.lines,{color:'#5033ff',weight:5,opacity:1,lineCap:'round',lineJoin:'round',interactive:false}).addTo(layer);
  }
  return()=>{layer.remove();};
 },[stops,map,lib,result]);
 async function calculate(){
  controller.current?.abort();const current=new AbortController();controller.current=current;setLoading(true);setError('');setResult(null);
  try{const response=await fetch('/api/sales-projection/route',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({period,stops:stops.map(s=>s.custom?{kind:'custom',latitude:s.latitude,longitude:s.longitude}:{kind:'order',key:s.key}),roundTrip,vehicle}),signal:current.signal});const body=await response.json();if(!response.ok)throw Error(body.error||'Falha ao calcular rota.');if(!current.signal.aborted)setResult(body);}catch(e){if(!current.signal.aborted)setError(e instanceof Error?e.message:'Falha ao calcular rota.');}finally{if(!current.signal.aborted)setLoading(false);}
 }
 function move(index:number,delta:number){const next=[...stops];[next[index],next[index+delta]]=[next[index+delta],next[index]];onChange(next);}
 const points=stops.map(s=>({latitude:s.latitude!,longitude:s.longitude!}));if(roundTrip&&points.length)points.push(points[0]);
 return <section className="sales-route" aria-label="Planejamento da rota">
  <header><strong><Route size={18}/>Montar rota</strong>{stops.length>0&&<button className="button" type="button" onClick={()=>onChange([])}>Limpar</button>}</header>
  <p>Clique nos pontos do mapa e adicione as OSs à rota. A primeira parada será a origem. Até 10 paradas, na ordem escolhida.</p>
  <SalesSavedRoutes stops={stops} roundTrip={roundTrip} vehicle={vehicle} onLoad={(saved,back,mode)=>{onChange(saved);setRoundTrip(back);setVehicle(mode);}}/>
  <SalesRouteStopEditor stops={stops} onChange={onChange} map={map}/>
  <ol className="sales-route-stops">{stops.map((s,i)=><li key={s.key}><span className="sales-route-number">{routeStopLabel(i)}</span><div><strong>{s.label}</strong>{i===0&&<small>Ponto de partida</small>}<span>{s.customer}</span><small>{s.address}</small></div><div className="sales-route-actions"><button type="button" aria-label={`Mover ${s.label} para cima`} disabled={i===0} onClick={()=>move(i,-1)}><ArrowUp size={15}/></button><button type="button" aria-label={`Mover ${s.label} para baixo`} disabled={i===stops.length-1} onClick={()=>move(i,1)}><ArrowDown size={15}/></button><button type="button" aria-label={`Remover ${s.label} da rota`} onClick={()=>onChange(stops.filter(t=>t.key!==s.key))}><X size={15}/></button></div></li>)}</ol>
  <label className="sales-route-vehicle">Veículo<select aria-label="Veículo" value={vehicle} onChange={e=>setVehicle(e.target.value as RouteVehicle)}><option value="car">Carro</option><option value="truck">Caminhão</option></select></label>
  {vehicle==='truck'&&<small>Perfil padrão de caminhão: até 22 t e 4,1 m. O Google Maps abrirá no modo carro.</small>}
  <label className="sales-route-return"><input type="checkbox" checked={roundTrip} onChange={e=>setRoundTrip(e.target.checked)}/>Retornar ao primeiro ponto</label>
  <button type="button" className="button" disabled={stops.length<2||loading} onClick={calculate}>{loading?'Calculando…':'Calcular rota'}</button>
  {error&&<p role="alert">{error}</p>}
  {result&&<div className="sales-route-result" aria-live="polite"><strong>{km(result.distance)} · {duration(result.time)}</strong><p>Tempo estimado de condução para {vehicle==='truck'?'caminhão':'carro'}, com trânsito aproximado. Não inclui refeições, descanso ou atendimentos. Não utiliza trânsito em tempo real.</p><ol>{result.legs.map((leg,i)=><li key={i}><span>{routeStopLabel(i)} → {routeStopLabel((i+1)%stops.length)}: {km(leg.distance)} · {duration(leg.time)}</span><a href={googleRouteUrl([points[i],points[i+1]])} target="_blank" rel="noopener noreferrer" aria-label={`Abrir trecho ${routeStopLabel(i)} → ${routeStopLabel((i+1)%stops.length)} no Google Maps`}><ExternalLink size={14}/></a></li>)}</ol><a className="button" href={googleRouteUrl(points)} target="_blank" rel="noopener noreferrer"><ExternalLink size={15}/>Abrir no Google Maps</a>{points.length>5&&<small>No celular, o Google Maps pode limitar as paradas. Use os links por trecho.</small>}</div>}
  {stops.some(s=>s.precision!=='confirmed'&&s.precision!=='address')&&<p className="sales-route-warning">Há localizações aproximadas. Confira o endereço antes da viagem; isso afeta a distância calculada.</p>}
  <small>Rotas por <a href="https://www.geoapify.com/" target="_blank" rel="noopener noreferrer">Geoapify</a> · OpenStreetMap. O Google Maps pode sugerir outro percurso.</small>
 </section>;
}
