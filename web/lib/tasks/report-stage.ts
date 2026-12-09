/** The review action belongs to the follow-up task, not to the parent OS flow. */
export function reportTaskStage(task: {
 source_key?:string|null; action_name?:string|null; process_managed?:boolean;
 processes?:{kind:string}[];
}): string|null {
 if(!/^(manual:)?order-report-task:/.test(task.source_key||'') || task.process_managed ||
    task.processes?.some(p=>p.kind==='opportunity'||p.kind==='proposal'))return null;
 return task.action_name?.trim() || null;
}
