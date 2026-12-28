BEGIN;
ALTER TABLE crm_closings ADD COLUMN removed_at timestamptz;
UPDATE crm_closings cl SET removed_at=coalesce(p.updated_at,now())
FROM crm_proposals p WHERE p.id=cl.proposal_id AND p.status='cancelled';
ALTER TABLE crm_closings DROP CONSTRAINT crm_closings_company_id_order_id_key;
CREATE UNIQUE INDEX crm_closings_active_order_unique ON crm_closings(company_id,order_id) WHERE removed_at IS NULL;
DO $$
DECLARE definition text;
BEGIN
 IF to_regprocedure('ensure_order_process_task(integer,bigint,text)') IS NOT NULL THEN
  SELECT pg_get_functiondef('ensure_order_process_task(integer,bigint,text)'::regprocedure) INTO definition;
  definition:=replace(definition,
   'FROM crm_closings WHERE company_id=company AND order_id=os',
   'FROM crm_closings WHERE company_id=company AND order_id=os AND removed_at IS NULL');
  EXECUTE definition;
 END IF;
 IF to_regprocedure('refresh_closing_order_process()') IS NOT NULL THEN
  SELECT pg_get_functiondef('refresh_closing_order_process()'::regprocedure) INTO definition;
  definition:=replace(definition,
   'cl.state=''complete''',
   'cl.state=''complete'' AND cl.removed_at IS NULL');
  EXECUTE definition;
 END IF;
END $$;
COMMIT;
