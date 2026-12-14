import 'server-only';

/** Use recorded stage entries, never unrelated updates to the task. */
export async function hydrateTaskTiming(db:any,tasks:any[]) {
 const visible=tasks.filter(t=>!t.redacted);
 if(!visible.length)return;
 const {rows}=await db.query(`SELECT t.id::text,
  coalesce(period.entered_at,note.created_at,t.created_at) stage_since,
  coalesce(period.historical_start_unknown,false) stage_start_unknown
  FROM web_tasks t
  LEFT JOIN LATERAL (SELECT entered_at,historical_start_unknown FROM web_task_process_stages WHERE task_id=t.id ORDER BY entered_at DESC,id DESC LIMIT 1) period ON true
  LEFT JOIN LATERAL (SELECT created_at FROM web_task_notes WHERE task_id=t.id AND title='Etapa alterada' ORDER BY created_at DESC,id DESC LIMIT 1) note ON true
  WHERE t.id=ANY($1::bigint[])`,[visible.map(t=>t.id)]);
 const byId=new Map(rows.map((r:any)=>[String(r.id),r]));
 for(const task of visible){const row:any=byId.get(String(task.id));if(row){task.stage_since=row.stage_since;task.stage_start_unknown=row.stage_start_unknown;}}
}
