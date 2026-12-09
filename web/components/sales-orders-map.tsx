'use client';
import {useEffect,useMemo,useRef,useState} from 'react';
import type * as Leaflet from 'leaflet';
import {CalendarDays,Receipt,Package,BriefcaseBusiness,ShoppingCart,CircleHelp,LocateFixed,X,Wrench,Route,House} from 'lucide-react';
import {clusterMapPoints} from '@/lib/service-scheduling/map-clusters';
import {salesMapOwners,salesMapOwner,salesMapGroups,salesMapStatusGroups,salesMapProgramming,salesOrderMapKey,type SalesMapLocation} from '@/lib/sales-projection/map-model';
import {positionLabel,validPoint} from '@/lib/service-scheduling/map-model';
import type {Detail} from '@/lib/sales-projection/model';
import OrderDetailLink from './order-detail-link';
import {salesMapBranches,salesMapResidents} from '@/lib/sales-projection/branches';
import SalesMapRoute,{type RouteStop} from './sales-map-route';
import {MAX_ROUTE_STOPS} from '@/lib/sales-projection/routing';
import 'leaflet/dist/leaflet.css';
import './sales-orders-map.css';
import './schedule-status-colors.css';
const icons={calendar:CalendarDays,receipt:Receipt,box:Package,briefcase:BriefcaseBusiness,cart:ShoppingCart,help:CircleHelp};
function OwnerIcon({owner}:{owner:string}){const Icon=icons[(salesMapOwners[owner]||salesMapOwners.Outro).symbol as keyof typeof icons];return <Icon size={18} aria-hidden="true"/>;}
const markerPaths:Record<string,string>={
 calendar:'M8 2v4m8-4v4M3 10h18M5 4h14a2 2 0 0 1 2 2v14H3V6a2 2 0 0 1 2-2M7 14h2m4 0h2m-8 4h2',
 receipt:'M4 3l2 2 2-2 2 2 2-2 2 2 2-2 2 2 2-2v18l-2-2-2 2-2-2-2 2-2-2-2 2-2-2-2 2V3m4 6h8m-8 4h8m-8 4h5',
 box:'M12 3l9 5v9l-9 5-9-5V8l9-5m-9 5 9 5 9-5m-9 5v9M7 5.8l9 5',
 briefcase:'M8 6V3h8v3M3 7h18v14H3V7m0 5h18m-9-2v4',
 cart:'M2 3h3l3 13h11l3-9H6m2 13h2m7 0h2',
 help:'M9 8a3 3 0 1 1 5 2c-2 1-2 2-2 4m0 3v1M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20',
};
function markerIcon(owner:string){
 const svg=document.createElementNS('http://www.w3.org/2000/svg','svg'),path=document.createElementNS('http://www.w3.org/2000/svg','path');
 for(const [key,value] of Object.entries({viewBox:'0 0 24 24',width:'14',height:'14',fill:'none',stroke:'currentColor','stroke-width':'2','stroke-linecap':'round','stroke-linejoin':'round','aria-hidden':'true'}))svg.setAttribute(key,value);
 path.setAttribute('d',markerPaths[(salesMapOwners[owner]||salesMapOwners.Outro).symbol]);svg.append(path);return svg;
}
type Entry={row:Detail;location:SalesMapLocation};
export default function SalesOrdersMap({rows,period,refresh=0}:{rows:Detail[];period:string;refresh?:number}){
 const [locations,setLocations]=useState<SalesMapLocation[]>([]),[loading,setLoading]=useState(true),[error,setError]=useState(''),[retry,setRetry]=useState(0),[selected,setSelected]=useState<string[]>([]);
 const [routing,setRouting]=useState(false),[stops,setStops]=useState<RouteStop[]>([]);
 const initiallyFramed=useRef(false);
 const canvas=useRef<HTMLDivElement>(null),map=useRef<Leaflet.Map|null>(null);
 const [ready,setReady]=useState(false),lib=useRef<typeof Leaflet|null>(null);
 useEffect(()=>{
  const controller=new AbortController();setLoading(true);setLocations([]);setStops([]);setSelected([]);setError('');
  fetch('/api/sales-projection/map?period='+encodeURIComponent(period),{signal:controller.signal,cache:'no-store'}).then(async r=>{const b=await r.json().catch(()=>null);if(!r.ok||!Array.isArray(b?.locations))throw Error(b?.error||'Não foi possível carregar as localizações. Tente novamente em instantes.');if(!controller.signal.aborted)setLocations(b.locations);}).catch(e=>{if(!controller.signal.aborted)setError(e.message);}).finally(()=>{if(!controller.signal.aborted)setLoading(false);});
  return()=>controller.abort();
 },[period,refresh,retry]);
 const entries=useMemo(()=>{const byKey=new Map(locations.map(l=>[l.key,l]));return rows.map(row=>({row,location:byKey.get(salesOrderMapKey(row))||{key:salesOrderMapKey(row),latitude:null,longitude:null,address:'',precision:null,reason:'Localidade ainda não coletada'}}));},[rows,locations]);
 const located=useMemo(()=>entries.filter(e=>validPoint(e.location.latitude,e.location.longitude)),[entries]);
 useEffect(()=>{setStops(previous=>previous.filter(s=>s.custom||located.some(e=>e.location.key===s.key)));},[located]);
 const missing=entries.filter(e=>!validPoint(e.location.latitude,e.location.longitude));
 const chosen=entries.filter(e=>selected.includes(salesOrderMapKey(e.row)));
 useEffect(()=>{
  let disposed=false;let resize:ResizeObserver|undefined;
  import('leaflet').then(L=>{
   if(disposed||!canvas.current)return;
   lib.current=L;const m=L.map(canvas.current).setView([-27,-50],6);map.current=m;
   L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{attribution:'© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',maxZoom:19,referrerPolicy:'origin'}).addTo(m);
   resize=new ResizeObserver(()=>m.invalidateSize());resize.observe(canvas.current);setReady(true);
  }).catch(()=>{if(!disposed)setError('Não foi possível iniciar o mapa. Tente abrir a visão novamente.');});
  return()=>{disposed=true;resize?.disconnect();map.current?.remove();map.current=null;};
 },[]);
 useEffect(()=>{
  const m=map.current,L=lib.current;if(!ready||!m||!L)return;
  const layer=L.layerGroup().addTo(m);
  for(const branch of [...salesMapBranches,...salesMapResidents]){
   const resident='note' in branch,category=resident?'Técnico residente':'Estabelecimento';
   const icon=document.createElement('div');icon.className='sales-map-branch-icon'+(resident?' sales-map-resident-icon':'');
   const svg=markerIcon('Outro');svg.querySelector('path')!.setAttribute('d','M3 10 12 3l9 7v11h-6v-7H9v7H3V10Z');icon.append(svg);
   const content=document.createElement('div');content.className='sales-map-branch-popup';
   const title=document.createElement('strong');title.textContent=branch.name;
   const address=document.createElement('p');address.textContent=branch.address;content.append(title,address);
   if(resident){const note=document.createElement('small');note.textContent=branch.note;content.append(note);}
   const key='branch:'+branch.id;
   const add=(origin:boolean)=>{
    setRouting(true);
    setStops(previous=>{
     const others=previous.filter(s=>s.key!==key);
     if(others.length>=MAX_ROUTE_STOPS)return previous;
     const stop:RouteStop={key,custom:true,label:branch.name,customer:category,address:branch.address,latitude:branch.latitude,longitude:branch.longitude,precision:branch.precision,reason:''};
     return origin?[stop,...others]:[...others,stop];
    });m.closePopup();
   };
   for(const [label,origin] of [['Usar como partida',true],['Adicionar à rota',false]] as const){
    const button=document.createElement('button');button.type='button';button.className='button';button.textContent=label;
    button.disabled=stops.length>=MAX_ROUTE_STOPS&&!stops.some(s=>s.key===key);button.onclick=()=>add(origin);content.append(button);
   }
   if(stops.length>=MAX_ROUTE_STOPS){const note=document.createElement('small');note.textContent='Limite de 10 paradas por rota.';content.append(note);}
   const name=document.createElement('span');name.textContent=branch.name;
   L.marker([branch.latitude,branch.longitude],{title:category+': '+branch.name,zIndexOffset:500,icon:L.divIcon({html:icon,className:'sales-map-branch-marker',iconSize:[30,30],iconAnchor:[15,15]})})
    .bindTooltip(name,{permanent:true,direction:'bottom',offset:[0,15],className:'sales-map-branch-label'+(resident?' sales-map-resident-label':'')})
    .bindPopup(content,{autoPan:false}).addTo(layer);
  }
  return()=>{layer.remove();};
 },[ready,stops]);
 function fit(){const m=map.current,L=lib.current;if(m&&L&&located.length)m.fitBounds(L.latLngBounds(located.map(e=>[e.location.latitude!,e.location.longitude!])),{padding:[85,65],maxZoom:14});}
 useEffect(()=>{
  const m=map.current,L=lib.current;if(!ready||!m||!L)return;
  const layer=L.layerGroup().addTo(m);
  const draw=()=>{
   layer.clearLayers();
   const detailed=m.getZoom()>=11,size=detailed?36:26;
   for(const group of clusterMapPoints(located,e=>m.latLngToLayerPoint([e.location.latitude!,e.location.longitude!]),65)){
    const groups=detailed?salesMapStatusGroups(group.items):salesMapGroups(group.items);
    const content=document.createElement('div');content.className='sales-map-marker-group';
    for(const [owner,items] of groups){
     const button=document.createElement('button');button.type='button';button.className='sales-map-pin'+(detailed?'':' sales-map-pin-compact');button.style.background=(salesMapOwners[owner]||salesMapOwners.Outro).color;
     button.style.color=owner==='Planejamento'?'#422006':'#fff';
     if(detailed)button.append(markerIcon(owner));
     const count=document.createElement('span');count.textContent=String(items.length);button.append(count);
     const workshopCount=items.filter(item=>!!item.row.workshop).length;
     button.title=owner+' · '+items.length+' OS'+(workshopCount?' · '+workshopCount+' com equipamento em oficina':'');button.setAttribute('aria-label',button.title);
     if(detailed){
     const programming=salesMapProgramming(items[0].row);
     const statusBadge=document.createElement('span');
     statusBadge.className='sales-map-programming-badge operation-status';statusBadge.classList.add(programming.status);
     statusBadge.title='Programação: '+programming.label;statusBadge.setAttribute('aria-hidden','true');
     button.title+=' · Programação: '+programming.label;button.setAttribute('aria-label',button.title);
     button.append(statusBadge);
     }
     if(workshopCount){
      const badge=document.createElement('span');badge.className='sales-map-workshop-badge';badge.setAttribute('aria-hidden','true');
      const icon=markerIcon('Outro');icon.querySelector('path')!.setAttribute('d','M14.7 6.3a5 5 0 0 0-6.4 6.4L3 18a2.1 2.1 0 0 0 3 3l5.3-5.3a5 5 0 0 0 6.4-6.4L14 13l-3-3 3.7-3.7Z');
      badge.append(icon);button.append(badge);
     }
     button.onclick=e=>{e.stopPropagation();setSelected(items.map(i=>salesOrderMapKey(i.row)));};
     content.append(button);
    }
    L.DomEvent.disableClickPropagation(content);
    L.marker(m.layerPointToLatLng([group.x,group.y]),{keyboard:false,icon:L.divIcon({html:content,className:'sales-map-marker',iconSize:[groups.length*(size+4)-4,size],iconAnchor:[(groups.length*(size+4)-4)/2,size/2]})}).addTo(layer);
   }
  };
  m.on('zoomend moveend',draw);
  if(!initiallyFramed.current&&located.length){initiallyFramed.current=true;fit();}
  draw();
  return()=>{m.off('zoomend moveend',draw);layer.remove();};
 },[ready,located]);
 function orderCard({row,location}:Entry){return <article key={salesOrderMapKey(row)} className="sales-map-order">
  <OrderDetailLink id={row.id} company={row.fields?.sourceCompany||row.company} number={String(row.fields?.number||row.id)}>OS-{row.fields?.number||row.id}</OrderDetailLink>
  <strong>{row.name}</strong><span>{row.fields?.equipment||'Equipamento não informado'}</span>
  {row.workshop&&<span className="sales-map-workshop-note"><Wrench size={15} aria-hidden="true"/><span>Equipamento em oficina · {row.workshop.name||'Oficina não informada'} · {row.workshop.label}</span></span>}
  {row.workshopComponents?.map(component=><small key={component.visit}>Somente componente em oficina: {component.name} · {component.workshop}</small>)}
  <span>{row.fields?.orderType||'Não informado'}</span>
  <span>{row.fields?.serviceType||'Não informado'}</span>
  <span className="sales-map-programming-note"><i className={'sales-map-programming-dot operation-status '+salesMapProgramming(row).status} aria-hidden="true"/>Programação: {salesMapProgramming(row).label}</span>
  <span>{salesMapOwner(row)} · {row.fields?.flowStatus||'Fluxo não informado'}</span>
  <span>R$ {row.amount.toLocaleString('pt-BR',{minimumFractionDigits:2})} · Entrega: {String(row.fields?.expected||row.date||'Não informada').split('-').reverse().join('/')}</span>
  <span>{location.address||location.reason}</span>
  {location.precision&&<small>{positionLabel(location.precision)}</small>}
  {routing&&validPoint(location.latitude,location.longitude)&&<button className="button" type="button" disabled={!stops.some(s=>s.key===location.key)&&stops.length>=MAX_ROUTE_STOPS} onClick={()=>setStops(previous=>previous.some(s=>s.key===location.key)?previous.filter(s=>s.key!==location.key):previous.length<MAX_ROUTE_STOPS?[...previous,{...location,label:`OS-${row.fields?.number||row.id}`,customer:row.name}]:previous)}>{stops.some(s=>s.key===location.key)?'Remover da rota':'Adicionar à rota'}</button>}
 </article>;}
 return <section className="sales-map" aria-label="Mapa das OSs de vendas">
  <div className="sales-map-toolbar"><div className="sales-map-legend">{Object.keys(salesMapOwners).filter(o=>o!=='Outro'||rows.some(r=>salesMapOwner(r)==='Outro')).map(owner=><span key={owner}><i style={{background:salesMapOwners[owner].color,color:owner==='Planejamento'?'#422006':'white'}}><OwnerIcon owner={owner}/></i>{owner}</span>)}<span className="sales-map-branch-key"><House size={17} aria-hidden="true"/>Estabelecimentos</span><span className="sales-map-resident-key"><House size={17} aria-hidden="true"/>Técnicos residentes</span><span><i className="sales-map-programming-legend"/>Borda: status da programação</span><span className="sales-map-workshop-key"><Wrench size={15} aria-hidden="true"/>Equipamento em oficina</span></div><button type="button" className="button" aria-pressed={routing} onClick={()=>setRouting(v=>!v)}><Route size={17}/>{routing?"Fechar rota":"Montar rota"}</button><button type="button" className="button" onClick={fit} disabled={!located.length}><LocateFixed size={17}/>Enquadrar OSs</button></div>
  <p role="status">{loading?'Carregando localizações…':error?'Localizações indisponíveis':located.length+' de '+rows.length+' OSs no mapa · '+missing.length+' sem localização'}</p>
  {error&&<div role="alert">{error} <button type="button" className="button" onClick={()=>setRetry(n=>n+1)}>Tentar novamente</button></div>}
  <div className="sales-map-layout"><div ref={canvas} className="sales-map-canvas"/>
  {(routing||!!chosen.length)&&<aside className="sales-map-selection" aria-label="OSs selecionadas no mapa"><>{routing&&<SalesMapRoute stops={stops} onChange={setStops} period={period} map={ready?map.current:null} lib={lib.current}/>}</><header><strong>{chosen.length} OSs selecionadas</strong><button type="button" className="button" aria-label="Fechar detalhes do mapa" onClick={()=>setSelected([])}><X size={18}/></button></header>{chosen.map(orderCard)}</aside>}</div>
  {!loading&&!error&&!rows.length&&<p>Nenhuma OS para os filtros selecionados.</p>}
  {!loading&&!error&&missing.length>0&&<details className="sales-map-missing"><summary>OSs sem localização ({missing.length})</summary><p>Estas OSs não possuem endereço com coordenadas válidas. As localizações cadastradas na programação são compartilhadas com este mapa.</p>{missing.map(orderCard)}</details>}
 </section>;
}
