export function orderClosingTask(task:{source_key?:string|null;action_name?:string|null}){return /^(manual:)?order-report-task:/.test(task.source_key||'')&&task.action_name?.trim().toLocaleLowerCase('pt-BR')==='efetuar fechamento';}
import {priceManager} from '../crm/price-manager';
export function operationTask(task:{source_key?:string}){return !!task.source_key?.startsWith('manual:schedule-operation:');}
export function proposalReviewTask(task:{source_key?:string;source_status?:string}){return !!task.source_key?.startsWith("manual:crm-review:")&&task.source_status==="Aguardando revisão";}
export function opportunityTask(task:{source_key?:string;processes?:{kind:string}[]}){return !!task.source_key?.startsWith('manual:merged-process:')||/^manual:crm-(opportunity|visit|review):/.test(task.source_key||'')||!!task.processes?.some(p=>p.kind==='opportunity'||p.kind==='proposal');}
export function lossAnalysisTask(task:{source_key?:string;source_status?:string;task_type?:string}){return !!task.source_key?.startsWith('manual:crm-loss:')||(task.task_type==='approval'&&task.source_status==='Aguardando análise da perda');}
export function manuallyCompletableTask(task:{source_key?:string;source_status?:string;action_name?:string|null;processes?:{kind:string}[]}){return !task.source_key?.startsWith('manual:order-process:')&&!orderClosingTask(task)&&!!task.source_key?.startsWith('manual:')&&!opportunityTask(task)&&!operationTask(task)&&!proposalReviewTask(task);}

export function taskCompletionAccess(task:{assigned_to?:string|null},email:string,account:any){
 const own=!!task.assigned_to&&task.assigned_to.trim().toLowerCase()===email.trim().toLowerCase();
 return {canComplete:own||priceManager(account),requiresCompletionConfirmation:!own};
}
