"use client";
import {useEffect,useId,useRef,useState} from 'react';
import {ChevronDown,Search} from 'lucide-react';
export default function PartsMultiSelect({label,ariaLabel,all,options,value,onChange}:{label:string;ariaLabel:string;all:string;options:string[];value:string[];onChange:(value:string[])=>void}){
 const [open,setOpen]=useState(false),[query,setQuery]=useState('');
 const root=useRef<HTMLDivElement>(null),trigger=useRef<HTMLButtonElement>(null),search=useRef<HTMLInputElement>(null),id=useId();
 useEffect(()=>{if(!open)return;search.current?.focus();const outside=(e:PointerEvent)=>{if(!root.current?.contains(e.target as Node))setOpen(false);};document.addEventListener('pointerdown',outside);return()=>document.removeEventListener('pointerdown',outside);},[open]);
 const normalize=(s:string)=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
 const matches=options.filter(s=>normalize(s).includes(normalize(query)));
 return <div className="parts-multi" ref={root} onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget as Node))setOpen(false);}} onKeyDown={e=>{if(e.key==='Escape'&&open){e.preventDefault();e.stopPropagation();setOpen(false);trigger.current?.focus();}}}>
 <span>{label}</span><button type="button" className="parts-multi-trigger" ref={trigger} aria-label={ariaLabel} aria-expanded={open} aria-controls={id} onClick={()=>{setQuery('');setOpen(v=>!v);}}><span>{value.length?`${value.length} selecionado${value.length>1?'s':''}`:all}</span><ChevronDown size={16}/></button>
 {open&&<div className="parts-multi-panel" id={id}><div className="parts-multi-search"><Search size={16}/><input ref={search} aria-label={`Buscar ${label.toLowerCase()}`} placeholder="Buscar…" value={query} onChange={e=>setQuery(e.target.value)}/></div><div className="parts-multi-list">{matches.map(option=><label key={option}><input type="checkbox" checked={value.includes(option)} onChange={e=>onChange(e.target.checked?[...value,option]:value.filter(v=>v!==option))}/><span>{option}</span></label>)}{!matches.length&&<p>Nenhuma opção encontrada.</p>}</div><div className="parts-multi-footer"><button type="button" onClick={()=>onChange([])}>{all} / limpar seleção</button><button type="button" onClick={()=>{setOpen(false);trigger.current?.focus();}}>Concluir</button></div></div>}
 </div>;
}
