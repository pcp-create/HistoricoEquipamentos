BEGIN;
ALTER TABLE crm_proposal_workflows ADD COLUMN IF NOT EXISTS customer_state text NOT NULL DEFAULT 'waiting' CHECK(customer_state IN ('waiting','negotiation','accepted'));
ALTER TABLE crm_proposal_workflows ADD COLUMN IF NOT EXISTS customer_state_at timestamptz;
CREATE TABLE IF NOT EXISTS crm_proposal_customer_links (
 token text PRIMARY KEY,proposal_id uuid NOT NULL REFERENCES crm_proposals(id),revision integer NOT NULL,
 phone text NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),expires_at timestamptz NOT NULL DEFAULT now()+interval '90 days',
 UNIQUE(proposal_id,revision)
);
CREATE TABLE IF NOT EXISTS crm_proposal_followups (
 id uuid PRIMARY KEY,proposal_id uuid NOT NULL REFERENCES crm_proposals(id),revision integer NOT NULL,day integer NOT NULL CHECK(day IN (2,5,7,14)),
 lease_token uuid NOT NULL,claimed_at timestamptz NOT NULL DEFAULT now(),sent_at timestamptz,
 UNIQUE(proposal_id,revision,day)
);
CREATE TABLE IF NOT EXISTS crm_representation_commission_rules (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,supplier_id bigint NOT NULL CHECK(supplier_id IN (21662,21695)),
 name text NOT NULL,active boolean NOT NULL DEFAULT false,conditions jsonb NOT NULL DEFAULT '{}',
 created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now(),updated_by text NOT NULL
);
UPDATE crm_stage_limit_settings SET limits=limits||'{"proposal:negotiation":1440}'::jsonb,version=version+1 WHERE id=1 AND NOT limits ? 'proposal:negotiation';
ALTER TABLE crm_proposal_customer_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE crm_proposal_followups ENABLE ROW LEVEL SECURITY;
ALTER TABLE crm_representation_commission_rules ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON crm_proposal_customer_links,crm_proposal_followups,crm_representation_commission_rules FROM PUBLIC,anon,authenticated;
COMMIT;
