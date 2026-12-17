BEGIN;
ALTER TABLE web_sales_visits ADD COLUMN IF NOT EXISTS created_by text;
WITH creators AS (
  SELECT DISTINCT ON (details->>'id') details->>'id' AS visit_id, lower(email) AS email
  FROM web_access_events
  WHERE event='sales_visit' AND details->>'action' IN ('schedule','history')
  ORDER BY details->>'id', id
)
UPDATE web_sales_visits v SET created_by=creators.email
FROM creators WHERE v.id::text=creators.visit_id AND v.created_by IS NULL;
UPDATE web_sales_visits v SET created_by=t.created_by
FROM web_sales_visit_tasks t WHERE t.request_id=v.id AND v.created_by IS NULL;
COMMIT;
