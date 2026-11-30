BEGIN;
LOCK TABLE crm_proposals IN ACCESS EXCLUSIVE MODE;
ALTER TABLE crm_proposals ADD COLUMN IF NOT EXISTS proposal_code text;
CREATE TABLE IF NOT EXISTS crm_proposal_counters (
 opportunity_type_id bigint PRIMARY KEY REFERENCES crm_opportunity_types(id),
 last_number bigint NOT NULL CHECK(last_number>0)
);
WITH numbered AS (
 SELECT p.id,t.code,t.id type_id,row_number() OVER(PARTITION BY t.id ORDER BY p.number) sequence
 FROM crm_proposals p JOIN crm_opportunities o ON o.id=p.opportunity_id JOIN crm_opportunity_types t ON t.id=o.type_id
)
UPDATE crm_proposals p SET proposal_code=n.code||lpad(n.sequence::text,GREATEST(4,length(n.sequence::text)), '0') FROM numbered n WHERE p.id=n.id AND p.proposal_code IS NULL;
INSERT INTO crm_proposal_counters(opportunity_type_id,last_number)
 SELECT o.type_id,count(*) FROM crm_proposals p JOIN crm_opportunities o ON o.id=p.opportunity_id GROUP BY o.type_id
 ON CONFLICT(opportunity_type_id) DO UPDATE SET last_number=GREATEST(crm_proposal_counters.last_number,EXCLUDED.last_number);
ALTER TABLE crm_proposals ALTER COLUMN proposal_code SET NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS crm_proposal_code_unique ON crm_proposals(proposal_code);
CREATE OR REPLACE FUNCTION crm_assign_proposal_code() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE type_key bigint; prefix text; next_number bigint;
BEGIN
 SELECT t.id,t.code INTO STRICT type_key,prefix FROM crm_opportunities o JOIN crm_opportunity_types t ON t.id=o.type_id WHERE o.id=NEW.opportunity_id;
 INSERT INTO crm_proposal_counters(opportunity_type_id,last_number) VALUES(type_key,1)
 ON CONFLICT(opportunity_type_id) DO UPDATE SET last_number=crm_proposal_counters.last_number+1 RETURNING last_number INTO next_number;
 NEW.proposal_code:=prefix||lpad(next_number::text,GREATEST(4,length(next_number::text)),'0');
 RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS crm_assign_proposal_code ON crm_proposals;
CREATE TRIGGER crm_assign_proposal_code BEFORE INSERT ON crm_proposals FOR EACH ROW EXECUTE FUNCTION crm_assign_proposal_code();
COMMIT;
