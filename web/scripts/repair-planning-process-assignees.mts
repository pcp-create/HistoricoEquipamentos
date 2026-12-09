import {database} from '../lib/db';
import {readFileSync,mkdirSync,writeFileSync} from 'node:fs';
const db=database(),c=await db.connect();
try{
 await c.query('BEGIN READ WRITE');await c.query('SELECT pg_advisory_xact_lock(81021,1)');
 const before=(await c.query('SELECT id,assigned_to,source_key,status,version FROM web_tasks ORDER BY id')).rows;
 await c.query(readFileSync('sql/150_planning_process_assignee.sql','utf8').replace(/^BEGIN;/,'').replace(/COMMIT;\s*$/,''));
 const opportunities=(await c.query(`SELECT p.opportunity_id FROM crm_order_links l JOIN crm_proposals p ON p.id=l.proposal_id
 LEFT JOIN m8_ordens_servico os ON os.company_id=l.company_id AND os.id_m8=l.order_id
 LEFT JOIN web_service_flow_owners f ON f.flow_status_id=os.status_lancamento_id
 WHERE l.order_id IS NOT NULL GROUP BY p.opportunity_id
 HAVING count(DISTINCT(l.company_id,l.order_id))=1 AND bool_and(coalesce(f.area='Planejamento' AND os.status NOT IN('Processado','Processada'),false))`)).rows;
 for(const o of opportunities)await c.query('SELECT refresh_commercial_task($1::uuid)',[o.opportunity_id]);
 const after=(await c.query('SELECT id,assigned_to,source_key,status,version FROM web_tasks ORDER BY id')).rows;
 const changed=after.filter(a=>before.find(b=>b.id===a.id)?.assigned_to!==a.assigned_to);
 for(const row of before.filter(b=>b.assigned_to==='atendimento@rjcompressores.com.br'||b.source_key?.startsWith('manual:order-report-task:'))){
  const current=after.find(a=>a.id===row.id);if(current?.assigned_to!==row.assigned_to||current?.status!==row.status)throw Error('Protected task changed: '+row.id);
 }
 if(changed.some(a=>a.assigned_to!=='atendimento2@rjcompressores.com.br'))throw Error('Unexpected recipient');
 if(process.argv.includes('--apply')){
  mkdirSync('../.m8/planning-assignee-repair',{recursive:true});writeFileSync('../.m8/planning-assignee-repair/before-'+Date.now()+'.json',JSON.stringify(before));
  await c.query('COMMIT');
 }else await c.query('ROLLBACK');
 console.log(JSON.stringify({applied:process.argv.includes('--apply'),opportunities:opportunities.length,changedTasks:changed.map(a=>a.id),anaProtected:before.filter(a=>a.assigned_to==='atendimento@rjcompressores.com.br').length}));
}catch(e){await c.query('ROLLBACK');throw e}finally{c.release();await db.end()}
