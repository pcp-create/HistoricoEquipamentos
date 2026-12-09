BEGIN;
CREATE TABLE web_service_flow_deadlines (
 flow_status_id bigint PRIMARY KEY,
 limit_minutes integer CHECK(limit_minutes BETWEEN 1 AND 5256000),
 clock text NOT NULL DEFAULT 'business' CHECK(clock IN('business','elapsed')),
 version integer NOT NULL DEFAULT 1,updated_at timestamptz NOT NULL DEFAULT now(),updated_by text NOT NULL
);
CREATE TABLE web_service_flow_periods (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,company_id integer NOT NULL,order_id bigint NOT NULL,
 flow_status_id bigint,entered_at timestamptz NOT NULL DEFAULT now(),exited_at timestamptz,
 historical_start_unknown boolean NOT NULL DEFAULT false
);
CREATE UNIQUE INDEX service_flow_period_current ON web_service_flow_periods(company_id,order_id) WHERE exited_at IS NULL;
INSERT INTO web_service_flow_periods(company_id,order_id,flow_status_id,historical_start_unknown)
SELECT company_id,id_m8,status_lancamento_id,true FROM m8_ordens_servico;
CREATE FUNCTION track_service_flow_period() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='UPDATE' AND NEW.status_lancamento_id IS NOT DISTINCT FROM OLD.status_lancamento_id THEN RETURN NEW;END IF;
 UPDATE web_service_flow_periods SET exited_at=now() WHERE company_id=NEW.company_id AND order_id=NEW.id_m8 AND exited_at IS NULL;
 INSERT INTO web_service_flow_periods(company_id,order_id,flow_status_id) VALUES(NEW.company_id,NEW.id_m8,NEW.status_lancamento_id);
 RETURN NEW;
END $$;
CREATE TRIGGER service_flow_period AFTER INSERT OR UPDATE OF status_lancamento_id ON m8_ordens_servico FOR EACH ROW EXECUTE FUNCTION track_service_flow_period();
ALTER TABLE web_service_flow_deadlines ENABLE ROW LEVEL SECURITY;
ALTER TABLE web_service_flow_periods ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON web_service_flow_deadlines,web_service_flow_periods FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION track_service_flow_period() FROM PUBLIC,anon,authenticated;
COMMIT;
