import test from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {taskProposalLinks} from '../lib/tasks/proposal-links';
test('task proposal links respect seller responsibility and omit restricted tasks',async()=>{
 const db=new PGlite(),state=globalThis as any,previous=state.historyPool;
 const op='10000000-0000-4000-8000-000000000001';
 try{
 await db.exec(`CREATE TABLE crm_opportunities(id uuid,commercial jsonb);CREATE TABLE crm_proposals(id uuid,title text,opportunity_id uuid,document jsonb,created_at timestamptz);CREATE TABLE web_user_access(email text,m8_employee_id bigint); INSERT INTO crm_opportunities VALUES('${op}','{"sellerEmail":"seller@test.com"}'); INSERT INTO crm_proposals VALUES('20000000-0000-4000-8000-000000000001','Minha proposta','${op}','{}',now()),('20000000-0000-4000-8000-000000000002','Outro vendedor','${op}','{"commercial":{"sellerEmail":"other@test.com"}}',now());`);
 state.historyPool={query:async()=>({rows:[{enabled:true,role:'viewer',job_title:'Vendedor'}]})};
 const task:any={source_key:'manual:crm-opportunity:'+op},hidden:any={source_key:'manual:crm-opportunity:'+op,redacted:true};
 await taskProposalLinks(db,[task,hidden],'seller@test.com');
 assert.deepEqual(task.linked_proposals.map((p:any)=>p.title),['Minha proposta']);assert.equal(hidden.linked_proposals,undefined);
 state.historyPool={query:async()=>({rows:[{enabled:true,role:'manager'}]})};
 await taskProposalLinks(db,[task],'manager@test.com');assert.equal(task.linked_proposals.length,2);
 }finally{state.historyPool=previous;await db.close()}
});
