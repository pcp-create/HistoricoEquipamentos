"use client";
import {useEffect,useState} from 'react';
import {Clock3,Hourglass} from 'lucide-react';
import {elapsedTime} from '../lib/crm/proposal-timing';

export default function TaskTiming({task}:{task:{created_at?:string;completed_at?:string;status?:string;stage_since?:string;stage_start_unknown?:boolean;redacted?:boolean}}){
 const [now,setNow]=useState(NaN);
 useEffect(()=>{setNow(Date.now());const timer=setInterval(()=>setNow(Date.now()),60000);return()=>clearInterval(timer);},[]);
 if(task.redacted)return null;
 const end=task.status==='completed'?Date.parse(task.completed_at||''):now;
 const total=elapsedTime(task.created_at,end);
 const stage=elapsedTime(task.stage_since,end);
 return <div className="task-timing" aria-label="Tempos da tarefa">
  <span title="Tempo total da tarefa, da criação até a conclusão" aria-label={`Tempo total da tarefa: ${total}`}><Clock3 size={14} aria-hidden="true"/>{total}</span>
  <span className="task-stage-time" title={task.stage_start_unknown?'Tempo desde o início do acompanhamento; entrada histórica na etapa desconhecida':'Tempo na etapa atual'} aria-label={`Tempo na etapa atual: ${stage}${task.stage_start_unknown?' (desde o início do acompanhamento)':''}`}><Hourglass size={14} aria-hidden="true"/>{task.stage_start_unknown?'≥ ':''}{stage}</span>
 </div>;
}
