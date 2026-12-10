import {readFileSync} from 'node:fs';
import {database} from '../lib/db';
import {hydrateTaskProcesses} from '../lib/tasks/process-store';
import {hydrateProcessDeadlines} from '../lib/tasks/process-deadlines';
const pool=database(),c=await pool.connect();
try{
 await c.query('BEGIN READ WRITE');await c.query("SET LOCAL lock_timeout='5s'");
 if((await c.query("select to_regclass('public.crm_closings') name")).rows[0].name)throw new Error('Schema já existe; não repetir migrações');
 for(const name of ['154_crm_closings','155_closing_task_continuity','156_cancelled_commercial_tasks']){
  await c.query(readFileSync(`sql/${name}.sql`,'utf8').replace(/^BEGIN;\s*/,'').replace(/COMMIT;\s*$/,''));
 }
 const {rows:[admin]}=await c.query("select email from web_user_access where enabled and role='admin' limit 1");
 const tasks=(await c.query("select * from web_tasks where status<>'completed'")).rows;
 await hydrateTaskProcesses(c,tasks,admin.email);await hydrateProcessDeadlines(c,tasks);
 await c.query('COMMIT');console.log(`Migrações aplicadas; ${tasks.length} tarefas com processos e prazos carregados.`);
}catch(e){await c.query('ROLLBACK');throw e}finally{c.release();await pool.end()}
