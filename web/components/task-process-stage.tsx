"use client";
import {processActions,processLabels} from '@/lib/tasks/process-flow';
import {ArrowUpRight} from 'lucide-react';

export default function TaskProcessStage({task,disabled}:{task:any;disabled:boolean}){
 return <div className="task-stage-field"><strong>Etapa do processo</strong>
  {!task.processes?.length?<small>Processo vinculado sem acesso disponível no CRM.</small>:task.processes.map((process:any)=><div key={process.kind+process.id} style={{border:'1px solid var(--border, #d5e2ee)',borderRadius:10,padding:12,marginTop:8,display:'grid',gap:8}}>
   <strong>{process.title}</strong>
   <span>{processLabels[process.stage]||process.stage}</span>
   <label>Continuar processo
    <select aria-label={`Continuar ${process.title}`} value="" disabled={disabled} onChange={e=>{if(e.target.value)window.location.assign(process.href);}}>
     <option value="">Selecione a próxima ação</option>
     {((process.kind==='operation'||process.kind==='order')?['Continuar execução / revisão / liberação da OS']:process.kind==='visit'?['Registrar / editar visita']:processActions(process.stage,process.kind)).map(action=><option key={action} value={action}>{action}</option>)}
    </select>
   </label>
   <a href={process.href}>Abrir processo <ArrowUpRight size={14}/></a>
  </div>)}
  {!task.processes?.some((p:any)=>p.kind==='opportunity'||p.kind==='proposal'||p.kind==='order')&&<TaskStartProposal task={task} disabled={disabled}/>}
  <small>A etapa acompanha o processo de origem. Continue pela tela correspondente para cumprir os requisitos da próxima etapa.</small>
 </div>;
}
export function TaskStartProposal({task,disabled}:{task:any;disabled:boolean}){
 if(task.task_type==='approval')return null;
 return <div className="task-proposal-action"><button type="button" className="button task-proposal-action-button" disabled={disabled} onClick={()=>{
  if(window.confirm('Para geração da proposta é necessário uma oportunidade. Você deseja criar a oportunidade?'))window.location.assign(`/crm?tab=opportunities&taskOpportunity=${task.id}`);
 }}>Proposta · continuar no CRM <ArrowUpRight size={16} aria-hidden="true"/></button></div>;
}
