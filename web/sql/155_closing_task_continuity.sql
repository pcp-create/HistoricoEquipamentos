BEGIN;
CREATE OR REPLACE FUNCTION refresh_commercial_task(oid uuid) RETURNS bigint LANGUAGE plpgsql AS $$
DECLARE t record;o record;p record;orders record;prior record;label text;stage text;done boolean:=false;recipient text;planning boolean:=false;changed record;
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
 INTO orders FROM (SELECT DISTINCT l.company_id,l.order_id FROM crm_order_links l JOIN crm_proposals cp ON cp.id=l.proposal_id WHERE cp.opportunity_id=oid AND l.order_id IS NOT NULL UNION SELECT cl.company_id,cl.order_id FROM crm_closings cl JOIN crm_proposals cp ON cp.id=cl.proposal_id WHERE cp.opportunity_id=oid AND cl.state='complete') links
 LEFT JOIN m8_ordens_servico os ON os.company_id=links.company_id AND os.id_m8=links.order_id;
 IF orders.n>0 THEN
  label:=orders.label;stage:='order:'||orders.key;done:=coalesce(orders.done,false);
  IF orders.n=1 THEN
   SELECT f.area='Planejamento',CASE WHEN f.area='Planejamento' THEN 'atendimento2@rjcompressores.com.br' ELSE r.recipient END
   INTO planning,recipient FROM m8_ordens_servico os JOIN web_service_flow_owners f ON f.flow_status_id=os.status_lancamento_id
   LEFT JOIN web_service_flow_recipients r ON r.area=f.area WHERE os.company_id=orders.company AND os.id_m8=orders.os;
   IF NOT EXISTS(SELECT 1 FROM web_user_access WHERE email=recipient AND enabled) THEN recipient:=NULL;END IF;
   IF lower(coalesce(t.assigned_to,''))='atendimento@rjcompressores.com.br' THEN recipient:=NULL;END IF;
   IF planning AND NOT done AND EXISTS(SELECT 1 FROM web_user_access WHERE email='atendimento2@rjcompressores.com.br' AND enabled) THEN
    FOR changed IN
     UPDATE web_tasks x SET assigned_to='atendimento2@rjcompressores.com.br',updated_by='Sistema',updated_at=now(),version=version+1
     WHERE x.source_key LIKE 'manual:crm-review:%' AND split_part(x.source_key,':',3) IN(SELECT id::text FROM crm_proposals WHERE opportunity_id=oid)
       AND x.status<>'completed' AND lower(coalesce(x.assigned_to,'')) NOT IN('atendimento@rjcompressores.com.br','atendimento2@rjcompressores.com.br')
     RETURNING x.id
    LOOP
     INSERT INTO web_task_notes(task_id,title,description,automatic,created_by,created_name)
     VALUES(changed.id,'Responsável ajustado pelo fluxo da OS','Fluxo Planejamento: tarefa atribuída à Priscyla de Oliveira Barbosa. Tarefas da Ana Paula Machado são preservadas.',true,'Sistema','Sistema');
    END LOOP;
   END IF;
  END IF;
 ELSE
  SELECT cp.*,coalesce(w.state,'creating') workflow_state,w.customer_state INTO p FROM crm_proposals cp LEFT JOIN crm_proposal_workflows w ON w.proposal_id=cp.id WHERE cp.opportunity_id=oid ORDER BY (cp.status NOT IN('cancelled','lost')) DESC,cp.created_at DESC,cp.id DESC LIMIT 1;
  IF FOUND THEN
   stage:=CASE WHEN p.status='won' THEN 'order' WHEN p.status<>'pending' THEN p.status WHEN p.workflow_state='sent' AND p.customer_state='negotiation' AND NOT EXISTS(SELECT 1 FROM crm_closings WHERE proposal_id=p.id) THEN 'negotiation' ELSE p.workflow_state END;
   label:=coalesce(p.proposal_code,p.title)||': '||CASE WHEN EXISTS(SELECT 1 FROM crm_closings WHERE proposal_id=p.id) THEN CASE stage WHEN 'creating' THEN 'Em fechamento' WHEN 'in_review' THEN 'Em Revisão' WHEN 'reviewed' THEN 'Aguardando Envio de fechamento' WHEN 'sent' THEN 'Enviado ao Cliente' WHEN 'order' THEN 'Faturado' ELSE stage END ELSE CASE stage WHEN 'creating' THEN 'Em criação' WHEN 'in_review' THEN 'Em revisão' WHEN 'reviewed' THEN 'Aguardando envio' WHEN 'sent' THEN 'Enviado ao cliente' WHEN 'negotiation' THEN 'Em negociação' WHEN 'financial' THEN 'Aprovação financeira' WHEN 'order' THEN 'Pedido de Venda' WHEN 'cancelled' THEN 'Cancelada' ELSE stage END END;
   stage:='proposal:'||p.id||':'||stage;
  ELSE
   stage:=CASE WHEN o.status='open' THEN coalesce(o.commercial->>'stage','prospecting') ELSE o.status END;
   label:='OP-'||o.number||': '||CASE stage WHEN 'prospecting' THEN 'Prospecção' WHEN 'qualification' THEN 'Qualificação' WHEN 'proposal' THEN 'Proposta' WHEN 'negotiation' THEN 'Em negociação' WHEN 'won' THEN 'Ganha' WHEN 'lost' THEN 'Perdida' WHEN 'cancelled' THEN 'Cancelada' ELSE stage END;
   stage:='opportunity:'||oid||':'||stage;
  END IF;
 END IF;
 IF done THEN recipient:=NULL;END IF;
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
 IF planning AND NOT done AND recipient IS NOT NULL AND t.assigned_to IS DISTINCT FROM recipient THEN
  INSERT INTO web_task_notes(task_id,title,description,automatic,created_by,created_name)
  VALUES(t.id,'Responsável ajustado pelo fluxo da OS','Fluxo Planejamento: tarefa atribuída à Priscyla de Oliveira Barbosa. Responsável anterior: '||coalesce(t.assigned_to,'Não atribuído')||'.',true,'Sistema','Sistema');
 END IF;
 RETURN t.id;
END $$;
CREATE FUNCTION refresh_closing_order_process() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE entry record;
BEGIN
 FOR entry IN SELECT p.opportunity_id FROM crm_closings cl JOIN crm_proposals p ON p.id=cl.proposal_id WHERE cl.company_id=NEW.company_id AND cl.order_id=NEW.id_m8 AND cl.state='complete'
 LOOP PERFORM refresh_commercial_task(entry.opportunity_id);END LOOP;
 RETURN NEW;
END $$;
CREATE TRIGGER closing_order_process AFTER INSERT OR UPDATE ON m8_ordens_servico FOR EACH ROW EXECUTE FUNCTION refresh_closing_order_process();
REVOKE ALL ON FUNCTION refresh_closing_order_process() FROM PUBLIC,anon,authenticated;
COMMIT;
