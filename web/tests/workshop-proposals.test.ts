import {test} from "node:test";
import assert from "node:assert/strict";
import {PGlite} from "@electric-sql/pglite";
import {workshopProposals} from "../lib/workshop/proposals";
import {workshopFinancial} from "../lib/workshop/financial";
test("links open CRM proposals by equipment and follows reassignment",async()=>{
 const db=new PGlite();
 try {
  await db.exec(`CREATE TABLE crm_opportunities(id text,status text,company_id int);
  CREATE TABLE crm_proposals(id text,opportunity_id text,document jsonb,number int,proposal_code text,title text,status text,total_cents bigint,created_at timestamptz DEFAULT now());
  CREATE TABLE crm_proposal_workflows(proposal_id text,state text,customer_state text);
  INSERT INTO crm_opportunities VALUES('open','open',1),('lost','lost',1),('won','won',1);
  INSERT INTO crm_proposals(id,opportunity_id,document,number,proposal_code,title,status,total_cents) VALUES
  ('a','open','{"equipment":"22048"}',32,'MAN0032','Manutenção','pending',2433045),
  ('b','open','{"equipment":"22048"}',33,'MAN0033','Revisão','pending',10000),
  ('c','open','{"equipment":"999"}',34,'MAN0034','Outra máquina','pending',20000),
  ('d','lost','{"equipment":"22048"}',35,'MAN0035','Perdida','pending',30000),
  ('e','won','{"equipment":"22048"}',36,'MAN0036','Pedido','won',40000),
  ('f','open','{"equipment":"22048"}',37,'MAN0037','Cancelada','cancelled',50000),
  ('g','open','{"equipment":"22048"}',38,'MAN0038','Aceita','pending',60000);
  INSERT INTO crm_proposal_workflows VALUES('a','reviewed',NULL),('b','in_review',NULL),('g','sent','accepted');`);
  let rows=(await workshopProposals(db,["22048"])).get("22048")!;
  assert.deepEqual(rows.map(r=>r.number),["MAN0032","MAN0033"]);
  assert.equal(workshopFinancial([],false,true,rows).breakdown?.quotation.total,24430.45);
  await db.exec(`UPDATE crm_proposals SET document='{"equipment":"999"}' WHERE id='a'`);
  rows=(await workshopProposals(db,["22048"])).get("22048")!;
  assert.deepEqual(rows.map(r=>r.id),["b"]);
  assert.equal((await workshopProposals(db,[])).size,0);
 } finally {await db.close();}
});
