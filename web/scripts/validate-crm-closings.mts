// Run with node --env-file=.env.local --conditions=react-server --import tsx.
// Schema and query validation only; always rolls back, never sends ERP writes.
import {readFileSync} from 'node:fs';
import {database} from '../lib/db';
import {listCrm,crmOverview} from '../lib/crm/store';
import {crmAnalytics} from '../lib/crm/analytics';
import {closingOrderChoices} from '../lib/crm/closings';
const pool=database(),c=await pool.connect(),g=globalThis as any;
try{
 await c.query('BEGIN READ WRITE');
 await c.query("SET LOCAL lock_timeout='5s'");
 for(const file of ['154_crm_closings','155_closing_task_continuity'])await c.query(readFileSync(`sql/${file}.sql`,'utf8').replace(/^BEGIN;\s*/, '').replace(/COMMIT;\s*$/,''));
 g.historyPool={query:c.query.bind(c)};
 const list=await listCrm('closings');
 await listCrm('proposals');await listCrm('opportunities');await crmOverview();await crmAnalytics();await closingOrderChoices('','1');
 console.log(`Schema e consultas validados; ${list.total} fechamentos de teste. Todas as alterações serão revertidas.`);
}finally{g.historyPool=pool;await c.query('ROLLBACK');c.release();await pool.end();}
