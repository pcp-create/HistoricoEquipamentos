import 'server-only';
import {CrmError} from './model';
/** One persisted OS identity; operation tasks remain children throughout closing. */
export async function primaryOrderTask(c:any,company:number,orderId:string){
 const id=(await c.query('SELECT ensure_order_process_task($1::integer,$2::bigint,$3) id',[company,orderId,'Sistema'])).rows[0].id;
 const task=(await c.query('SELECT * FROM web_tasks WHERE id=$1 FOR UPDATE',[id])).rows[0];
 if((await c.query('SELECT 1 FROM crm_closings WHERE task_id=$1',[task.id])).rows.length)throw new CrmError('A tarefa principal já acompanha outro fechamento. Confira o processo vinculado.');
 return task;
}
