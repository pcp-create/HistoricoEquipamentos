BEGIN;
CREATE TABLE IF NOT EXISTS web_task_process_stages (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 task_id bigint NOT NULL REFERENCES web_tasks(id),stage_key text NOT NULL,label text NOT NULL,
 entered_at timestamptz NOT NULL DEFAULT now(),exited_at timestamptz,
 duration_seconds numeric GENERATED ALWAYS AS (extract(epoch FROM (exited_at-entered_at))) STORED,
 historical_start_unknown boolean NOT NULL DEFAULT false
);
CREATE UNIQUE INDEX IF NOT EXISTS web_task_process_stages_current ON web_task_process_stages(task_id) WHERE exited_at IS NULL;
ALTER TABLE web_task_process_stages ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON web_task_process_stages FROM PUBLIC,anon,authenticated;
CREATE OR REPLACE FUNCTION refresh_commercial_task(oid uuid) RETURNS bigint LANGUAGE plpgsql AS $$
DECLARE t record;o record;p record;orders record;prior record;label text;stage text;done boolean:=false;recipient text;
BEGIN
 SELECT * INTO o FROM crm_opportunities WHERE id=oid;
 IF NOT FOUND THEN RETURN NULL; END IF;
 SELECT x.* INTO t FROM web_tasks x WHERE x.source_key IN('manual:crm-opportunity:'||oid,'manual:crm-visit:'||oid)
 OR EXISTS(SELECT 1 FROM crm_task_opportunities l WHERE l.task_id=x.id AND l.opportunity_id=oid)
 ORDER BY CASE WHEN x.source_key IN('manual:crm-opportunity:'||oid,'manual:crm-visit:'||oid) THEN 0 ELSE 1 END,x.id LIMIT 1 FOR UPDATE;
 IF NOT FOUND THEN RETURN NULL; END IF;
 SELECT count(*) n,bool_and(os.status IN('Processado','Processada') AND os.id_m8 IS NOT NULL) done,
 string_agg('OS '||coalesce(os.numero_sequencia,links.order_id)::text||': '||CASE WHEN os.status IN('Processado','Processada') THEN 'Processado' ELSE coalesce(nullif(os.status_lancamento_nome,''),'Aguardando sincronização da OS') END,' · ' ORDER BY links.company_id,links.order_id) label,
 string_agg(links.company_id||':'||links.order_id||':'||coalesce(os.status,'')||':'||coalesce(os.status_lancamento_id::text,''),'|' ORDER BY links.company_id,links.order_id) key,
 min(links.company_id) company,min(links.order_id) os
 INTO orders FROM (SELECT DISTINCT l.company_id,l.order_id FROM crm_order_links l JOIN crm_proposals cp ON cp.id=l.proposal_id WHERE cp.opportunity_id=oid AND l.order_id IS NOT NULL) links
 LEFT JOIN m8_ordens_servico os ON os.company_id=links.company_id AND os.id_m8=links.order_id;
 IF orders.n>0 THEN
  label:=orders.label;stage:='order:'||orders.key;done:=coalesce(orders.done,false);
  IF orders.n=1 THEN
   SELECT r.recipient INTO recipient FROM m8_ordens_servico os JOIN web_service_flow_owners f ON f.flow_status_id=os.status_lancamento_id JOIN web_service_flow_recipients r ON r.area=f.area JOIN web_user_access u ON u.email=r.recipient AND u.enabled WHERE os.company_id=orders.company AND os.id_m8=orders.os;
  END IF;
 ELSE
  SELECT cp.*,coalesce(w.state,'creating') workflow_state,w.customer_state INTO p FROM crm_proposals cp LEFT JOIN crm_proposal_workflows w ON w.proposal_id=cp.id WHERE cp.opportunity_id=oid ORDER BY (cp.status NOT IN('cancelled','lost')) DESC,cp.created_at DESC,cp.id DESC LIMIT 1;
  IF FOUND THEN
   stage:=CASE WHEN p.status='won' THEN 'order' WHEN p.status<>'pending' THEN p.status WHEN p.workflow_state='sent' AND p.customer_state='negotiation' THEN 'negotiation' ELSE p.workflow_state END;
   label:=coalesce(p.proposal_code,p.title)||': '||CASE stage WHEN 'creating' THEN 'Em criação' WHEN 'in_review' THEN 'Em revisão' WHEN 'reviewed' THEN 'Aguardando envio' WHEN 'sent' THEN 'Enviado ao cliente' WHEN 'negotiation' THEN 'Em negociação' WHEN 'financial' THEN 'Aprovação financeira' WHEN 'order' THEN 'Pedido de Venda' WHEN 'cancelled' THEN 'Cancelada' ELSE stage END;
   stage:='proposal:'||p.id||':'||stage;
  ELSE
   stage:=CASE WHEN o.status='open' THEN coalesce(o.commercial->>'stage','prospecting') ELSE o.status END;
   label:='OP-'||o.number||': '||CASE stage WHEN 'prospecting' THEN 'Prospecção' WHEN 'qualification' THEN 'Qualificação' WHEN 'proposal' THEN 'Proposta' WHEN 'negotiation' THEN 'Em negociação' WHEN 'won' THEN 'Ganha' WHEN 'lost' THEN 'Perdida' WHEN 'cancelled' THEN 'Cancelada' ELSE stage END;
   stage:='opportunity:'||oid||':'||stage;
  END IF;
 END IF;
 SELECT * INTO prior FROM web_task_process_stages WHERE task_id=t.id AND exited_at IS NULL FOR UPDATE;
 IF prior.id IS NULL OR prior.stage_key IS DISTINCT FROM stage THEN
  IF prior.id IS NOT NULL THEN UPDATE web_task_process_stages SET exited_at=now() WHERE id=prior.id; END IF;
  INSERT INTO web_task_process_stages(task_id,stage_key,label,historical_start_unknown) VALUES(t.id,stage,label,prior.id IS NULL);
  INSERT INTO web_task_notes(task_id,title,description,automatic,created_by,created_name) VALUES(t.id,'Etapa do processo alterada',CASE WHEN prior.id IS NULL THEN 'Início do acompanhamento estruturado. Duração anterior desconhecida. ' ELSE 'Etapa anterior: '||prior.label||'. Permanência registrada: '||round(extract(epoch FROM(now()-prior.entered_at)))||' segundos. ' END||'Etapa atual: '||label,true,'Sistema','Sistema');
 END IF;
 UPDATE web_tasks SET source_status=label,title=CASE WHEN orders.n>0 THEN left('Acompanhar '||label,160) ELSE title END,origin=CASE WHEN orders.n>0 THEN 'Ordem de Serviço' ELSE origin END,order_company=CASE WHEN orders.n=1 THEN orders.company ELSE order_company END,order_id=CASE WHEN orders.n=1 THEN orders.os ELSE order_id END,
 order_number=CASE WHEN orders.n=1 THEN coalesce((SELECT coalesce(numero_sequencia,id_m8)::text FROM m8_ordens_servico WHERE company_id=orders.company AND id_m8=orders.os),orders.os::text) ELSE order_number END,
 assigned_to=coalesce(recipient,assigned_to),status=CASE WHEN done THEN 'completed' WHEN status='completed' THEN 'not_started' ELSE status END,source_resolved=done,completed_at=CASE WHEN done THEN coalesce(completed_at,now()) ELSE NULL END,
 updated_by='Sistema',updated_at=now(),version=version+1 WHERE id=t.id AND (source_status IS DISTINCT FROM label OR (status='completed') IS DISTINCT FROM done OR source_resolved IS DISTINCT FROM done OR (orders.n=1 AND (order_company IS DISTINCT FROM orders.company OR order_id IS DISTINCT FROM orders.os)) OR (recipient IS NOT NULL AND assigned_to IS DISTINCT FROM recipient));
 RETURN t.id;
END $$;
CREATE OR REPLACE FUNCTION refresh_changed_commercial_process() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE oid uuid;entry record;visit record;prior record;stage text;
BEGIN
 IF pg_trigger_depth()>1 THEN RETURN NEW; END IF;
 IF TG_TABLE_NAME='crm_opportunities' THEN PERFORM refresh_commercial_task(NEW.id);
 ELSIF TG_TABLE_NAME='crm_proposals' THEN PERFORM refresh_commercial_task(NEW.opportunity_id);
 ELSIF TG_TABLE_NAME IN('crm_order_links','crm_proposal_workflows') THEN SELECT opportunity_id INTO oid FROM crm_proposals WHERE id=NEW.proposal_id;PERFORM refresh_commercial_task(oid);
 ELSIF TG_TABLE_NAME='m8_ordens_servico' THEN FOR entry IN SELECT DISTINCT p.opportunity_id FROM crm_order_links l JOIN crm_proposals p ON p.id=l.proposal_id WHERE l.company_id=NEW.company_id AND l.order_id=NEW.id_m8 LOOP PERFORM refresh_commercial_task(entry.opportunity_id);END LOOP;
 ELSIF TG_TABLE_NAME='web_tasks' THEN
  IF NEW.source_key ~ '^(manual:)?visit:' THEN
   SELECT v.*,p.name purpose INTO visit FROM web_sales_visits v LEFT JOIN web_sales_visit_purposes p ON p.id=v.purpose_id WHERE v.id::text=regexp_replace(NEW.source_key,'^(manual:)?visit:','');
   IF FOUND THEN
    stage:='visit:'||visit.id||':'||coalesce(visit.purpose_id::text,'none');
    SELECT * INTO prior FROM web_task_process_stages WHERE task_id=NEW.id AND exited_at IS NULL FOR UPDATE;
    IF prior.id IS NULL OR prior.stage_key IS DISTINCT FROM stage THEN
     IF prior.id IS NOT NULL THEN UPDATE web_task_process_stages SET exited_at=now() WHERE id=prior.id;END IF;
     INSERT INTO web_task_process_stages(task_id,stage_key,label,historical_start_unknown) VALUES(NEW.id,stage,coalesce(visit.purpose,'Visita comercial'),prior.id IS NULL);
     INSERT INTO web_task_notes(task_id,title,description,automatic,created_by,created_name) VALUES(NEW.id,'Etapa do processo alterada',coalesce('Etapa anterior: '||prior.label||'. Permanência registrada: '||round(extract(epoch FROM(now()-prior.entered_at)))||' segundos. ','Início do acompanhamento estruturado; duração anterior desconhecida. ')||'Finalidade da visita: '||coalesce(visit.purpose,'Não informada'),true,'Sistema','Sistema');
    END IF;
   END IF;
  END IF;
  FOR entry IN SELECT o.id FROM crm_opportunities o WHERE NEW.source_key IN('manual:crm-opportunity:'||o.id,'manual:crm-visit:'||o.id) OR EXISTS(SELECT 1 FROM crm_task_opportunities l WHERE l.task_id=NEW.id AND l.opportunity_id=o.id) LOOP PERFORM refresh_commercial_task(entry.id);END LOOP;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER commercial_process_opportunity AFTER INSERT OR UPDATE ON crm_opportunities FOR EACH ROW EXECUTE FUNCTION refresh_changed_commercial_process();
CREATE TRIGGER commercial_process_proposal AFTER INSERT OR UPDATE ON crm_proposals FOR EACH ROW EXECUTE FUNCTION refresh_changed_commercial_process();
CREATE TRIGGER commercial_process_workflow AFTER INSERT OR UPDATE ON crm_proposal_workflows FOR EACH ROW EXECUTE FUNCTION refresh_changed_commercial_process();
CREATE TRIGGER commercial_process_order_link AFTER INSERT OR UPDATE ON crm_order_links FOR EACH ROW EXECUTE FUNCTION refresh_changed_commercial_process();
CREATE TRIGGER commercial_process_order AFTER INSERT OR UPDATE ON m8_ordens_servico FOR EACH ROW EXECUTE FUNCTION refresh_changed_commercial_process();
CREATE TRIGGER commercial_process_task AFTER INSERT OR UPDATE ON web_tasks FOR EACH ROW EXECUTE FUNCTION refresh_changed_commercial_process();
CREATE OR REPLACE FUNCTION reconcile_commercial_processes() RETURNS integer LANGUAGE plpgsql AS $$
DECLARE o record;canonical bigint;duplicate record;n integer:=0;
BEGIN
 FOR o IN SELECT id FROM crm_opportunities ORDER BY id LOOP
  canonical:=refresh_commercial_task(o.id);
  IF canonical IS NULL THEN CONTINUE;END IF;
  FOR duplicate IN SELECT DISTINCT t.id FROM crm_order_links l JOIN crm_proposals p ON p.id=l.proposal_id
   JOIN web_service_schedules s ON s.company_id=l.company_id AND s.order_id=l.order_id
   JOIN web_service_operations op ON op.schedule_id=s.id
   JOIN web_tasks t ON t.source_key='manual:schedule-operation:'||op.id::text
   WHERE p.opportunity_id=o.id AND t.id<>canonical
   AND NOT EXISTS(SELECT 1 FROM crm_order_links other JOIN crm_proposals cp ON cp.id=other.proposal_id WHERE other.company_id=l.company_id AND other.order_id=l.order_id AND cp.opportunity_id<>o.id)
  LOOP
   UPDATE web_tasks SET source_key='manual:merged-process:'||canonical||':'||id,source_status='Continuidade na TAR-'||canonical,status='completed',source_resolved=true,completed_at=coalesce(completed_at,now()),updated_at=now(),updated_by='Sistema',version=version+1 WHERE id=duplicate.id;
   INSERT INTO web_task_notes(task_id,title,description,automatic,created_by,created_name) VALUES(canonical,'Continuidade do processo unificada','A tarefa operacional duplicada TAR-'||duplicate.id||' foi incorporada a este processo. Histórico e anexos preservados em /tarefas?task='||duplicate.id,true,'Sistema','Sistema');
  END LOOP;
  n:=n+1;
 END LOOP;
 RETURN n;
END $$;
REVOKE ALL ON FUNCTION reconcile_commercial_processes() FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION refresh_commercial_task(uuid),refresh_changed_commercial_process() FROM PUBLIC,anon,authenticated;
COMMIT;
