BEGIN;
-- A task transferred to a closing follows the closing/OS, not its original operation.
DO $migration$
DECLARE definition text;
BEGIN
 definition:=pg_get_functiondef('complete_reviewed_operation_tasks(text,uuid)'::regprocedure);
 IF position('-- closing-owns-operation-task' IN definition)=0 THEN
  IF position('WHERE p.status IN(''reviewed'',''completed'')' IN definition)=0 THEN
   RAISE EXCEPTION 'Unexpected complete_reviewed_operation_tasks definition';
  END IF;
  definition:=replace(definition,'WHERE p.status IN(''reviewed'',''completed'')','-- closing-owns-operation-task'||chr(10)||' WHERE NOT EXISTS(SELECT 1 FROM crm_closings cl WHERE cl.task_id=t.id) AND p.status IN(''reviewed'',''completed'')');
  EXECUTE definition;
 END IF;
 definition:=pg_get_functiondef('protect_operation_task_completion()'::regprocedure);
 IF position('-- closing-owns-operation-task' IN definition)=0 THEN
  IF position('BEGIN' IN definition)=0 THEN RAISE EXCEPTION 'Unexpected operation protection definition'; END IF;
  definition:=replace(definition,'BEGIN','BEGIN'||chr(10)||' -- closing-owns-operation-task'||chr(10)||' IF EXISTS(SELECT 1 FROM crm_closings cl WHERE cl.task_id=NEW.id) THEN RETURN NEW; END IF;');
  EXECUTE definition;
 END IF;
END $migration$;
COMMIT;
