BEGIN;
CREATE TABLE IF NOT EXISTS crm_visit_opportunities (
 visit_id uuid PRIMARY KEY REFERENCES web_sales_visits(id),
 opportunity_id uuid UNIQUE NOT NULL REFERENCES crm_opportunities(id),
 task_id bigint NOT NULL REFERENCES web_tasks(id),
 created_by text NOT NULL,created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE crm_visit_opportunities ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON crm_visit_opportunities FROM PUBLIC,anon,authenticated;
COMMIT;
