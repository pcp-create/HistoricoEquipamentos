import {database} from '../lib/db';
import {readFileSync} from 'node:fs';
import {hydrateProcessDeadlines} from '../lib/tasks/process-deadlines';
const db=database(),c=await db.connect();
try{
 await c.query('BEGIN READ WRITE');
 await c.query(readFileSync('sql/151_process_deadlines.sql','utf8').replace(/^BEGIN;/,'').replace(/COMMIT;\s*$/,''));
 const p=(await c.query('SELECT id::text FROM crm_proposals LIMIT 1')).rows[0];
 const o=(await c.query('SELECT id::text FROM crm_opportunities LIMIT 1')).rows[0];
 const v=(await c.query('SELECT id::text FROM web_sales_visits LIMIT 1')).rows[0];
 const os=(await c.query("SELECT company_id||':'||id_m8 id FROM m8_ordens_servico LIMIT 1")).rows[0];
 const tasks=[['proposal',p],['opportunity',o],['visit',v],['order',os]].filter(([,r])=>r).map(([kind,r]:any)=>({status:'pending',process_managed:true,processes:[{kind,id:r.id}]}));
 await hydrateProcessDeadlines(c,tasks);
 console.log('SQL e cálculo validados para',tasks.length,'tipos de processo.');
 if(process.argv.includes('--apply')){await c.query('COMMIT');console.log('Controle de prazos ativado, sem limites pré-configurados.');}
 else {await c.query('ROLLBACK');console.log('Validação revertida; nenhum dado alterado.');}
}catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();await db.end();}
