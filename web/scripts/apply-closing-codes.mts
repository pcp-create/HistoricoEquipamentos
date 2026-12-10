import {readFileSync} from 'node:fs';
import {database} from '../lib/db';
const db=database(),c=await db.connect();try{
 await c.query('BEGIN READ WRITE');await c.query("SET LOCAL lock_timeout='5s'");
 await c.query(readFileSync('sql/157_closing_codes.sql','utf8').replace(/^BEGIN;\s*/,'').replace(/COMMIT;\s*$/,''));
 await c.query('SAVEPOINT validate_new_code');
 const probe=(await c.query(`INSERT INTO crm_proposals(id,opportunity_id,type_id,title,document,names,total_cents,created_by,updated_by) SELECT gen_random_uuid(),p.opportunity_id,p.type_id,p.title,p.document,p.names,p.total_cents,'Sistema','Sistema' FROM crm_proposals p JOIN crm_closings cl ON cl.proposal_id=p.id LIMIT 1 RETURNING proposal_code`)).rows[0];
 if(probe&&!/^FEC[0-9]{4,}$/.test(probe.proposal_code))throw new Error('Prefixo de novo fechamento inválido');
 await c.query('ROLLBACK TO SAVEPOINT validate_new_code');
 const result=await c.query('SELECT p.proposal_code,cl.order_id FROM crm_closings cl JOIN crm_proposals p ON p.id=cl.proposal_id ORDER BY p.proposal_code');
 await c.query(process.argv.includes('--apply')?'COMMIT':'ROLLBACK');console.log({applied:process.argv.includes('--apply'),closings:result.rows});
}catch(e){await c.query('ROLLBACK');throw e}finally{c.release();await db.end()}
