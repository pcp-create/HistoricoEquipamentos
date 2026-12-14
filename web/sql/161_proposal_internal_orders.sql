BEGIN;
CREATE TABLE IF NOT EXISTS crm_proposal_internal_orders (
 id uuid PRIMARY KEY,
 proposal_id uuid NOT NULL UNIQUE REFERENCES crm_proposals(id),
 main_link_id uuid NOT NULL REFERENCES crm_order_links(id),
 company_id integer NOT NULL,
 document jsonb NOT NULL,
 actor text NOT NULL,
 order_id bigint,
 state text NOT NULL DEFAULT 'preparing',
 message text,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE crm_proposal_internal_orders ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON crm_proposal_internal_orders FROM PUBLIC,anon,authenticated;
COMMIT;
