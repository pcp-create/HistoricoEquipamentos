BEGIN;
-- Patch the installed definition so this also works before the closing module
-- is deployed, without replacing its order links or assignment rules.
DO $migration$
DECLARE definition text; anchor text := ' IF done THEN recipient:=NULL;END IF;';
BEGIN
 definition := pg_get_functiondef('refresh_commercial_task(uuid)'::regprocedure);
 IF position('-- cancelled-commercial-process' IN definition)=0 THEN
  IF position(anchor IN definition)=0 THEN RAISE EXCEPTION 'Unexpected refresh_commercial_task definition'; END IF;
  definition := replace(definition,anchor,$patch$
 -- cancelled-commercial-process: an active proposal or OS keeps its own lifecycle.
 IF orders.n=0 AND o.status='cancelled' AND NOT EXISTS(
  SELECT 1 FROM crm_proposals WHERE opportunity_id=oid AND status NOT IN('cancelled','lost')
 ) THEN
  done:=true;
  IF t.status<>'completed' OR NOT coalesce(t.source_resolved,false) THEN
   INSERT INTO web_task_notes(task_id,title,description,automatic,created_by,created_name)
   VALUES(t.id,'Tarefa encerrada por cancelamento do processo',
    'Oportunidade OP-'||o.number||' cancelada, sem proposta ativa ou OS vinculada. Encerramento automático; histórico e anexos preservados.',true,'Sistema','Sistema');
  END IF;
 END IF;
 IF done THEN recipient:=NULL;END IF;
$patch$);
  EXECUTE definition;
 END IF;
END $migration$;
COMMIT;
