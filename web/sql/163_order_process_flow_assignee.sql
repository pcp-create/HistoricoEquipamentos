BEGIN;

-- The OS parent follows the configured flow area. Operation and closing tasks
-- have their own owners and are deliberately excluded.
CREATE OR REPLACE FUNCTION route_order_process_parent(p_company integer,p_order bigint)
RETURNS integer LANGUAGE plpgsql AS $$
DECLARE order_row record;task_row record;target text;target_name text;area_name text;
        old_name text;next_status text;done boolean;changed record;
BEGIN
 SELECT status,status_lancamento_id,status_lancamento_nome INTO order_row
 FROM m8_ordens_servico WHERE company_id=p_company AND id_m8=p_order;
 IF NOT FOUND THEN RETURN 0; END IF;
 done:=order_row.status IN('Processado','Processada');
 next_status:=coalesce(order_row.status_lancamento_nome,'Ordem de Serviço');
 IF NOT done AND lower(coalesce(order_row.status,'')) NOT IN('cancelado','cancelada','excluida','excluido') THEN
  SELECT f.area,r.recipient,coalesce(nullif(u.display_name,''),u.email)
  INTO area_name,target,target_name
  FROM web_service_flow_owners f
  JOIN web_service_flow_recipients r ON r.area=f.area
  JOIN web_user_access u ON u.email=r.recipient AND u.enabled
  WHERE f.flow_status_id=order_row.status_lancamento_id;
 END IF;

 FOR task_row IN
  SELECT t.id,t.assigned_to,t.status,t.source_status,t.source_resolved
  FROM web_order_process_tasks x JOIN web_tasks t ON t.id=x.task_id
  WHERE x.company_id=p_company AND x.order_id=p_order
    AND t.source_key LIKE 'manual:order-process:%'
    AND NOT EXISTS(SELECT 1 FROM crm_closings cl WHERE cl.task_id=t.id)
  FOR UPDATE OF t
 LOOP
  -- Preserve a completed task until an actual OS change reopens it.
  IF task_row.status='completed'
     AND task_row.source_status IS NOT DISTINCT FROM next_status
     AND task_row.source_resolved IS NOT DISTINCT FROM done THEN
   target:=NULL;
  END IF;
  IF task_row.source_status IS NOT DISTINCT FROM next_status
     AND task_row.source_resolved IS NOT DISTINCT FROM done
     AND (target IS NULL OR task_row.assigned_to IS NOT DISTINCT FROM target) THEN
   CONTINUE;
  END IF;
  UPDATE web_tasks t SET source_status=next_status,
   assigned_to=coalesce(target,t.assigned_to),
   first_assigned_at=CASE WHEN target IS NOT NULL THEN coalesce(t.first_assigned_at,now()) ELSE t.first_assigned_at END,
   status=CASE WHEN done THEN 'completed' WHEN t.status='completed' THEN 'not_started' ELSE t.status END,
   source_resolved=done,
   completed_at=CASE WHEN done THEN coalesce(t.completed_at,now()) ELSE NULL END,
   updated_at=now(),updated_by='Sistema',version=t.version+1
  WHERE t.id=task_row.id RETURNING t.version INTO changed;
  IF target IS NOT NULL AND task_row.assigned_to IS DISTINCT FROM target THEN
   SELECT coalesce(nullif(display_name,''),email) INTO old_name
   FROM web_user_access WHERE email=task_row.assigned_to;
   INSERT INTO web_task_notes(task_id,title,description,automatic,created_by,created_name)
   VALUES(task_row.id,'Responsável ajustado pelo fluxo da OS',
    'Status Fluxo: '||coalesce(order_row.status_lancamento_nome,order_row.status_lancamento_id::text,'Não informado')||
    '. Área: '||area_name||'. De: '||coalesce(old_name,task_row.assigned_to,'Não atribuído')||
    '. Para: '||target_name||'.',true,'Sistema','Sistema');
   INSERT INTO web_task_notifications(task_id,task_version,recipient,kind,assignment_reason)
   VALUES(task_row.id,changed.version,target,'assignment','Responsável definido pelo Status Fluxo da OS')
   ON CONFLICT DO NOTHING;
  END IF;
 END LOOP;
 RETURN 1;
END $$;

CREATE OR REPLACE FUNCTION sync_order_process_parent() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 PERFORM route_order_process_parent(NEW.company_id,NEW.id_m8);
 RETURN NEW;
END $$;
CREATE OR REPLACE FUNCTION route_new_order_process_parent() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_TABLE_NAME='web_order_process_tasks' THEN
  PERFORM route_order_process_parent(NEW.company_id,NEW.order_id);
 ELSIF NEW.source_key LIKE 'manual:order-process:%' AND OLD.source_key IS DISTINCT FROM NEW.source_key
       AND NEW.order_company IS NOT NULL AND NEW.order_id IS NOT NULL THEN
  PERFORM route_order_process_parent(NEW.order_company,NEW.order_id);
 END IF;
 RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS route_new_order_process_link ON web_order_process_tasks;
CREATE TRIGGER route_new_order_process_link AFTER INSERT OR UPDATE OF task_id ON web_order_process_tasks
 FOR EACH ROW EXECUTE FUNCTION route_new_order_process_parent();
DROP TRIGGER IF EXISTS route_new_order_process_identity ON web_tasks;
CREATE TRIGGER route_new_order_process_identity AFTER UPDATE OF source_key ON web_tasks
 FOR EACH ROW EXECUTE FUNCTION route_new_order_process_parent();
REVOKE ALL ON FUNCTION route_order_process_parent(integer,bigint),sync_order_process_parent(),route_new_order_process_parent() FROM PUBLIC,anon,authenticated;

-- Reconcile only open ordinary parent tasks with a valid active recipient.
DO $$ DECLARE item record;BEGIN
 FOR item IN
  SELECT x.company_id,x.order_id
  FROM web_order_process_tasks x
  JOIN web_tasks t ON t.id=x.task_id
  JOIN m8_ordens_servico o ON o.company_id=x.company_id AND o.id_m8=x.order_id
  JOIN web_service_flow_owners f ON f.flow_status_id=o.status_lancamento_id
  JOIN web_service_flow_recipients r ON r.area=f.area
  JOIN web_user_access u ON u.email=r.recipient AND u.enabled
  WHERE t.source_key LIKE 'manual:order-process:%' AND t.status<>'completed'
    AND lower(coalesce(o.status,'')) NOT IN('processado','processada','cancelado','cancelada','excluida','excluido')
    AND t.assigned_to IS DISTINCT FROM r.recipient
 LOOP
  PERFORM route_order_process_parent(item.company_id,item.order_id);
 END LOOP;
END $$;
COMMIT;
