import "server-only";

/** Use the current appointment time, including any rescheduling, for visit tasks. */
export async function visitReminderDetails(client: { query: (...args: any[]) => Promise<any> }, task: { task_id: unknown; source_key?: string }) {
  if (!task.source_key?.startsWith('visit:')) return null;
  const result = await client.query(
    `SELECT v.scheduled_at,to_jsonb(v)->>'contact' contact,to_jsonb(v)->>'phone' phone FROM web_sales_visit_tasks vt JOIN web_sales_visits v ON v.id=vt.visit_id WHERE vt.task_id=$1 LIMIT 1`,
    [task.task_id],
  );
  return result.rows[0] || null;
}

export async function visitReminderTime(client: {query:(...args:any[])=>Promise<any>},task:{task_id:unknown;source_key?:string}){
 return (await visitReminderDetails(client,task))?.scheduled_at||null;
}
export function visitReminderContact(visit:{contact?:string;phone?:string}|null){
 if(!visit)return '';
 return `\nQuem receberá a visita: ${visit.contact?.trim()||'Não informado'}\nContato: ${visit.phone?.trim()||'Não informado'}`;
}
