import {database} from '../lib/db';
import {readFileSync,mkdirSync,writeFileSync} from 'node:fs';
const db=database(),c=await db.connect();
try{
 const candidates=(await c.query(`SELECT o.id,o.number,t.id task_id,t.status,t.order_company,t.order_id,
 (SELECT count(*)::int FROM crm_order_links l JOIN crm_proposals p ON p.id=l.proposal_id WHERE p.opportunity_id=o.id AND l.order_id IS NOT NULL) orders
 FROM crm_opportunities o JOIN web_tasks t ON t.source_key IN('manual:crm-opportunity:'||o.id,'manual:crm-visit:'||o.id)
 ORDER BY o.number`)).rows;
 console.log(JSON.stringify({processes:candidates.length,withOrders:candidates.filter(x=>x.orders>0).length,missingOrderLink:candidates.filter(x=>x.orders>0&&!x.order_id).map(x=>({opportunity:x.number,task:x.task_id}))}));
 if(!process.argv.includes('--validate')&&!process.argv.includes('--apply'))process.exitCode=0;
 else {
  await c.query('BEGIN READ WRITE');
  await c.query('SELECT pg_advisory_xact_lock(81021,1)');
  if(!(await c.query("SELECT to_regprocedure('refresh_commercial_task(uuid)') present")).rows[0].present){
   const sql=readFileSync('sql/148_commercial_task_continuity.sql','utf8').replace(/^BEGIN;/,'').replace(/COMMIT;\s*$/,'');
   await c.query(sql);
  }
  const before=(await c.query("SELECT * FROM web_tasks WHERE source_key LIKE 'manual:crm-%' OR source_key LIKE 'manual:schedule-operation:%' OR id IN(SELECT task_id FROM crm_task_opportunities)")).rows;
  const result=(await c.query('SELECT reconcile_commercial_processes() count')).rows[0];
  console.log(JSON.stringify({mode:process.argv.includes('--apply')?'apply':'rollback-validation',result}));
  if(process.argv.includes('--apply')){
   mkdirSync('../.m8/commercial-process-repair',{recursive:true});
   writeFileSync('../.m8/commercial-process-repair/before-'+Date.now()+'.json',JSON.stringify(before));
   await c.query('COMMIT');
  }else await c.query('ROLLBACK');
 }
}catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();await db.end();}
