import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {claimProposalFollowups,acknowledgeProposalFollowup,followupDay} from '../lib/crm/followups';
import {recordCustomerResponse,customerProposal,proposalBotResponse} from '../lib/crm/customer-response';
import {stageOverdue} from '../lib/crm/stage-limits';
import {representationDetails} from '../lib/crm/representation';

test('calendar-day followups, negotiation weekends and representation validation',()=>{
 const start='2026-12-04T12:00:00Z',now=Date.parse(start);
 for(const [days,expected] of [[1,null],[2,2],[4,2],[5,5],[7,7],[13,7],[14,14]] as const)assert.equal(followupDay(start,now+days*86400000),expected);
 assert.equal(stageOverdue({status:'negotiation',stage_since:start,stage_limit_minutes:1440},now+86400001),true);
 assert.equal(stageOverdue({status:'negotiation',stage_since:start,stage_limit_minutes:1440},now+86400000),false);
 const input={mode:'representation',supplierId:'21662',saleValue:'100000.00',discountValue:'5000.00',deliveryDate:'2027-01-10'};
 const result=representationDetails(input,'VEQ');assert.equal(result?.netValue,'95000.00');assert.equal(result?.commissionValue,null);
 assert.equal(representationDetails(input,'MAN'),null);
 assert.throws(()=>representationDetails({...input,supplierId:'999'},'VEQ'));
 assert.throws(()=>representationDetails({...input,discountValue:'200000'},'VEQ'));
 assert.throws(()=>representationDetails({...input,deliveryDate:'2026-02-30'},'VEQ'));
});

test('followups deduplicate, customer actions preserve revisions and notify seller, day 14 creates a task',async()=>{
 const db=new PGlite(),g=globalThis as any,old=g.historyPool;
 try{
 await db.exec(`CREATE ROLE anon;CREATE ROLE authenticated;
 CREATE TABLE crm_opportunities(id uuid PRIMARY KEY,status text,customer_name text);
 CREATE TABLE crm_proposals(id uuid PRIMARY KEY,opportunity_id uuid,number int,proposal_code text,title text,status text DEFAULT 'pending',version int DEFAULT 1,updated_at timestamptz,names jsonb DEFAULT '{}',document jsonb DEFAULT '{}');
 CREATE TABLE crm_proposal_workflows(proposal_id uuid PRIMARY KEY,state text DEFAULT 'sent',revision int DEFAULT 0,review_task_id bigint);
 CREATE TABLE crm_proposal_sent_revisions(proposal_id uuid,revision int,document jsonb,title text,pdf bytea,sent_at timestamptz);
 CREATE TABLE crm_stage_limit_settings(id int PRIMARY KEY,limits jsonb DEFAULT '{}',version int DEFAULT 1);INSERT INTO crm_stage_limit_settings(id) VALUES(1);
 CREATE TABLE web_user_access(email text PRIMARY KEY,phone text,enabled boolean,m8_employee_id bigint);INSERT INTO web_user_access VALUES('seller','5547999999999',true,1);
 CREATE TABLE web_dsu_sessions(phone text,state jsonb);
 CREATE TABLE web_tasks(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,source_key text,cycle text,origin text,title text,equipment_name text,customer text,source_status text,priority text,assigned_to text,first_assigned_at timestamptz,created_by text,updated_by text,followers text[],status text DEFAULT 'not_started',kanban_column text,source_resolved boolean,completed_at timestamptz,updated_at timestamptz,due_date date,version integer DEFAULT 1);
 CREATE TABLE web_task_notes(task_id bigint,title text,description text,automatic boolean,created_by text,created_name text);
 CREATE TABLE web_task_notifications(task_id bigint,task_version int,recipient text,kind text,assignment_reason text);
 CREATE TABLE crm_events(opportunity_id uuid,proposal_id uuid,actor text,action text,details jsonb);`);
 await db.exec('ALTER TABLE web_user_access ADD COLUMN display_name text');
 await db.exec(readFileSync(new URL('../sql/139_crm_commercial_followup.sql',import.meta.url),'utf8'));
 const query=db.query.bind(db),c={query,release(){}};g.historyPool={query,connect:async()=>c};
 const op=randomUUID(),id=randomUUID();
 await query("INSERT INTO crm_opportunities VALUES($1,'open','Cliente')",[op]);
 await query("INSERT INTO crm_proposals(id,opportunity_id,number,proposal_code,title) VALUES($1,$2,1,'MAN0001','Proposta')",[id,op]);
 await query('INSERT INTO crm_proposal_workflows(proposal_id) VALUES($1)',[id]);
 await query("INSERT INTO crm_proposal_sent_revisions VALUES($1,0,$2,'Proposta',decode('504446','hex'),now()-interval '2 days')",[id,JSON.stringify({commercial:{phone:'47988887777',sellerEmail:'seller'}})]);
 await query("INSERT INTO web_dsu_sessions VALUES('554788887777','{\"step\":\"paused\"}')");
 assert.deepEqual(await claimProposalFollowups('https://example.test'),[]);
 await query('DELETE FROM web_dsu_sessions');
 const first=await claimProposalFollowups('https://example.test');assert.equal(first.length,1);assert.match(first[0].text,/1 - Aceitar Proposta/);
 assert.deepEqual(await claimProposalFollowups('https://example.test'),[]);
 const link=(await query<any>('SELECT * FROM crm_proposal_customer_links')).rows[0];
 await acknowledgeProposalFollowup(first[0].id.slice(13),first[0].token);
 await acknowledgeProposalFollowup(first[0].id.slice(13),first[0].token);
 await assert.rejects(acknowledgeProposalFollowup(first[0].id.slice(13),randomUUID()));
 const event={instance:'BotDemandas',phone:'5547988887777',id:'msg',text:'1'};
 assert.match((await proposalBotResponse(c,event))!,/confirmar o aceite/);
 assert.equal(await proposalBotResponse(c,{...event,phone:'5511999999999'}),null);
 assert.equal(await proposalBotResponse(c,event,{updated_at:new Date(Date.now()+1000)}),null);
 await recordCustomerResponse(c,link.token,'seller');
 assert.equal((await customerProposal(link.token,c)).customer_state,'negotiation');
 assert.deepEqual(await claimProposalFollowups('https://example.test'),[]);
 const task=(await query<any>('SELECT * FROM web_tasks')).rows[0];assert.equal(task.assigned_to,'seller');
 await recordCustomerResponse(c,link.token,'seller');assert.equal((await query<any>('SELECT count(*)::int n FROM web_task_notifications')).rows[0].n,1);
 await recordCustomerResponse(c,link.token,'accept');
 await recordCustomerResponse(c,link.token,'accept');
 assert.equal((await query<any>('SELECT count(*)::int n FROM web_task_notifications')).rows[0].n,2);
 assert.equal((await query<any>('SELECT id FROM web_tasks')).rows[0].id,task.id);
 assert.equal((await query<any>('SELECT status FROM crm_proposals')).rows[0].status,'pending'); // no ERP conversion
 await query('UPDATE crm_proposal_workflows SET revision=1');await assert.rejects(customerProposal(link.token,c));
 await db.exec("UPDATE crm_proposal_workflows SET revision=0,customer_state='waiting'; UPDATE crm_proposal_sent_revisions SET sent_at=now()-interval '14 days'");
 assert.deepEqual(await claimProposalFollowups('https://example.test'),[]);
 assert.equal((await query<any>('SELECT count(*)::int n FROM crm_proposal_followups WHERE day=14')).rows[0].n,1);
 await claimProposalFollowups('https://example.test');assert.equal((await query<any>('SELECT count(*)::int n FROM web_tasks')).rows[0].n,1);
 }finally{g.historyPool=old;await db.close();}
});
