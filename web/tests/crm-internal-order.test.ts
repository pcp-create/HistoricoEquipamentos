import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {readFileSync} from 'node:fs';
import {internalOrderDraft,withInternalOrderAverageCosts,internalOrderPrices} from '../lib/crm/internal-order-model';
import {generateInternalOrder} from '../lib/crm/internal-order';
const document:any={company:'1',type:'9',payment:'24',situation:'1',freight:'0',flowStatus:'1',customer:'40',equipment:'10',seller:'30',items:[{code:'100',quantity:'3',subproducts:[{code:'101',name:'Peça',quantity:'2',price:'0',unitCost:'15.20'}]}]};
test('internal order preserves header, replaces fixed fields and expands kit quantities',()=>{
 const draft=internalOrderDraft(document,'2','Observação','Interna');
 assert.deepEqual([draft.company,draft.type,draft.payment,draft.situation,draft.freight,draft.flowStatus],['2','1','4','4','9','51']);
 assert.equal(draft.customer,'40');assert.equal(draft.items[0].quantity,'6');assert.equal(draft.items[0].code,'101');assert.equal(draft.notes,'Observação');
 assert.throws(()=>internalOrderDraft({...document,items:[]},'1','',''),/subprodutos/);
 assert.throws(()=>internalOrderDraft(document,'999','',''),/empresa/);
});
test('internal order resumes the same submission and links to main OS once without changing the sale',async()=>{
 const db=new PGlite();const g=globalThis as any,old=g.historyPool;
 try{
 await db.exec(`CREATE ROLE anon;CREATE ROLE authenticated;
 CREATE TABLE crm_proposals(id uuid PRIMARY KEY,status text,opportunity_id uuid);
 CREATE TABLE crm_order_links(id uuid PRIMARY KEY,proposal_id uuid,state text,company_id integer,order_id bigint,document jsonb,created_at timestamptz DEFAULT now());
 CREATE TABLE service_order_submissions(id uuid PRIMARY KEY,state text,m8_id bigint,message text,next_item integer);
 CREATE TABLE web_order_links(company_id integer,order_id bigint,linked_company_id integer,linked_order_id bigint,updated_by text,PRIMARY KEY(company_id,order_id,linked_company_id,linked_order_id));
 CREATE TABLE crm_events(proposal_id uuid,opportunity_id uuid,actor text,action text,details jsonb);`);
 await db.exec(readFileSync(new URL('../sql/161_proposal_internal_orders.sql',import.meta.url),'utf8'));
 const id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',main='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
 await db.query("INSERT INTO crm_proposals VALUES($1,'pending',NULL)",[id]);
 const query=db.query.bind(db);g.historyPool={query,connect:async()=>({query,release(){}})};
 const input={id,company:'2',notes:'Baixa',internalNotes:'Interna'};let calls=0;
 const deps:any={costs:async(company:string,codes:string[])=>{assert.equal(company,'1');assert.deepEqual(codes,['101']);return [{code:'101',unitCost:'23.456789',costAt:'2026-12-14T10:00:00Z'}]},prepare:async(actor:string,key:string,draft:any)=>{
 calls++;assert.equal(actor,'autor');assert.equal(draft.type,'1');assert.equal(draft.items[0].price,'23.46');assert.equal(draft.items[0].unitCost,'23.456789');
 await query("INSERT INTO service_order_submissions VALUES($1,'ready',NULL,NULL,0) ON CONFLICT DO NOTHING",[key]);
 const r=(await query<any>('SELECT * FROM service_order_submissions WHERE id=$1',[key])).rows[0];return {state:r.state,m8Id:r.m8_id};
 },advance:async(actor:string,key:string)=>{await query("UPDATE service_order_submissions SET state='complete',m8_id=900,next_item=1 WHERE id=$1",[key]);return {state:'complete',m8Id:900};}};
 await assert.rejects(()=>generateInternalOrder(input,'autor',deps),/pedido de venda/);
 await query("UPDATE crm_proposals SET status='won'");
 await query("INSERT INTO crm_order_links(id,proposal_id,state,company_id,order_id,document) VALUES($1,$2,'complete',1,800,$3)",[main,id,JSON.stringify(document)]);
 const first=await generateInternalOrder(input,'autor',deps);const retry=await generateInternalOrder(input,'outro',deps);
 assert.equal(first.linkId,retry.linkId);assert.equal(calls,2);
 assert.equal((await query<any>('SELECT count(*)::int n FROM web_order_links')).rows[0].n,1);
 assert.equal((await query<any>('SELECT count(*)::int n FROM crm_events')).rows[0].n,1);
 assert.equal((await query<any>('SELECT status FROM crm_proposals')).rows[0].status,'won');
 }finally{g.historyPool=old;await db.close();}
});

test('average costs replace sale and stale proposal costs, rejecting missing costs',()=>{
 const draft=internalOrderDraft(document,'2','','');
 const priced=withInternalOrderAverageCosts(draft,[{code:'101',unitCost:'19.6789'}]);
 assert.equal(priced.items[0].price,'19.68');assert.equal(priced.items[0].unitCostSource,'average');
 assert.equal(withInternalOrderAverageCosts(draft,[{code:'101',unitCost:'0'}]).items[0].price,'0.00');
 for(const costs of [[],[{code:'101',unitCost:''}],[{code:'101',unitCost:'-1'}]])assert.throws(()=>withInternalOrderAverageCosts(draft,costs),/Custo médio não informado/);
});

test('editable unit values preserve quantities and reject invalid or mismatched products',()=>{
 const draft=withInternalOrderAverageCosts(internalOrderDraft(document,'2','',''),[{code:'101',unitCost:'19.6789'}]);
 const edited=internalOrderPrices(draft,[{code:'101',price:'25.50'}]);
 assert.equal(edited.items[0].price,'25.50');assert.equal(edited.items[0].quantity,'6');assert.equal(edited.items[0].unitCost,'19.6789');
 for(const prices of [[],[{code:'999',price:'1'}],[{code:'101',price:'-1'}],[{code:'101',price:''}],[{code:'101',price:'1.234'}]])assert.throws(()=>internalOrderPrices(draft,prices));
 assert.equal(internalOrderPrices(draft,[{code:'101',price:'0'}]).items[0].price,'0.00');
});
