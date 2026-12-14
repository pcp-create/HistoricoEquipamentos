export function taskCode(task:{id:string|number;parent_task_id?:string|number|null;operation_position?:number|null}){
 return task.parent_task_id && task.operation_position != null ? `${task.parent_task_id}/${String(task.operation_position).padStart(2,'0')}` : String(task.id);
}
