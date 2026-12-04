BEGIN;
CREATE TABLE IF NOT EXISTS crm_task_opportunities (
 task_id bigint PRIMARY KEY REFERENCES web_tasks(id),
 opportunity_id uuid NOT NULL REFERENCES crm_opportunities(id),
 created_by text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS crm_task_opportunities_opportunity ON crm_task_opportunities(opportunity_id);
ALTER TABLE crm_task_opportunities ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON crm_task_opportunities FROM PUBLIC,anon,authenticated;
COMMIT;
