BEGIN;
UPDATE web_order_task_actions SET name='Gerar Oportunidade' WHERE lower(btrim(name))='gerar orçamento';
UPDATE web_tasks SET action_name='Gerar Oportunidade',title=replace(title,'Gerar Orçamento','Gerar Oportunidade'),version=version+1,updated_at=now(),updated_by='Sistema'
WHERE source_key ~ '^(manual:)?order-report-task:' AND lower(btrim(action_name))='gerar orçamento';
COMMIT;
