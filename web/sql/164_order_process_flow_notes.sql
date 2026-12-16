BEGIN;

-- Record the previous flow stage on the ordinary OS parent task. The period
-- trigger closes it later in the same UPDATE, so now() is its exit instant.
CREATE OR REPLACE FUNCTION sync_order_process_parent() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE task_id bigint; period_row record; elapsed_seconds bigint; elapsed_text text;
        previous_label text; current_label text; duration_text text;
BEGIN
 PERFORM route_order_process_parent(NEW.company_id,NEW.id_m8);
 IF OLD.status_lancamento_id IS NOT DISTINCT FROM NEW.status_lancamento_id THEN
  RETURN NEW;
 END IF;
 SELECT t.id INTO task_id
 FROM web_order_process_tasks x JOIN web_tasks t ON t.id=x.task_id
 WHERE x.company_id=NEW.company_id AND x.order_id=NEW.id_m8
   AND t.source_key LIKE 'manual:order-process:%'
   AND NOT EXISTS(SELECT 1 FROM crm_closings cl WHERE cl.task_id=t.id)
 ORDER BY t.id LIMIT 1;
 IF task_id IS NULL THEN RETURN NEW; END IF;

 SELECT entered_at,exited_at,historical_start_unknown INTO period_row
 FROM web_service_flow_periods
 WHERE company_id=NEW.company_id AND order_id=NEW.id_m8
   AND flow_status_id IS NOT DISTINCT FROM OLD.status_lancamento_id
 ORDER BY entered_at DESC,id DESC LIMIT 1;
 IF FOUND THEN
  elapsed_seconds:=greatest(0,floor(extract(epoch FROM(coalesce(period_row.exited_at,now())-period_row.entered_at)))::bigint);
  elapsed_text:=format('%s dia(s) %s:%s:%s',elapsed_seconds/86400,
   lpad(((elapsed_seconds%86400)/3600)::text,2,'0'),
   lpad(((elapsed_seconds%3600)/60)::text,2,'0'),
   lpad((elapsed_seconds%60)::text,2,'0'));
  duration_text:=CASE WHEN period_row.historical_start_unknown
   THEN 'Tempo acompanhado na etapa anterior: '||elapsed_text||'. Início histórico desconhecido.'
   ELSE 'Tempo na etapa anterior: '||elapsed_text||'.' END;
 ELSE
  duration_text:='Tempo na etapa anterior indisponível: não há registro de entrada.';
 END IF;
 previous_label:=coalesce(nullif(OLD.status_lancamento_nome,''),OLD.status_lancamento_id::text,'Não informado');
 current_label:=coalesce(nullif(NEW.status_lancamento_nome,''),NEW.status_lancamento_id::text,'Não informado');
 INSERT INTO web_task_notes(task_id,title,description,automatic,created_by,created_name)
 VALUES(task_id,'Situação do processo alterada',
  'Status Fluxo: '||previous_label||' → '||current_label||'. '||duration_text,
  true,'Sistema','Sistema');
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION sync_order_process_parent() FROM PUBLIC,anon,authenticated;

-- The most recent transition of OS 15651 preceded this logging rule.
INSERT INTO web_task_notes(task_id,title,description,automatic,created_by,created_name)
SELECT t.id,'Situação do processo alterada',
 'Status Fluxo: 7 → '||coalesce(nullif(o.status_lancamento_nome,''),o.status_lancamento_id::text,'Não informado')||
 '. Tempo acompanhado na etapa anterior: '||
 format('%s dia(s) %s:%s:%s',
  greatest(0,floor(extract(epoch FROM(p.exited_at-p.entered_at)))::bigint)/86400,
  lpad(((greatest(0,floor(extract(epoch FROM(p.exited_at-p.entered_at)))::bigint)%86400)/3600)::text,2,'0'),
  lpad(((greatest(0,floor(extract(epoch FROM(p.exited_at-p.entered_at)))::bigint)%3600)/60)::text,2,'0'),
  lpad((greatest(0,floor(extract(epoch FROM(p.exited_at-p.entered_at)))::bigint)%60)::text,2,'0'))||
 '. Início histórico desconhecido.',true,'Sistema','Sistema'
FROM m8_ordens_servico o
JOIN web_order_process_tasks x ON x.company_id=o.company_id AND x.order_id=o.id_m8
JOIN web_tasks t ON t.id=x.task_id AND t.source_key LIKE 'manual:order-process:%'
JOIN web_service_flow_periods p ON p.company_id=o.company_id AND p.order_id=o.id_m8
 AND p.flow_status_id=7 AND p.exited_at IS NOT NULL AND p.historical_start_unknown
WHERE o.company_id=1 AND o.id_m8=15651 AND o.status_lancamento_id=18
 AND NOT EXISTS(SELECT 1 FROM web_task_notes n WHERE n.task_id=t.id AND n.title='Situação do processo alterada');
COMMIT;
