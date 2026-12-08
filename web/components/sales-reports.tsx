"use client";
import {useRef,useState} from 'react';
import {ChevronDown,FileText,Package,X} from 'lucide-react';
import type {Detail} from '@/lib/sales-projection/model';
import OrderCommentsReport from './order-comments-report';
import PartsReport from './schedule-parts-report';
import './sales-reports.css';
export default function SalesReports({rows,period,disabled}:{rows:Detail[];period:string;disabled:boolean}){
 const menu=useRef<HTMLDetailsElement>(null),dialog=useRef<HTMLDialogElement>(null);
 const [selection,setSelection]=useState<{period:string;keys:string[]}|null>(null);
 function open(){setSelection({period,keys:[...new Set(rows.filter(r=>r.kind==='salesPending').map(r=>`${r.fields?.sourceCompany||r.company}:${r.id}`))]});if(menu.current)menu.current.open=false;dialog.current?.showModal();}
 return <><details className="sales-reports-menu" ref={menu}><summary className="button"><FileText size={16}/> Relatórios <ChevronDown size={16}/></summary><div className="sales-reports-options"><OrderCommentsReport rows={rows} period={period} disabled={disabled}/><button className="button" disabled={disabled||!rows.some(r=>r.kind==='salesPending')} onClick={open}><Package size={16} aria-hidden="true"/> Relatório de peças</button></div></details>
 <dialog className="sales-parts-dialog" ref={dialog} onClose={()=>setSelection(null)}><div className="sales-parts-toolbar"><button type="button" className="button sales-parts-close" onClick={()=>dialog.current?.close()}><X size={18}/> Fechar</button></div><div className="sales-parts-body">{selection&&<PartsReport sales={selection}/>}</div></dialog></>;
}
