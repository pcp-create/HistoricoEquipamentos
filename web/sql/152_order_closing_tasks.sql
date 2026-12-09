BEGIN;
CREATE FUNCTION complete_order_closing_tasks(p_company integer,p_order bigint) RETURNS void LANGUAGE plpgsql AS $$
DECLARE t record;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM m8_ordens_servico WHERE company_id=p_company AND id_m8=p_order AND status IN('Processado','Processada')) THEN RETURN;END IF;
 FOR t IN UPDATE web_tasks SET status='completed',kanban_column=NULL,completed_at=now(),source_resolved=true,updated_at=now(),updated_by='Sistema',version=version+1
 WHERE order_company=p_company AND order_id=p_order AND status<>'completed'
 AND source_key ~ '^(manual:)?order-report-task:' AND lower(btrim(action_name))='efetuar fechamento' RETURNING id LOOP
 INSERT INTO web_task_notes(task_id,title,description,automatic,created_by,created_name)
 VALUES(t.id,'Fechamento concluído automaticamente','A OS vinculada atingiu o status Processado.',true,'Sistema','Sistema');
 END LOOP;
END $$;
CREATE FUNCTION order_closing_task_sync() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_TABLE_NAME='m8_ordens_servico' THEN PERFORM complete_order_closing_tasks(NEW.company_id,NEW.id_m8);
 ELSIF NEW.source_key ~ '^(manual:)?order-report-task:' AND lower(btrim(NEW.action_name))='efetuar fechamento' THEN PERFORM complete_order_closing_tasks(NEW.order_company,NEW.order_id);
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER order_closing_os AFTER INSERT OR UPDATE OF status ON m8_ordens_servico FOR EACH ROW EXECUTE FUNCTION order_closing_task_sync();
CREATE TRIGGER order_closing_task AFTER INSERT OR UPDATE OF source_key,action_name,order_company,order_id ON web_tasks FOR EACH ROW EXECUTE FUNCTION order_closing_task_sync();
SELECT complete_order_closing_tasks(order_company,order_id) FROM web_tasks WHERE status<>'completed' AND source_key ~ '^(manual:)?order-report-task:' AND lower(btrim(action_name))='efetuar fechamento' GROUP BY order_company,order_id;
REVOKE ALL ON FUNCTION complete_order_closing_tasks(integer,bigint),order_closing_task_sync() FROM PUBLIC,anon,authenticated;
COMMIT;
