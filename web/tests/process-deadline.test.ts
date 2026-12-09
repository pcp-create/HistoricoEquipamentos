import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {readFileSync} from 'node:fs';
import {processDeadline} from '../lib/tasks/deadline';
import {taskColumn} from '../lib/tasks/kanban';
import {businessMilliseconds} from '../lib/crm/business-time';
test('business deadlines share CRM clock, including weekends and São Paulo midnight',()=>{
 const start='2026-12-05T02:00:00Z';
 assert.equal(processDeadline(start,120),'2026-12-07T04:00:00.000Z');
 assert.equal(processDeadline(start,120,'elapsed'),'2026-12-05T04:00:00.000Z');
 for(const minutes of [1,60,1440,3000]){const end=processDeadline(start,minutes)!;assert.equal(businessMilliseconds(Date.parse(start),Date.parse(end)),minutes*60000);}
 assert.equal(processDeadline(start,null),null);assert.equal(processDeadline('bad',60),null);
 assert.equal(taskColumn({status:'pending',process_deadline_managed:true,due_at:'2020-01-01T00:00:00Z'}),'overdue');
 assert.equal(taskColumn({status:'pending',process_deadline_managed:true,due_at:null,kanban_column:'overdue',due_date:'2020-01-01'}),'pending');
 assert.equal(taskColumn({status:'completed',process_deadline_managed:true,due_at:'2020-01-01T00:00:00Z'}),'completed');
});
test('OS flow clock resets only on an actual transition and preserves periods',async()=>{
 const db=new PGlite();try{
 await db.exec(`CREATE ROLE anon;CREATE ROLE authenticated;CREATE TABLE m8_ordens_servico(company_id int,id_m8 bigint,status_lancamento_id bigint);INSERT INTO m8_ordens_servico VALUES(1,15683,7);`);
 await db.exec(readFileSync(new URL('../sql/151_process_deadlines.sql',import.meta.url),'utf8'));
 const first=(await db.query<any>('SELECT * FROM web_service_flow_periods')).rows[0];assert.equal(first.historical_start_unknown,true);
 await db.exec('UPDATE m8_ordens_servico SET status_lancamento_id=7');assert.equal((await db.query('SELECT * FROM web_service_flow_periods')).rows.length,1);
 await db.exec('UPDATE m8_ordens_servico SET status_lancamento_id=8');
 const rows=(await db.query<any>('SELECT * FROM web_service_flow_periods ORDER BY id')).rows;assert.equal(rows.length,2);assert.ok(rows[0].exited_at);assert.equal(rows[1].exited_at,null);assert.equal(rows[1].historical_start_unknown,false);
 assert.equal((await db.query('SELECT * FROM web_service_flow_deadlines')).rows.length,0);
 }finally{await db.close();}
});

test('deadlines follow proposal then OS, leaving independent tasks untouched',async()=>{
 const {hydrateProcessDeadlines}=await import('../lib/tasks/process-deadlines');
 const db={query:async(sql:string)=>({rows:sql.includes('SELECT limits')?[{limits:{'proposal:sent':60}}]:sql.includes('FROM crm_proposals p')?[{id:'p',status:'sent',stage_since:'2026-12-07T12:00:00Z',opportunity_status:'open'}]:sql.includes('FROM m8_ordens_servico')?[{id:'1:10',status:'Pendente',entered_at:'2026-12-08T12:00:00Z',limit_minutes:120,clock:'elapsed',historical_start_unknown:false}]:[]})};
 const task:any={status:'pending',process_managed:true,processes:[{kind:'proposal',id:'p',stage:'sent'}],due_date:'2000-01-01'};
 const independent:any={status:'pending',due_date:'2026-12-01',processes:[]};
 await hydrateProcessDeadlines(db,[task,independent]);assert.equal(task.due_at,'2026-12-07T13:00:00.000Z');assert.equal(task.deadline_clock,'business');assert.equal(independent.due_date,'2026-12-01');
 task.processes.push({kind:'order',id:'1:10'});await hydrateProcessDeadlines(db,[task]);assert.equal(task.due_at,'2026-12-08T14:00:00.000Z');assert.equal(task.deadline_clock,'elapsed');
 task.status='completed';await hydrateProcessDeadlines(db,[task]);assert.equal(task.due_at,null);
});
