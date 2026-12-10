BEGIN;
LOCK TABLE crm_proposals IN ACCESS EXCLUSIVE MODE;
CREATE TABLE IF NOT EXISTS crm_closing_counter (
 id integer PRIMARY KEY CHECK(id=1),last_number bigint NOT NULL CHECK(last_number>=0)
);
INSERT INTO crm_closing_counter VALUES(1,0) ON CONFLICT DO NOTHING;
ALTER TABLE crm_closing_counter ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON crm_closing_counter FROM PUBLIC,anon,authenticated;
CREATE OR REPLACE FUNCTION crm_assign_proposal_code() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE type_key bigint; prefix text; next_number bigint;
BEGIN
 IF EXISTS(SELECT 1 FROM crm_opportunities WHERE id=NEW.opportunity_id AND commercial->>'documentKind'='closing') THEN
  prefix:='FEC';
  UPDATE crm_closing_counter SET last_number=last_number+1 WHERE id=1 RETURNING last_number INTO next_number;
 ELSE
  SELECT t.id,t.code INTO STRICT type_key,prefix FROM crm_opportunities o JOIN crm_opportunity_types t ON t.id=o.type_id WHERE o.id=NEW.opportunity_id;
  INSERT INTO crm_proposal_counters(opportunity_type_id,last_number) VALUES(type_key,1)
  ON CONFLICT(opportunity_type_id) DO UPDATE SET last_number=crm_proposal_counters.last_number+1 RETURNING last_number INTO next_number;
 END IF;
 NEW.proposal_code:=prefix||lpad(next_number::text,GREATEST(4,length(next_number::text)),'0');
 RETURN NEW;
END $$;
DO $$
DECLARE item record;n bigint;code text;
BEGIN
 FOR item IN SELECT p.id,p.opportunity_id,p.proposal_code,cl.task_id FROM crm_proposals p JOIN crm_closings cl ON cl.proposal_id=p.id WHERE p.proposal_code NOT LIKE 'FEC%' ORDER BY p.number,p.id LOOP
  UPDATE crm_closing_counter SET last_number=last_number+1 WHERE id=1 RETURNING last_number INTO n;
  code:='FEC'||lpad(n::text,GREATEST(4,length(n::text)),'0');
  UPDATE crm_proposals SET proposal_code=code,version=version+1,updated_by='Sistema',updated_at=now() WHERE id=item.id;
  INSERT INTO crm_events(opportunity_id,proposal_id,actor,action,details) VALUES(item.opportunity_id,item.id,'Sistema','closing_code_changed',jsonb_build_object('previousCode',item.proposal_code,'code',code));
  IF item.task_id IS NOT NULL THEN
   INSERT INTO web_task_notes(task_id,title,description,automatic,created_by,created_name) VALUES(item.task_id,'Identificação do fechamento atualizada',item.proposal_code||' passou a ser '||code||'. Vínculos com a OS e a tarefa preservados.',true,'Sistema','Sistema');
  END IF;
 END LOOP;
END $$;
COMMIT;
