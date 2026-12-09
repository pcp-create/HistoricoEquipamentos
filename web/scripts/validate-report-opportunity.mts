import {database} from '../lib/db';
import {createReportOpportunity} from '../lib/crm/report-opportunity';
const db=database(),c=await db.connect();
try{
 await c.query('BEGIN READ WRITE');
 const task=(await c.query(`SELECT t.id,t.order_company,t.order_id,t.created_by FROM web_tasks t JOIN m8_ordens_servico os ON os.company_id=t.order_company AND os.id_m8=t.order_id
 JOIN web_customer_registry r ON r.person_id=os.cliente_id AND r.company_id=os.company_id
 JOIN web_user_access u ON u.email=r.seller_user AND u.enabled
 WHERE t.source_key LIKE 'manual:order-report-task:%' AND lower(t.action_name)='gerar orçamento'
 AND NOT EXISTS(SELECT 1 FROM crm_task_opportunities l WHERE l.task_id=t.id) LIMIT 1`)).rows[0];
 if(!task)throw Error('Nenhuma tarefa elegível para validação transacional.');
 const id=await createReportOpportunity(c,String(task.id),task.order_company,String(task.order_id),'Validação transacional; será revertida.',task.created_by);
 const link=(await c.query('SELECT count(*) n FROM crm_task_opportunities WHERE task_id=$1 AND opportunity_id=$2',[task.id,id])).rows[0];
 if(Number(link.n)!==1)throw Error('Vínculo inválido.');
 await c.query('ROLLBACK');console.log('Criação e vínculo validados no esquema real. Transação revertida, sem oportunidade criada.');
}catch(e){await c.query('ROLLBACK');console.error((e as Error).message);process.exitCode=1;}finally{c.release();await db.end();}
