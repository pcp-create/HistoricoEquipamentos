import { test } from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { crmAnalytics } from "../lib/crm/analytics";
test("analytics queries full cohorts with distinct OS conversion, effective workflow and unpaginated proposal counts", async () => {
  const db = new PGlite(),
    g = globalThis as any,
    previous = g.historyPool;
  try {
    await db.exec(`CREATE TABLE crm_opportunity_types(id int,name text);INSERT INTO crm_opportunity_types VALUES(1,'Venda');
 CREATE TABLE web_user_access(email text,display_name text,m8_employee_id int);INSERT INTO web_user_access VALUES('ana@test','Ana',NULL);
 CREATE TABLE crm_opportunities(id text,type_id int,commercial jsonb,created_by text,created_at timestamptz,status text,updated_at timestamptz);INSERT INTO crm_opportunities VALUES('o1',1,'{"sellerEmail":"ana@test"}','creator',now(),'open',now());
 CREATE TABLE crm_proposal_types(id int,creation_limit_minutes int);INSERT INTO crm_proposal_types VALUES(1,60);
 CREATE TABLE crm_proposals(id text,number int,title text,created_at timestamptz,updated_at timestamptz,opportunity_id text,type_id int,status text,total_cents bigint,document jsonb);
 INSERT INTO crm_proposals SELECT 'p'||i,i,'Proposta',now(),now(),'o1',1,'pending',10000,'{}'::jsonb FROM generate_series(1,35) i;
 ALTER TABLE crm_proposals ADD COLUMN created_by text DEFAULT 'ana@test';
 CREATE TABLE crm_proposal_workflows(proposal_id text,state text,customer_state text,customer_state_at timestamptz,updated_at timestamptz);INSERT INTO crm_proposal_workflows VALUES('p1','sent','negotiation',now()-interval '2 hours',now()-interval '2 hours');
 CREATE TABLE crm_closings(proposal_id text);
 CREATE TABLE crm_order_links(proposal_id text,order_id text,state text,updated_at timestamptz);INSERT INTO crm_order_links VALUES('p2','os1','complete',now()),('p2','os2','complete',now());
 CREATE TABLE crm_events(proposal_id text,action text,created_at timestamptz);
 CREATE TABLE crm_stage_limit_settings(id int,limits jsonb,version int,updated_at timestamptz);INSERT INTO crm_stage_limit_settings VALUES(1,'{"proposal:negotiation":60}',1,now());`);
    g.historyPool = { query: db.query.bind(db) };
    const r = await crmAnalytics(30);
    assert.equal(r.summary.proposals, 35);
    assert.equal(r.summary.opportunities, 1);
    assert.equal(r.summary.converted, 1);
    assert.equal(r.summary.conversion, 100);
    assert.equal(r.summary.ticket, 100);
    assert.equal(r.statuses.find((s) => s.name === "negotiation")?.value, 1);
    assert.equal(r.summary.overdue, 1);
    assert.equal(r.bySeller[0].name, "Ana");
    assert.equal(r.byCreator[0].name, "Ana");
    assert.equal(r.byCreator[0].count,35);
    const cross = await crmAnalytics(30, "ana@test", "1", "negotiation");
    assert.equal(cross.summary.proposals, 1);
    assert.equal(cross.summary.opportunities, 1);
    assert.equal(cross.summary.converted, 1);
    assert.equal(cross.summary.overdue, 1);

    await db.exec(`INSERT INTO web_user_access VALUES('seller@test','Vendedor real',42),('budget@test','Orçamentista',43);
      UPDATE crm_proposals SET document='{"seller":"42","commercial":{"sellerName":"Vendedor real","estimatorEmail":"budget@test"}}' WHERE id='p1'`);
    const separated=await crmAnalytics(30,'m8:42','','','budget@test');
    assert.equal(separated.summary.proposals,1);
    assert.equal(separated.bySeller[0].name,'Vendedor Real');
    assert.equal(separated.byEstimator[0].name,'Orçamentista');
    assert.equal((await crmAnalytics(30,'m8:43')).summary.proposals,0);
    assert.equal((await crmAnalytics(30,'m8:42','','','unassigned')).summary.proposals,0);

    const own=await crmAnalytics(30,'','','','','seller@test');
    assert.equal(own.summary.proposals,1);
    assert.equal(own.summary.opportunities,0);
    const ana=await crmAnalytics(30,'','','','','ana@test');
    assert.equal(ana.summary.proposals,34);
    assert.equal(ana.summary.opportunities,1);
    assert.equal((await crmAnalytics(30,'','','','','nobody@test')).summary.proposals,0);
    assert.equal((await crmAnalytics(30)).summary.proposals,35);

    assert.equal((await crmAnalytics(30, "missing")).summary.proposals, 0);
    await assert.rejects(crmAnalytics(10000), /Filtro/);
  } finally {
    g.historyPool = previous;
    await db.close();
  }
});
