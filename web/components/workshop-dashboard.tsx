'use client';
import {useState} from 'react';
import ActionNotice from './action-notice';
import WorkshopValue from './workshop-value';
import {ArrowUpRight,Clock3,AlertTriangle,Download} from 'lucide-react';
import {daysInWorkshop,stages,workshopAgeColors,workshopAgeBand} from '@/lib/workshop/model';
const colors=workshopAgeColors;
const date=(v:string)=>v?String(v).slice(0,10).split('-').reverse().join('/'):'Não informada';
const bands=(external:boolean)=>external?['Até 7 dias','8 a 15 dias','16 a 30 dias','Mais de 30 dias']:['Até 15 dias','16 a 30 dias','31 a 50 dias','Mais de 50 dias'];
const bucket=workshopAgeBand;
type Bar={id:string;label:string;value:number;color:string};
function Chart({title,items,selected,onSelect}:{title:string;items:Bar[];selected:string;onSelect:(id:string)=>void}){
 const max=Math.max(1,...items.map(i=>i.value));
 return <section className="ws-chart"><h3>{title}</h3><p>Clique em uma barra para filtrar a lista.</p><div className="ws-chart-bars">{items.map(i=><button key={i.id} aria-pressed={selected===i.id} onClick={()=>onSelect(selected===i.id?'':i.id)} className={selected===i.id?'active':''} aria-label={`${i.label}: ${i.value}`}><span className="ws-chart-label">{i.label}</span><span className="ws-chart-track"><span style={{width:`${i.value/max*100}%`,background:i.color}}/></span><b>{i.value}</b></button>)}</div>{!items.length&&<p className="ws-empty">Nenhum registro neste filtro.</p>}</section>;
}
export function WorkshopAttentionSummary({visits,components=false}:{visits:any[];components?:boolean}){
 const today=new Date().toLocaleDateString('en-CA',{timeZone:'America/Sao_Paulo'});
 return <section className="ws-attention-summary" aria-label="Atenção da oficina"><div className="ws-analytics-summary"><div><span className="ws-eyebrow">{components?'COMPONENTES EM OFICINA • POR TEMPO':'MÁQUINAS EM OFICINA • POR TEMPO'}</span><h2>O que precisa de atenção hoje</h2><p>Entradas abertas, prazos e permanência. A lista atual continua ordenada pelo maior tempo na oficina.</p></div><div className="ws-analytics-total"><strong>{visits.length}</strong><span>{components?'componentes na oficina':'máquinas na oficina'}</span></div></div><div className="ws-attention"><span><AlertTriangle size={17}/><b>{visits.filter(v=>v.expected_at&&String(v.expected_at).slice(0,10)<today).length}</b> previsões de saída vencidas</span><span><Clock3 size={17}/><b>{visits.filter(v=>daysInWorkshop(v.entered_at)>50).length}</b> há mais de 50 dias</span><span><b>{visits.filter(v=>!v.expected_at).length}</b> sem previsão</span></div></section>;
}
export default function WorkshopDashboard({visits,external=false,externalRows,onOpen,hideSummary=false,components=false}:{components?:boolean;visits:any[];external?:boolean;externalRows?:any[];hideSummary?:boolean;onOpen:(v:any,external?:boolean,record?:any)=>void}){
 const [status,setStatus]=useState(''),[age,setAge]=useState(''),[supplier,setSupplier]=useState('');
 const [exporting,setExporting]=useState(false),[exportError,setExportError]=useState('');
 const today=new Date().toLocaleDateString('en-CA',{timeZone:'America/Sao_Paulo'});
 const rows=external?externalRows??visits.flatMap(v=>(v.external||[]).filter((e:any)=>!e.returned_at).map((e:any)=>({...e,machine:v}))):visits.map(v=>({...v,machine:v}));
 const items=rows.map(r=>({...r,days:daysInWorkshop(external?r.sent_at:r.entered_at),late:!!r.expected_at&&String(r.expected_at).slice(0,10)<today,status:external?(r.status||'repair'):r.effective_stage}));
 const labels=external?[{id:'approval',label:'Aguardando aprovação',color:'#bd8624'},{id:'quotation',label:'Aguardando orçamento',color:'#97702c'},{id:'repair',label:'Em conserto',color:'#237ca3'},{id:'ready',label:'Pronto para retorno',color:'#239564'}]:stages;
 const suppliers=[...new Set<string>(items.map(i=>i.supplier||'Não informado'))];
 const visible=items.filter(r=>(!status||r.status===status)&&(!age||String(bucket(r.days,external))===age)&&(!supplier||(r.supplier||'Não informado')===supplier)).sort((a,b)=>b.days-a.days||String(a.id).localeCompare(String(b.id)));
 async function exportExcel(){
  if(exporting||!visible.length)return;
  setExporting(true);setExportError('');
  try{
   const XLSX=await import('xlsx');
   const data=visible.map(r=>{
    const m=r.machine,f=m.financial;
    const value=(key:'approved'|'quotation'|'cost')=>f?.breakdown?.[key]?.total??(f?.breakdown?null:!f?null:(key==='approved'&&f.kind==='sale'||key==='cost'&&f.kind==='cost')?f.total:f.unlinked?null:0);
    return {
     'Dias':r.days,'Cliente':m.client||'Cliente não vinculado','Código do equipamento':m.equipment_id||'',
     'Equipamento':m.name||'','Modelo':m.model||'','Série':m.serial||'','Oficina':m.workshop||'',
     ...(external?{'Componente':r.component||'','Fornecedor':r.supplier||''}:{}),
     'Status':labels.find(s=>s.id===r.status)?.label||r.status||'',
     'Previsão':r.expected_at?date(r.expected_at):'','Previsão vencida':r.late?'Sim':'Não',
     ...(!external?{'Quantidade de OSs':m.orders.length,'Quantidade de tarefas':m.tasks.length,
      'Componente em terceiro':m.external?.some((e:any)=>!e.returned_at)?'Sim':'Não',
      'Aprovado (R$)':value('approved'),'Em orçamento (R$)':value('quotation'),'Custo (R$)':value('cost'),
      'Equipamento vinculado':m.equipment_id?'Sim':'Não',
      'Valores não informados':!f||f.missing||Object.values(f.breakdown||{}).some((v:any)=>v.missing>0)?'Sim':'Não'}:{})
    };
   });
   const sheet=XLSX.utils.json_to_sheet(data),book=XLSX.utils.book_new();
   const headers=Object.keys(data[0]);
   sheet['!cols']=headers.map(h=>({wch:h==='Equipamento'?60:h==='Cliente'?40:24}));
   if(sheet['!ref'])sheet['!autofilter']={ref:sheet['!ref']};
   headers.forEach((h,c)=>{if(h.endsWith('(R$)'))data.forEach((_,r)=>{const cell=sheet[XLSX.utils.encode_cell({r:r+1,c})];if(cell?.t==='n')cell.z='#,##0.00';});});
   XLSX.utils.book_append_sheet(book,sheet,'Acompanhamento');
   XLSX.writeFile(book,(external?'envios':components?'componentes':'maquinas')+'-para-acompanhar.xlsx',{compression:true});
  }catch{setExportError('Não foi possível exportar a lista para Excel. Tente novamente.');}
  finally{setExporting(false);}
 }
 return <div className="ws-analytics">{!hideSummary&&<><div className="ws-analytics-summary"><div><span className="ws-eyebrow">{external?'EQUIPAMENTOS E PEÇAS EM TERCEIROS':components?'COMPONENTES EM OFICINA • POR TEMPO':'MÁQUINAS EM OFICINA • POR TEMPO'}</span><h2>{external?'Acompanhe os retornos e fornecedores':'O que precisa de atenção hoje'}</h2><p>{external?'Somente envios ainda sem retorno. A situação abaixo corresponde à etapa do conserto externo.':'Somente máquinas com entrada aberta. Etapas atuais e tempo total de permanência.'}</p></div><div className="ws-analytics-total"><strong>{items.length}</strong><span>{external?'componentes fora':'máquinas na oficina'}</span></div></div>
 <div className="ws-attention"><span><AlertTriangle size={17}/><b>{items.filter(i=>i.late).length}</b> {external?'retornos vencidos':'previsões de saída vencidas'}</span><span><Clock3 size={17}/><b>{items.filter(i=>bucket(i.days,external)===3).length}</b> há mais de {external?30:50} dias</span><span><b>{items.filter(i=>!i.expected_at).length}</b> sem previsão</span></div></>}
 <div className="ws-analytics-grid"><div className="ws-charts"><Chart title={external?'Status dos consertos externos':'Quantidade por status do serviço'} items={labels.map(s=>({...s,value:items.filter(i=>i.status===s.id).length})).sort((a,b)=>b.value-a.value)} selected={status} onSelect={setStatus}/><Chart title={external?'Tempo em terceiros':'Tempo de permanência na oficina'} items={bands(external).map((label,index)=>({id:String(index),label,color:colors[index],value:items.filter(i=>bucket(i.days,external)===index).length}))} selected={age} onSelect={setAge}/>{external&&<Chart title="Quantidade por fornecedor" items={suppliers.map(s=>({id:s,label:s,color:'#315d86',value:items.filter(i=>(i.supplier||'Não informado')===s).length})).sort((a,b)=>b.value-a.value)} selected={supplier} onSelect={setSupplier}/>}</div>
 <section className="ws-priority"><header><div><h3>{external?'Envios para acompanhar':components?'Componentes para acompanhar':'Máquinas para acompanhar'}</h3><p>Maior tempo primeiro · {visible.length} de {items.length}</p></div><div className="ws-priority-actions"><button type="button" onClick={()=>void exportExcel()} disabled={exporting||!visible.length}><Download size={16}/>{exporting?'Exportando…':'Exportar Excel'}</button>{(status||age||supplier)&&<button onClick={()=>{setStatus('');setAge('');setSupplier('');}}>Limpar filtros</button>}</div></header>{exportError&&<ActionNotice type="error" onClose={()=>setExportError('')}>{exportError}</ActionNotice>}<div className="ws-priority-scroll"><table><thead><tr><th>Dias</th><th>{external?'Componente / máquina':'Cliente / equipamento'}</th><th>{external?'Fornecedor / retorno':'Status / previsão'}</th>{!external&&<th>Valor envolvido</th>}<th aria-label="Abrir ficha"/></tr></thead><tbody>{visible.map(r=><tr key={r.id}><td><span className="ws-days-badge" style={{background:colors[bucket(r.days,external)]}}>{r.days}</span></td><td><button className="ws-priority-link" onClick={()=>onOpen(r.machine,external,r)}>{external?r.component:r.machine.client||'Cliente não vinculado'}</button><small>{r.machine.equipment_id?r.machine.equipment_id+' - ':'Vínculo pendente · '}{r.machine.name}</small><small>{r.machine.model} · {r.machine.serial||'Sem série'}</small><small>{external?r.machine.client:r.machine.workshop}</small></td><td><strong>{external?r.supplier:labels.find(s=>s.id===r.status)?.label}</strong>{external&&<small>{labels.find(s=>s.id===r.status)?.label}</small>}<small className={r.late?'ws-overdue':''}>{r.late?'Vencida: ':'Previsão: '}{date(r.expected_at)}</small>{!external&&r.machine.external?.some((e:any)=>!e.returned_at)&&<small>Componente em terceiro</small>}{!external&&<small>{r.machine.orders.length} OS · {r.machine.tasks.length} tarefa(s)</small>}</td>{!external&&<td><WorkshopValue financial={r.machine.financial}/></td>}<td><button className="ws-icon" aria-label={`Abrir ${external?r.component:r.machine.equipment_id}`} onClick={()=>onOpen(r.machine,external,r)}><ArrowUpRight size={16}/></button></td></tr>)}</tbody></table>{!visible.length&&<p className="ws-empty">Nenhum registro nesta seleção.</p>}</div></section></div>
 </div>;
}
