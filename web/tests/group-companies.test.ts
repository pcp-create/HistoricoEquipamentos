import test from 'node:test';
import assert from 'node:assert/strict';
import {companyHistoryIds,companyName,currentCompanyId} from '../lib/company-names';
import {projection} from '../lib/sales-projection/model';
import {m8Session} from '../lib/service-orders/m8';

test('Criciuma establishments remain separate in history and creation uses only successor',()=>{
 assert.deepEqual(companyHistoryIds('29164'),[29164]);
 assert.deepEqual(companyHistoryIds('27404'),[27404]);
 assert.deepEqual(companyHistoryIds('29165'),[29165]);
 assert.equal(currentCompanyId('27404'),'29164');
 assert.equal(companyName('29164'),'Criciúma Filial');
 assert.equal(companyName('27404'),'Criciúma (Antigo pra histórico)');
 assert.equal(companyName('29165'),'Oeste');
});
test('report separates Criciuma totals and keeps actual establishment on detail links',()=>{
 const facts=[27404,29164,29165].map((c,i)=>({company_id:c,id:String(i+1),kind:'fFaturamento',payload:{empresaId:c,status:'Processado',emissao:'2026-12-02',totalGeral:100}}));
 const result=projection(facts,[],'2026-12','2026-12-03');
 assert.equal(result.rows.find(r=>r.company===27404)?.billed,100);
 assert.equal(result.rows.find(r=>r.company===29164)?.billed,100);
 assert.equal(result.rows.find(r=>r.company===29165)?.billed,100);
 assert.deepEqual(result.details.map(r=>r.company),[27404,29164,29165]);
});
test('contract forecasts stay with their original Criciuma establishment',()=>{
 const contracts=[27404,29164].map((company_id,index)=>({company_id,id:`contract-${index}`,kind:'fContratos',payload:{estabelecimentoId:27404,pessoaId:index+1,_billingSchedule:{version:1,installments:[{period:'2026-12',amount:(index+1)*100,number:1,total:1,charges:[]}]}}}));
 const result=projection(contracts,[],'2026-12','2026-12-03');
 assert.equal(result.rows.find(row=>row.company===27404)?.contracts,100);
 assert.equal(result.rows.find(row=>row.company===29164)?.contracts,200);
 assert.deepEqual(result.details.map(row=>row.company),[27404,29164]);
});
test('ERP blocks creation on retired establishment while preserving historical reads',async()=>{
 process.env.M8_TENANT='test';process.env.M8_USERNAME='test';process.env.M8_PASSWORD='test';
 const calls:string[]=[];
 const transport:typeof fetch=async(input)=>{const path=String(input);calls.push(path);return Response.json({data:path.endsWith('/token')?{token:'test'}:[]});};
 const old=await m8Session(27404,transport);
 await assert.rejects(()=>old('/v1/assistenciatecnica/ordemservico',{}),/29164/);
 assert.equal(calls.length,1);
 await old('/v1/assistenciatecnica/ordemservico/100');
 for(const company of [29164,29165]){const request=await m8Session(company,transport);await request('/v1/assistenciatecnica/ordemservico',{});}
});

test('database migration accepts new establishments and preserves retired identities',async()=>{
 const {PGlite}=await import('@electric-sql/pglite');
 const {readFileSync}=await import('node:fs');
 const db=new PGlite();
 try{
  const tables=['web_quotes','web_order_profit','service_order_submissions','service_order_edits','web_warehouse_delivery_items','web_warehouse_material_additions','web_warehouse_flow_changes','web_order_attachment_uploads','crm_opportunities','crm_order_links'];
  for(const table of tables)await db.exec(`CREATE TABLE ${table}(company_id integer CHECK(company_id IN(1,2,27404)));INSERT INTO ${table} VALUES(27404);`);
  await db.exec(readFileSync('sql/142_group_establishments.sql','utf8'));
  await db.exec(readFileSync('sql/142_group_establishments.sql','utf8'));
  for(const table of tables){await db.exec(`INSERT INTO ${table} VALUES(29164),(29165)`);assert.equal((await db.query<{n:number}>(`SELECT count(*)::int n FROM ${table}`)).rows[0].n,3);await assert.rejects(()=>db.exec(`INSERT INTO ${table} VALUES(999)`));}
 }finally{await db.close();}
});
