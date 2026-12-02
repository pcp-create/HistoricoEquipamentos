export function operationTask(task:{source_key?:string}){return !!task.source_key?.startsWith('manual:schedule-operation:');}
export function proposalReviewTask(task:{source_key?:string;source_status?:string}){return !!task.source_key?.startsWith("manual:crm-review:")&&task.source_status==="Aguardando revisão";}
export function manuallyCompletableTask(task:{source_key?:string;source_status?:string}){return !!task.source_key?.startsWith('manual:')&&!operationTask(task)&&!proposalReviewTask(task);}
