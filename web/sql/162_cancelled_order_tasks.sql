BEGIN;
-- Return the terminal OS status only for tasks that belong to that OS process.
CREATE OR REPLACE FUNCTION cancelled_task_order(t web_tasks) RETURNS text LANGUAGE sql STABLE AS $$
 SELECT os.status FROM (
  SELECT t.order_company company_id,t.order_id order_id
  UNION SELECT x.company_id,x.order_id FROM web_order_process_tasks x WHERE x.task_id IN(t.id,t.parent_task_id)
 ) linked JOIN m8_ordens_servico os ON os.company_id=linked.company_id AND os.id_m8=linked.order_id
 WHERE lower(translate(trim(os.status),'íÍ','iI')) IN ('cancelado','cancelada','excluido','excluida')
 AND lower(translate(trim(coalesce(t.action_name,'')),'çãÇÃ','caCA')) NOT IN ('gerar proposta','gerar oportunidade','gerar orcamento')
 ORDER BY os.company_id,os.id_m8 LIMIT 1
$$;
REVOKE ALL ON FUNCTION cancelled_task_order(web_tasks) FROM PUBLIC,anon,authenticated;
-- Operations normally wait for review; a cancelled/deleted OS is an exception.
DO $$ DECLARE definition text;BEGIN
 definition:=pg_get_functiondef('protect_operation_task_completion()'::regprocedure);
 IF position('-- cancelled-order-exception' IN definition)=0 THEN
  definition:=replace(definition,'BEGIN','BEGIN'||chr(10)||' -- cancelled-order-exception'||chr(10)||' IF cancelled_task_order(NEW) IS NOT NULL THEN RETURN NEW; END IF;');
  EXECUTE definition;
 END IF;
END $$;
CREATE OR REPLACE FUNCTION enforce_cancelled_order_task() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE terminal text;
BEGIN
 terminal:=cancelled_task_order(NEW);
 IF terminal IS NOT NULL THEN
  NEW.status:='completed';NEW.source_resolved:=true;
  NEW.completed_at:=coalesce(CASE WHEN TG_OP='UPDATE' THEN OLD.completed_at END,NEW.completed_at,now());
  NEW.kanban_column:=NULL;
 END IF;
 RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS zz_cancelled_order_task ON web_tasks;
CREATE TRIGGER zz_cancelled_order_task BEFORE INSERT OR UPDATE ON web_tasks FOR EACH ROW EXECUTE FUNCTION enforce_cancelled_order_task();
CREATE OR REPLACE FUNCTION note_cancelled_order_task() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE terminal text;
BEGIN
 IF NEW.status='completed' AND (TG_OP='INSERT' OR OLD.status IS DISTINCT FROM 'completed') THEN
  terminal:=cancelled_task_order(NEW);
  IF terminal IS NOT NULL THEN
   INSERT INTO web_task_notes(task_id,title,description,automatic,created_by,created_name)
   VALUES(NEW.id,'Tarefa encerrada automaticamente','A OS vinculada está com status '||terminal||'. Encerramento automático do processo. Tarefas de geração de propostas são preservadas.',true,'Sistema','Sistema');
   UPDATE web_task_process_stages SET exited_at=now() WHERE task_id=NEW.id AND exited_at IS NULL;
  END IF;
 END IF;
 RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS zz_cancelled_order_task_note ON web_tasks;
CREATE TRIGGER zz_cancelled_order_task_note AFTER INSERT OR UPDATE ON web_tasks FOR EACH ROW EXECUTE FUNCTION note_cancelled_order_task();
CREATE OR REPLACE FUNCTION close_cancelled_order_tasks() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF lower(translate(trim(NEW.status),'íÍ','iI')) IN ('cancelado','cancelada','excluido','excluida') THEN
  UPDATE web_tasks t SET status='completed',source_resolved=true,completed_at=coalesce(t.completed_at,now()),updated_at=now(),updated_by='Sistema',version=t.version+1
  WHERE (t.order_company=NEW.company_id AND t.order_id=NEW.id_m8 OR EXISTS(SELECT 1 FROM web_order_process_tasks x WHERE x.task_id IN(t.id,t.parent_task_id) AND x.company_id=NEW.company_id AND x.order_id=NEW.id_m8))
  AND cancelled_task_order(t) IS NOT NULL AND (t.status<>'completed' OR NOT coalesce(t.source_resolved,false));
 END IF;
 RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS zz_cancelled_order_tasks ON m8_ordens_servico;
CREATE TRIGGER zz_cancelled_order_tasks AFTER INSERT OR UPDATE ON m8_ordens_servico FOR EACH ROW EXECUTE FUNCTION close_cancelled_order_tasks();
REVOKE ALL ON FUNCTION enforce_cancelled_order_task(),note_cancelled_order_task(),close_cancelled_order_tasks() FROM PUBLIC,anon,authenticated;
UPDATE web_tasks t SET status='completed',source_resolved=true,completed_at=coalesce(t.completed_at,now()),updated_at=now(),updated_by='Sistema',version=t.version+1
WHERE cancelled_task_order(t) IS NOT NULL AND (t.status<>'completed' OR NOT coalesce(t.source_resolved,false));
COMMIT;
