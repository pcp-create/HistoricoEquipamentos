-- Keep the persisted opportunity phase aligned with its most advanced live proposal.
CREATE OR REPLACE FUNCTION crm_proposal_opportunity_stage(target uuid) RETURNS text LANGUAGE sql STABLE AS $$
 SELECT CASE max(CASE WHEN p.status='won' THEN 4 WHEN p.status='converting' OR (w.state='sent' AND w.customer_state='accepted') THEN 3 WHEN w.state='sent' AND w.customer_state='negotiation' THEN 2 ELSE 1 END)
 WHEN 4 THEN 'closed' WHEN 3 THEN 'financial' WHEN 2 THEN 'negotiation' WHEN 1 THEN 'proposal' END
 FROM crm_proposals p LEFT JOIN crm_proposal_workflows w ON w.proposal_id=p.id
 WHERE p.opportunity_id=target AND p.status NOT IN ('lost','cancelled')
$$;
CREATE OR REPLACE FUNCTION crm_align_opportunity_stage() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE phase text;
BEGIN
 IF NEW.status<>'open' THEN phase:='closed'; ELSE phase:=crm_proposal_opportunity_stage(NEW.id); END IF;
 IF phase IS NOT NULL THEN NEW.commercial:=jsonb_set(COALESCE(NEW.commercial,'{}'),'{stage}',to_jsonb(phase),true); END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER crm_align_opportunity_stage BEFORE INSERT OR UPDATE ON crm_opportunities FOR EACH ROW EXECUTE FUNCTION crm_align_opportunity_stage();
CREATE OR REPLACE FUNCTION crm_refresh_proposal_opportunity_stage() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE target uuid; phase text;
BEGIN
 IF TG_TABLE_NAME='crm_proposals' THEN target:=NEW.opportunity_id;
 ELSE SELECT opportunity_id INTO target FROM crm_proposals WHERE id=NEW.proposal_id; END IF;
 phase:=crm_proposal_opportunity_stage(target);
 IF phase IS NOT NULL THEN
 UPDATE crm_opportunities SET commercial=jsonb_set(COALESCE(commercial,'{}'),'{stage}',to_jsonb(phase),true),version=version+1,updated_at=now()
 WHERE id=target AND status='open' AND commercial->>'stage' IS DISTINCT FROM phase;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER crm_proposal_stage_changed AFTER INSERT OR UPDATE OF status ON crm_proposals FOR EACH ROW EXECUTE FUNCTION crm_refresh_proposal_opportunity_stage();
CREATE TRIGGER crm_workflow_stage_changed AFTER INSERT OR UPDATE OF state,customer_state ON crm_proposal_workflows FOR EACH ROW EXECUTE FUNCTION crm_refresh_proposal_opportunity_stage();
UPDATE crm_opportunities o SET commercial=jsonb_set(COALESCE(commercial,'{}'),'{stage}',to_jsonb(crm_proposal_opportunity_stage(o.id)),true),version=version+1,updated_at=now()
WHERE status='open' AND crm_proposal_opportunity_stage(o.id) IS NOT NULL AND commercial->>'stage' IS DISTINCT FROM crm_proposal_opportunity_stage(o.id);
