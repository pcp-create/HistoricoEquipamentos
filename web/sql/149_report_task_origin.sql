BEGIN;
-- The selected review action is the task stage; the origin is the report review.
UPDATE web_tasks
SET origin='Revisão de Relatório',version=version+1,updated_at=now(),updated_by='Sistema'
WHERE source_key ~ '^(manual:)?order-report-task:'
  AND origin IS DISTINCT FROM 'Revisão de Relatório';
COMMIT;
