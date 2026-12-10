import {database} from '../lib/db';
import {createReportClosing} from '../lib/crm/closings';
const db=database();
try{
 const rows=(await db.query(`SELECT t.id::text,t.order_company,t.order_id::text,(SELECT string_agg(n.description,E'\n\n' ORDER BY n.created_at) FROM web_task_notes n WHERE n.task_id=t.id AND NOT n.automatic) description,os.numero_sequencia,os.status os_status,cl.proposal_id FROM web_tasks t LEFT JOIN m8_ordens_servico os ON os.company_id=t.order_company AND os.id_m8=t.order_id LEFT JOIN crm_closings cl ON cl.company_id=t.order_company AND cl.order_id=t.order_id WHERE lower(trim(t.action_name))='efetuar fechamento' AND t.status<>'completed' ORDER BY t.id`)).rows;
 console.log('Candidatas',rows.map(({description,...r})=>r));
 if(process.argv.includes('--apply'))for(const row of rows){
  if(row.proposal_id){console.log('Existente',row.id);continue;}
  const c=await db.connect();try{
   await c.query('BEGIN READ WRITE');
   await c.query("SET LOCAL lock_timeout='5s'");
   const task=(await c.query("SELECT * FROM web_tasks WHERE id=$1 AND status<>'completed' AND lower(trim(action_name))='efetuar fechamento' FOR UPDATE",[row.id])).rows[0];
   if(!task)throw new Error('Tarefa mudou; conferir');
   if((await c.query('SELECT 1 FROM crm_task_opportunities WHERE task_id=$1',[row.id])).rows.length)throw new Error('Tarefa já vinculada a outro processo');
   const result=await createReportClosing(c,row.id,Number(row.order_company),row.order_id,row.description||'','Sistema');
   await c.query('COMMIT');console.log('Criado',row.id,result.id);
  }catch(e){await c.query('ROLLBACK');console.log('Falha',row.id,(e as Error).message);process.exitCode=1;}finally{c.release()}
 }
}finally{await db.end()}
