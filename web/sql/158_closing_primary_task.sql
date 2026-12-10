BEGIN;
CREATE UNIQUE INDEX IF NOT EXISTS crm_closing_primary_task_unique ON crm_closings(task_id) WHERE task_id IS NOT NULL;
DO $migration$
DECLARE definition text;
BEGIN
 definition:=pg_get_functiondef('refresh_commercial_task(uuid)'::regprocedure);
 IF position('-- closing-primary-task' IN definition)=0 THEN
  IF position(' IF NOT FOUND THEN RETURN NULL; END IF;' IN definition)=0 THEN RAISE EXCEPTION 'Unexpected process function'; END IF;
  definition:=replace(definition,
   'OR EXISTS(SELECT 1 FROM crm_task_opportunities l WHERE l.task_id=x.id AND l.opportunity_id=oid)',
   'OR EXISTS(SELECT 1 FROM crm_task_opportunities l WHERE l.task_id=x.id AND l.opportunity_id=oid) OR EXISTS(SELECT 1 FROM crm_closings cl JOIN crm_proposals cp ON cp.id=cl.proposal_id WHERE cl.task_id=x.id AND cp.opportunity_id=oid)');
  definition:=replace(definition,' SELECT count(*) n,bool_and', $patch$
 -- closing-primary-task: the closing owns the same task throughout its lifecycle.
 IF EXISTS(SELECT 1 FROM crm_closings cl JOIN crm_proposals cp ON cp.id=cl.proposal_id WHERE cl.task_id=t.id AND cp.opportunity_id<>oid) THEN
  RETURN refresh_commercial_task((SELECT cp.opportunity_id FROM crm_closings cl JOIN crm_proposals cp ON cp.id=cl.proposal_id WHERE cl.task_id=t.id LIMIT 1));
 END IF;
 SELECT count(*) n,bool_and$patch$);
  EXECUTE definition;
 END IF;
END $migration$;
COMMIT;
