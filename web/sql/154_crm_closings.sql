BEGIN;
CREATE TABLE crm_closings (
 proposal_id uuid PRIMARY KEY REFERENCES crm_proposals(id),
 company_id integer NOT NULL,
 order_id bigint NOT NULL,
 task_id bigint REFERENCES web_tasks(id),
 origin text NOT NULL DEFAULT 'Atendimento Emergencial',
 state text NOT NULL DEFAULT 'draft' CHECK(state IN('draft','sending','uncertain','complete')),
 confirmation jsonb,
 target_flow_id bigint,
 error text,
 finalized_at timestamptz,
 send_started_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(company_id,order_id)
);
CREATE TABLE crm_closing_email_settings (LIKE crm_proposal_email_settings INCLUDING ALL);
INSERT INTO crm_closing_email_settings(id,document) SELECT 1,jsonb_build_object('subject','Fechamento {fechamento} · {cliente}','body',E'Olá,\n\nSegue o fechamento do atendimento da OS {os}.\n\n{equipamento}\n\nAtenciosamente,\n{responsavel}\n{empresa}','gmailClientId',coalesce(document->>'gmailClientId','')) FROM crm_proposal_email_settings WHERE id=1;
INSERT INTO web_order_task_actions(name,created_by)
SELECT 'Gerar fechamento','Sistema' WHERE NOT EXISTS(SELECT 1 FROM web_order_task_actions WHERE lower(trim(name))='gerar fechamento');
ALTER TABLE crm_closings ENABLE ROW LEVEL SECURITY;
ALTER TABLE crm_closing_email_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON crm_closings,crm_closing_email_settings FROM PUBLIC,anon,authenticated;
-- A closing may only release its existing OS, never enter the order creation outbox.
CREATE FUNCTION guard_closing_conversion() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF EXISTS(SELECT 1 FROM crm_closings WHERE proposal_id=NEW.proposal_id) THEN
  RAISE EXCEPTION 'Fechamentos não podem gerar uma nova OS';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER guard_closing_conversion BEFORE INSERT OR UPDATE ON crm_order_links FOR EACH ROW EXECUTE FUNCTION guard_closing_conversion();
REVOKE ALL ON FUNCTION guard_closing_conversion() FROM PUBLIC,anon,authenticated;
CREATE FUNCTION guard_closing_document() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE pid uuid;
BEGIN
 IF TG_TABLE_NAME='crm_proposals' THEN pid:=NEW.id; ELSE pid:=NEW.proposal_id; END IF;
 IF EXISTS(SELECT 1 FROM crm_closings WHERE proposal_id=pid AND state IN('sending','uncertain')) THEN
  RAISE EXCEPTION 'Aguarde a confirmação da liberação do fechamento';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER guard_closing_document BEFORE UPDATE ON crm_proposals FOR EACH ROW EXECUTE FUNCTION guard_closing_document();
CREATE TRIGGER guard_closing_workflow BEFORE UPDATE ON crm_proposal_workflows FOR EACH ROW EXECUTE FUNCTION guard_closing_document();
REVOKE ALL ON FUNCTION guard_closing_document() FROM PUBLIC,anon,authenticated;
COMMIT;
