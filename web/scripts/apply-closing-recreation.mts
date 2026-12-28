import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {database} from '../lib/db';

const name='166_recreate_cancelled_closings.sql';
const sql=readFileSync(`sql/${name}`,'utf8');
const checksum=createHash('sha256').update(sql).digest('hex');
const pool=database(),client=await pool.connect();
try{
 await client.query('BEGIN READ WRITE');
 await client.query("SET LOCAL lock_timeout='5s'");
 const applied=(await client.query('SELECT checksum FROM web_history_migrations WHERE name=$1',[name])).rows[0];
 if(applied){
  if(applied.checksum!==checksum)throw new Error('Checksum divergente para '+name);
 }else{
  await client.query(sql.replace(/^BEGIN;\s*/,'').replace(/COMMIT;\s*$/,''));
  await client.query('INSERT INTO web_history_migrations(name,checksum) VALUES($1,$2)',[name,checksum]);
 }
 await client.query(process.argv.includes('--apply')?'COMMIT':'ROLLBACK');
 console.log(applied?'Migração já aplicada.':process.argv.includes('--apply')?'Migração aplicada.':'Migração validada sem aplicar.');
}catch(error){await client.query('ROLLBACK');throw error;}
finally{client.release();await pool.end();}
