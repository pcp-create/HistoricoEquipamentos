BEGIN;
ALTER TABLE web_tasks ADD COLUMN IF NOT EXISTS parent_task_id bigint REFERENCES web_tasks(id);
ALTER TABLE web_tasks ADD COLUMN IF NOT EXISTS operation_position integer;
CREATE TABLE IF NOT EXISTS web_order_process_tasks (
 company_id integer NOT NULL,order_id bigint NOT NULL,task_id bigint NOT NULL REFERENCES web_tasks(id),
 PRIMARY KEY(company_id,order_id)
);
ALTER TABLE web_order_process_tasks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON web_order_process_tasks FROM PUBLIC,anon,authenticated;
CREATE INDEX IF NOT EXISTS web_task_parent_idx ON web_tasks(parent_task_id);
CREATE OR REPLACE FUNCTION ensure_order_process_task(company integer,os bigint,actor text DEFAULT 'Sistema') RETURNS bigint LANGUAGE plpgsql AS $$
DECLARE parent bigint;order_row record;candidate record;ids bigint[];child record;new_child bigint;
BEGIN
 PERFORM pg_advisory_xact_lock(728001);
 SELECT task_id INTO parent FROM web_order_process_tasks WHERE company_id=company AND order_id=os;
 IF parent IS NOT NULL THEN RETURN parent; END IF;
 SELECT * INTO order_row FROM m8_ordens_servico WHERE company_id=company AND id_m8=os;
 IF NOT FOUND THEN RAISE EXCEPTION 'OS não encontrada para vincular a tarefa principal'; END IF;
 SELECT task_id INTO parent FROM crm_closings WHERE company_id=company AND order_id=os;
 IF parent IS NULL THEN
  SELECT array_agg(DISTINCT t.id) INTO ids FROM crm_order_links l JOIN crm_proposals p ON p.id=l.proposal_id JOIN web_tasks t ON
   t.source_key IN('manual:crm-opportunity:'||p.opportunity_id,'manual:crm-visit:'||p.opportunity_id)
   OR EXISTS(SELECT 1 FROM crm_task_opportunities x WHERE x.task_id=t.id AND x.opportunity_id=p.opportunity_id)
   WHERE l.company_id=company AND l.order_id=os AND t.parent_task_id IS NULL;
  IF cardinality(ids)>1 THEN RAISE EXCEPTION 'A OS possui mais de um processo comercial principal. Confira os vínculos.'; END IF;
  parent:=ids[1];
 END IF;
 IF parent IS NULL THEN
  INSERT INTO web_tasks(source_key,cycle,origin,title,equipment_name,customer,source_status,priority,assigned_to,created_by,updated_by,order_company,order_id,order_number,status,source_resolved,completed_at)
  VALUES('manual:order-process:'||company||':'||os,'manual','Ordem de Serviço','Acompanhar OS '||coalesce(order_row.numero_sequencia,os),coalesce(order_row.equipamento,''),coalesce(order_row.cliente_nome,''),coalesce(order_row.status_lancamento_nome,'Ordem de Serviço'),'normal',
   coalesce((SELECT assigned_to FROM web_tasks WHERE order_company=company AND order_id=os ORDER BY id LIMIT 1),(SELECT email FROM web_user_access WHERE email=actor AND enabled)),actor,actor,company,os,coalesce(order_row.numero_sequencia,os)::text,
   CASE WHEN order_row.status IN('Processado','Processada') THEN 'completed' ELSE 'not_started' END,order_row.status IN('Processado','Processada'),CASE WHEN order_row.status IN('Processado','Processada') THEN now() END)
  RETURNING id INTO parent;
 END IF;
 INSERT INTO web_order_process_tasks VALUES(company,os,parent);
 -- Legacy closings already reused an operation task. Keep that identity as the parent,
 -- and give the operation its own child without moving or deleting historical notes.
 FOR child IN SELECT t.*,op.id op_id,op.position FROM web_tasks t JOIN web_service_operations op ON t.source_key='manual:schedule-operation:'||op.id WHERE t.id=parent LOOP
  UPDATE web_tasks SET source_key='manual:order-process:'||company||':'||os,parent_task_id=NULL,operation_position=NULL WHERE id=parent;
  INSERT INTO web_tasks(source_key,cycle,origin,title,equipment_name,customer,source_status,priority,assigned_to,created_by,updated_by,order_company,order_id,order_number,status,parent_task_id,operation_position)
  VALUES('manual:schedule-operation:'||child.op_id,'execution','Programação de OSs',child.title,child.equipment_name,child.customer,'reviewed',child.priority,child.assigned_to,actor,actor,company,os,child.order_number,'completed',parent,child.position) RETURNING id INTO new_child;
  UPDATE web_service_operation_workflows SET task_id=new_child WHERE operation_id=child.op_id;
  INSERT INTO web_task_notes(task_id,title,description,automatic,created_by,created_name) VALUES(new_child,'Operação vinculada à tarefa principal','Histórico anterior preservado na tarefa principal TAR-'||parent||'.',true,actor,'Sistema');
 END LOOP;
 UPDATE web_tasks t SET parent_task_id=parent,operation_position=op.position,status=CASE WHEN op.status IN('reviewed','completed') THEN 'completed' WHEN op.status IS NOT NULL AND t.status='completed' THEN 'in_progress' ELSE t.status END,source_resolved=op.status IN('reviewed','completed'),completed_at=CASE WHEN op.status IN('reviewed','completed') THEN coalesce(t.completed_at,now()) END FROM web_service_operations op JOIN web_service_schedules s ON s.id=op.schedule_id
 WHERE s.company_id=company AND s.order_id=os AND t.source_key='manual:schedule-operation:'||op.id AND t.id<>parent;
 INSERT INTO web_task_notes(task_id,title,description,automatic,created_by,created_name) VALUES(parent,'Tarefa principal da OS','As operações possuem tarefas próprias /01, /02… A tarefa principal acompanha o fluxo da OS e o fechamento.',true,actor,'Sistema');
 RETURN parent;
END $$;
CREATE OR REPLACE FUNCTION sync_order_process_parent() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 UPDATE web_tasks t SET source_status=coalesce(NEW.status_lancamento_nome,'Ordem de Serviço'),
 status=CASE WHEN NEW.status IN('Processado','Processada') THEN 'completed' WHEN t.status='completed' THEN 'not_started' ELSE t.status END,
 source_resolved=NEW.status IN('Processado','Processada'),completed_at=CASE WHEN NEW.status IN('Processado','Processada') THEN coalesce(t.completed_at,now()) END,updated_at=now(),updated_by='Sistema',version=t.version+1
 FROM web_order_process_tasks x WHERE x.company_id=NEW.company_id AND x.order_id=NEW.id_m8 AND t.id=x.task_id
 AND t.source_key LIKE 'manual:order-process:%' AND NOT EXISTS(SELECT 1 FROM crm_closings cl WHERE cl.task_id=t.id)
 AND (t.source_status IS DISTINCT FROM coalesce(NEW.status_lancamento_nome,'Ordem de Serviço') OR t.source_resolved IS DISTINCT FROM (NEW.status IN('Processado','Processada')));
 RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS order_process_parent_sync ON m8_ordens_servico;
CREATE TRIGGER order_process_parent_sync AFTER UPDATE ON m8_ordens_servico FOR EACH ROW EXECUTE FUNCTION sync_order_process_parent();
REVOKE ALL ON FUNCTION ensure_order_process_task(integer,bigint,text),sync_order_process_parent() FROM PUBLIC,anon,authenticated;
CREATE OR REPLACE FUNCTION sync_operation_task_position() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 UPDATE web_tasks SET operation_position=NEW.position WHERE source_key='manual:schedule-operation:'||NEW.id AND parent_task_id IS NOT NULL AND operation_position IS DISTINCT FROM NEW.position;
 RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS operation_task_position_sync ON web_service_operations;
CREATE TRIGGER operation_task_position_sync AFTER UPDATE OF position ON web_service_operations FOR EACH ROW EXECUTE FUNCTION sync_operation_task_position();
REVOKE ALL ON FUNCTION sync_operation_task_position() FROM PUBLIC,anon,authenticated;
-- Existing operation histories remain on their original task identifiers.
DO $$ DECLARE os record; BEGIN
 FOR os IN SELECT DISTINCT order_company company,order_id FROM web_tasks WHERE source_key LIKE 'manual:schedule-operation:%' AND order_company IS NOT NULL AND order_id IS NOT NULL LOOP
  PERFORM ensure_order_process_task(os.company::integer,os.order_id,'Sistema');
 END LOOP;
END $$;
-- Restore an operational identity for dispatched operations that the former CRM flow
-- represented only through its principal task. No historical task or note is deleted.
DO $$ DECLARE op record;parent bigint;child bigint;BEGIN
 FOR op IN SELECT p.*,s.company_id,s.order_id,s.created_by planner FROM web_service_operations p JOIN web_service_schedules s ON s.id=p.schedule_id WHERE p.sent_at IS NOT NULL AND p.status<>'cancelled' ORDER BY s.id,p.position LOOP
  parent:=ensure_order_process_task(op.company_id::integer,op.order_id,'Sistema');
  SELECT id INTO child FROM web_tasks WHERE source_key='manual:schedule-operation:'||op.id;
  IF child IS NULL THEN
   SELECT t.id INTO child FROM web_service_operation_workflows w JOIN web_tasks t ON t.id=w.task_id WHERE w.operation_id=op.id AND t.id<>parent AND t.source_key LIKE 'manual:merged-process:%';
   IF child IS NOT NULL THEN UPDATE web_tasks SET source_key='manual:schedule-operation:'||op.id,status=CASE WHEN op.status IN('reviewed','completed') THEN 'completed' ELSE 'in_progress' END,source_resolved=op.status IN('reviewed','completed'),completed_at=CASE WHEN op.status IN('reviewed','completed') THEN coalesce(completed_at,now()) END WHERE id=child; END IF;
  END IF;
  IF child IS NULL THEN
   INSERT INTO web_tasks(source_key,cycle,origin,title,equipment_name,customer,source_status,priority,assigned_to,created_by,updated_by,order_company,order_id,order_number,status,parent_task_id,operation_position)
   SELECT 'manual:schedule-operation:'||op.id,'execution','Programação de OSs','OS '||coalesce(o.numero_sequencia,o.id_m8)||' · Operação '||op.position,coalesce(o.equipamento,''),coalesce(o.cliente_nome,''),op.status,'normal',(SELECT email FROM web_user_access WHERE email=CASE WHEN op.status IN('awaiting_review','reviewed','completed') THEN op.planner ELSE coalesce(nullif(op.document->>'responsible',''),op.planner) END),'Sistema','Sistema',op.company_id,op.order_id,coalesce(o.numero_sequencia,o.id_m8)::text,CASE WHEN op.status IN('reviewed','completed') THEN 'completed' ELSE 'in_progress' END,parent,op.position
   FROM m8_ordens_servico o WHERE o.company_id=op.company_id AND o.id_m8=op.order_id RETURNING id INTO child;
   INSERT INTO web_task_notes(task_id,title,description,automatic,created_by,created_name) VALUES(child,'Operação vinculada à tarefa principal','Acompanhamento individual da operação. Histórico do processo preservado na TAR-'||parent||'.',true,'Sistema','Sistema');
  END IF;
  UPDATE web_tasks SET parent_task_id=parent,operation_position=op.position,status=CASE WHEN op.status IN('reviewed','completed') THEN 'completed' WHEN status='completed' THEN 'in_progress' ELSE status END,source_resolved=op.status IN('reviewed','completed'),completed_at=CASE WHEN op.status IN('reviewed','completed') THEN coalesce(completed_at,now()) END WHERE id=child;
  INSERT INTO web_service_operation_workflows(operation_id,task_id,planner,phase) VALUES(op.id,child,op.planner,CASE WHEN op.status IN('reviewed','completed') THEN 'reviewed' WHEN op.status='awaiting_review' THEN 'review' ELSE 'execution' END)
  ON CONFLICT(operation_id) DO UPDATE SET task_id=EXCLUDED.task_id;
 END LOOP;
END $$;
-- Reconciliation must not absorb child operations into the commercial task again.
DO $$ DECLARE definition text;BEGIN
 definition:=pg_get_functiondef('reconcile_commercial_processes()'::regprocedure);
 IF position('AND t.parent_task_id IS NULL' IN definition)=0 THEN
  definition:=replace(definition,'AND t.id<>canonical','AND t.id<>canonical AND t.parent_task_id IS NULL');
  EXECUTE definition;
 END IF;
END $$;
COMMIT;
