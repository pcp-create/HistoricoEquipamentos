"use client";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { X, CheckCheck, AlertTriangle } from "lucide-react";
import ChecklistAlertReview, {type AlertTaskDraft} from "./checklist-alert-review";
import {orderChecklistAlerts,orderAlertDocument,orderReviewSignature,reviewedOrderOperations} from "@/lib/service-scheduling/order-review";
import {pendingChecklistAlerts,validateAlertTaskGroups} from "@/lib/service-scheduling/checklist-alerts";
import ActionNotice from "./action-notice";
import OrderTaskWindow from "./order-task-window";
import OperationReviewWindow from "./operation-review-window";
import { operationNumber } from "@/lib/service-scheduling/operation-number";
import { statusNames } from "@/lib/service-scheduling/model";

export default function OrderOperationsReview({data,busy,error,mutate,onClose,dirtyOperations}:any) {
  const operations = [...(data.operations || [])].sort((a,b)=>Number(a.position)-Number(b.position));
  const [closingOpen,setClosingOpen]=useState(false);
  const [selected,setSelected] = useState<string>(operations[0]?.id || '');
  const [tab,setTab]=useState("operations");
  const [alertTasks,setAlertTasks]=useState<AlertTaskDraft[]>([]);
  const reviewed=reviewedOrderOperations(operations);
  const excluded=operations.filter(o=>!reviewed.includes(o));
  const alerts=orderChecklistAlerts(reviewed), alertDocument=orderAlertDocument(operations,data.orderReview);
  const previewAlerts=orderChecklistAlerts(excluded.filter(o=>o.status==='awaiting_review'));
  const pending=pendingChecklistAlerts(alertDocument,alerts);

  const concluded=reviewed.length>0&&data.orderReview?.signature===orderReviewSignature(operations)&&pending.length===0;
  let invalidTasks=false;
  try{validateAlertTaskGroups(pending,alertTasks,true,true);}catch{invalidTasks=true;}
  const dialog=useRef<HTMLDialogElement>(null);
  const sections=useRef(new Map<string,HTMLDivElement>());
  const [hasPendingEdits,setHasPendingEdits]=useState(false);
  const pendingEdits=useRef(new Set<string>());
  const dirtyKey='order-operations-review';
  useEffect(()=>{
    const element=dialog.current!;
    const overflow=document.body.style.overflow;
    element.showModal();document.body.style.overflow='hidden';
    return ()=>{element.close();document.body.style.overflow=overflow;dirtyOperations.delete(dirtyKey);};
  },[dirtyOperations]);
  const close=()=>{
    if(busy)return;
    if((pendingEdits.current.size||alertTasks.length)&&!window.confirm('Descartar as correções não salvas e fechar a revisão?'))return;
    dirtyOperations.delete(dirtyKey);onClose();
  };
  const trackScroll=()=>{
    if(tab!=="operations")return;
    const top=dialog.current!.getBoundingClientRect().top;
    const header=dialog.current!.querySelector('.order-review-heading')!.getBoundingClientRect().height;
    let active=operations[0]?.id;
    for(const o of operations){if((sections.current.get(o.id)?.getBoundingClientRect().top??Infinity)<=top+header+32)active=o.id;}
    if(active)setSelected(active);
  };
  return createPortal(<dialog ref={dialog} className="scheduling-page operation-review-window order-review-continuous" aria-label="Revisar operações da OS" onScroll={trackScroll} onCancel={e=>{e.preventDefault();close();}}>
    <header className="operation-review-header order-review-heading">
      <div className="order-review-heading-content"><h2>Revisar operações da OS</h2><p>{operations.length} operações · {operations.filter(o=>o.status==='awaiting_review').length} aguardando revisão · {operations.filter(o=>['reviewed','completed'].includes(o.status)).length} revisadas</p>
        <div className="order-review-controls"><label>Operação em revisão <select aria-label="Ir para operação" value={selected} onChange={e=>{const id=e.target.value;setSelected(id);setTab('operations');requestAnimationFrame(()=>{const container=dialog.current,section=sections.current.get(id),heading=container?.querySelector('.order-review-heading');if(container&&section&&heading)container.scrollTo({top:container.scrollTop+section.getBoundingClientRect().top-container.getBoundingClientRect().top-heading.getBoundingClientRect().height-12});});}}>
          {operations.map(o=><option key={o.id} value={o.id}>Operação {operationNumber(o.position)} · {statusNames[o.status]}</option>)}
        </select></label>
    <nav className="operation-review-tabs order-review-tabs" aria-label="Revisão da OS">
      <button type="button" aria-pressed={tab==='operations'} onClick={()=>setTab('operations')}>Operações</button>
      <button type="button" className={pending.length||previewAlerts.length?'review-tab-alerts':undefined} aria-pressed={tab==='alerts'} onClick={()=>setTab('alerts')}><AlertTriangle size={16}/>Alertas da OS ({alerts.length+previewAlerts.length})</button>
    </nav>
        </div>
      </div>
      <button type="button" aria-label="Fechar revisão" disabled={busy} onClick={close}><X size={20}/></button>
    </header>
    {error&&<ActionNotice type="error">{error}</ActionNotice>}

    <div hidden={tab!=="operations"}>
    {operations.map(o=><div key={o.id} ref={el=>{if(el)sections.current.set(o.id,el);else sections.current.delete(o.id);}} className="order-review-operation">
      <OperationReviewWindow embedded operation={o} data={data} busy={busy} dirty={false} error={error} mutate={mutate} onClose={close}
        onReportDirty={(value:boolean)=>{if(value)pendingEdits.current.add(o.id);else pendingEdits.current.delete(o.id);setHasPendingEdits(pendingEdits.current.size>0);if(pendingEdits.current.size)dirtyOperations.add(dirtyKey);else if(!alertTasks.length)dirtyOperations.delete(dirtyKey);}}/>
    </div>)}
    </div>
    <section hidden={tab!=="alerts"} className="order-review-alert-panel">
      {previewAlerts.length>0&&<div className="alert-task-summary" role="status">
        <strong>{previewAlerts.length} alerta(s) identificado(s) em operação(ões) aguardando revisão.</strong>
        <p>Salve os ajustes e conclua a revisão da operação para atribuir esses alertas a uma tarefa.</p>
        <ul>{previewAlerts.map(alert=><li key={`${alert.operationId}:${alert.stageId}:${alert.fieldId}`}>
          Operação {operationNumber(alert.operationPosition)} · {alert.stage} · {alert.label}: {alert.value}
          {alert.comment&&` · ${alert.comment}`}
        </li>)}</ul>
      </div>}
      {excluded.length>0&&<p className="alert-task-summary" role="status">Operações {excluded.map(o=>operationNumber(o.position)).join(', ')} pendentes: não serão incluídas no relatório anexado às tarefas. Somente as operações revisadas serão anexadas.</p>}
      <ChecklistAlertReview scope="order"  alerts={alerts} document={alertDocument} editable={data.canEditSettings&&!concluded} busy={busy||hasPendingEdits} users={data.users||[]} value={alertTasks} onChange={value=>{setAlertTasks(value);if(value.length||pendingEdits.current.size)dirtyOperations.add(dirtyKey);else dirtyOperations.delete(dirtyKey);}}/>
    </section>
    {closingOpen&&<OrderTaskWindow data={data} orderReview={{signature:orderReviewSignature(operations),alertTasks}} onClose={()=>setClosingOpen(false)} onCompleted={()=>{setAlertTasks([]);dirtyOperations.delete(dirtyKey);onClose();}}/>}
    <footer className="operation-review-footer order-review-finalize">
      {concluded?<strong>Revisão registrada. As tarefas incluem somente os relatórios das operações revisadas.</strong>:<>
        {excluded.length>0&&<span>{excluded.length} operação(ões) pendente(s) ficará(ão) fora do relatório anexo.</span>}
        {!reviewed.length&&<span>Revise ao menos uma operação para continuar.</span>}
        {pending.length>0&&<span>{pending.length} alerta(s) aguardando atribuição na aba Alertas da OS.</span>}
        {data.canEditSettings&&<button type="button" disabled={busy||!reviewed.length||invalidTasks||hasPendingEdits} onClick={async()=>{const saved=await mutate({action:'order_review',signature:orderReviewSignature(operations),alertTasks});if(saved){setAlertTasks([]);dirtyOperations.delete(dirtyKey);}}}><CheckCheck size={16}/>Concluir revisão da OS</button>}
      </>}
      {data.canEditSettings&&<button type="button" disabled={busy||!operations.length||excluded.length>0||invalidTasks||hasPendingEdits} onClick={()=>setClosingOpen(true)}><CheckCheck size={16}/>Concluir revisão e gerar fechamento</button>}
    </footer>
  </dialog>,document.body);
}
