import {priceManager} from '../crm/price-manager';
export function operationTask(task:{source_key?:string}){return !!task.source_key?.startsWith('manual:schedule-operation:');}
export function proposalReviewTask(task:{source_key?:string;source_status?:string}){return !!task.source_key?.startsWith("manual:crm-review:")&&task.source_status==="Aguardando revisão";}
export function manuallyCompletableTask(task:{source_key?:string;source_status?:string}){return !!task.source_key?.startsWith('manual:')&&!operationTask(task)&&!proposalReviewTask(task);}

export function taskCompletionAccess(task:{assigned_to?:string|null},email:string,account:any){
 const own=!!task.assigned_to&&task.assigned_to.trim().toLowerCase()===email.trim().toLowerCase();
 return {canComplete:own||priceManager(account),requiresCompletionConfirmation:!own};
}
