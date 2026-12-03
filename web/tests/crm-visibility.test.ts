import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {restrictedCrmSeller,scopedCrmDatabase,assertCrmVisibility} from '../lib/crm/visibility';
import {Forbidden} from '../lib/auth';

test('seller visibility preserves full access for managers and other professions',()=>{
 assert.equal(restrictedCrmSeller({enabled:true,role:'user',job_titles:['Vendedor']}),true);
 assert.equal(restrictedCrmSeller({enabled:true,role:'user',job_title:'Vendedora'}),true);
 assert.equal(restrictedCrmSeller({enabled:true,role:'manager',job_titles:['Vendedor']}),false);
 assert.equal(restrictedCrmSeller({enabled:true,role:'admin',job_titles:['Vendedor']}),false);
 assert.equal(restrictedCrmSeller({enabled:true,role:'user',job_titles:['Vendedor','Gestor Comercial']}),false);
 assert.equal(restrictedCrmSeller({enabled:true,role:'user',job_titles:['Orçamentista']}),false);
});

test('scope uses responsible seller, legacy M8 and opportunity fallback, never creator or reviewer',async()=>{
 const db=new PGlite(),global=globalThis as any,old=global.historyPool;
 const a='00000000-0000-4000-8000-000000000001',b='00000000-0000-4000-8000-000000000002';
 try{
 await db.exec(`CREATE TABLE web_user_access(email text,m8_employee_id bigint);
 INSERT INTO web_user_access VALUES('ana@test',42),('bia@test',43);
 CREATE TABLE crm_opportunities(id uuid,commercial jsonb,created_by text);
 CREATE TABLE crm_proposals(id uuid,opportunity_id uuid,document jsonb,created_by text,reviewer text);`);
 await db.query('INSERT INTO crm_opportunities VALUES($1,$2,$3),($4,$5,$6)',[a,{sellerEmail:'ANA@test'},'bia@test',b,{sellerEmail:'bia@test'},'ana@test']);
 const entries=[
  [1,a,{},'bia@test','bia@test'],
  [2,b,{commercial:{sellerEmail:'ana@test'}},'bia@test','bia@test'],
  [3,a,{commercial:{sellerEmail:'bia@test'}},'ana@test','ana@test'],
  [4,b,{seller:'42'},'bia@test','bia@test'],
  [5,a,{seller:'43'},'ana@test','ana@test'],
  [6,b,{seller:'42',commercial:{sellerEmail:'bia@test'}},'ana@test','ana@test'],
 ];
 for(const [n,op,doc,creator,reviewer] of entries)await db.query('INSERT INTO crm_proposals VALUES($1,$2,$3,$4,$5)',[`10000000-0000-4000-8000-${String(n).padStart(12,'0')}`,op,doc,creator,reviewer]);
 global.historyPool={query:db.query.bind(db)};
 const opportunities=await scopedCrmDatabase('ana@test','opportunities').query('SELECT id FROM crm_opportunities');
 assert.deepEqual(opportunities.rows.map(r=>r.id),[a]);
 const proposals=await scopedCrmDatabase('ana@test','proposals').query('SELECT p.id FROM crm_proposals p JOIN crm_opportunities o ON o.id=p.opportunity_id ORDER BY p.id');
 assert.deepEqual(proposals.rows.map(r=>r.id.slice(-1)),['1','2','4']);
 assert.equal((await scopedCrmDatabase().query('SELECT * FROM crm_proposals')).rows.length,6);
 // Scope applies before count and pagination, including queries with existing CTEs.
 const count=await scopedCrmDatabase('ana@test','proposals').query('WITH records AS (SELECT * FROM crm_proposals) SELECT count(*)::int total FROM records WHERE created_by=$1',['bia@test']);
 assert.equal(count.rows[0].total,3);
 const page=await scopedCrmDatabase('ana@test','proposals').query('SELECT id FROM crm_proposals ORDER BY id LIMIT $1 OFFSET $2',[1,1]);
 assert.equal(page.rows[0].id.slice(-1),'2');
 await assertCrmVisibility('opportunity',a,'ana@test');
 await assert.rejects(assertCrmVisibility('opportunity',b,'ana@test'),Forbidden);
 await assertCrmVisibility('proposal','10000000-0000-4000-8000-000000000002','ana@test');
 await assert.rejects(assertCrmVisibility('proposal','10000000-0000-4000-8000-000000000003','ana@test'),Forbidden);
 }finally{global.historyPool=old;await db.close();}
});
