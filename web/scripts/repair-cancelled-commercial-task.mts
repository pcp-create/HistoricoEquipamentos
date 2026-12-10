// Apply the independent cancellation rule and reconcile one task atomically.
// Usage: node --env-file=.env.local --conditions=react-server --import tsx scripts/repair-cancelled-commercial-task.mts 3171 --apply
import {readFileSync} from 'node:fs';
import {database} from '../lib/db';
const taskId=Number(process.argv[2]);
if(!Number.isSafeInteger(taskId)||taskId<=0)throw new Error('Informe o ID da tarefa');
const pool=database(),c=await pool.connect();
try{
 await c.query('BEGIN READ WRITE');
 await c.query("SET LOCAL lock_timeout='5s'");
 const {rows:[task]}=await c.query(`SELECT t.id,t.status,o.id opportunity_id,o.status opportunity_status FROM web_tasks t JOIN crm_opportunities o ON t.source_key IN('manual:crm-opportunity:'||o.id,'manual:crm-visit:'||o.id) OR EXISTS(SELECT 1 FROM crm_task_opportunities l WHERE l.task_id=t.id AND l.opportunity_id=o.id) WHERE t.id=$1 FOR UPDATE OF t,o`,[taskId]);
 if(!task || task.opportunity_status!=='cancelled')throw new Error('Tarefa sem oportunidade cancelada');
 await c.query(readFileSync('sql/156_cancelled_commercial_tasks.sql','utf8').replace(/^BEGIN;\s*/,'').replace(/COMMIT;\s*$/,''));
 const {rows:[result]}=await c.query('SELECT refresh_commercial_task($1::uuid) id',[task.opportunity_id]);
 if(Number(result.id)!==taskId)throw new Error('Tarefa não é a tarefa principal do processo');
 const {rows:[after]}=await c.query('SELECT id,status,source_resolved,completed_at FROM web_tasks WHERE id=$1',[taskId]);
 if(after.status!=='completed'||!after.source_resolved)throw new Error('Processo ainda possui vínculo ativo; alteração revertida');
 await c.query(process.argv.includes('--apply')?'COMMIT':'ROLLBACK');
 console.log({applied:process.argv.includes('--apply'),task:after});
} catch(e){await c.query('ROLLBACK');throw e}finally{c.release();await pool.end()}
