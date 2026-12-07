-- Reviewed means "Aguardando envio ao cliente". Sending must not regress the opportunity.
CREATE OR REPLACE FUNCTION crm_proposal_opportunity_stage(target uuid) RETURNS text LANGUAGE sql STABLE AS $$
 SELECT CASE max(CASE
 WHEN p.status='won' THEN 4
 WHEN p.status='converting' OR (w.state='sent' AND w.customer_state='accepted') THEN 3
 WHEN w.state IN ('reviewed','sent') THEN 2
 ELSE 1 END)
 WHEN 4 THEN 'closed' WHEN 3 THEN 'financial' WHEN 2 THEN 'negotiation' WHEN 1 THEN 'proposal' END
 FROM crm_proposals p LEFT JOIN crm_proposal_workflows w ON w.proposal_id=p.id
 WHERE p.opportunity_id=target AND p.status NOT IN ('lost','cancelled')
$$;

-- Repair only divergent open opportunities, preserving an auditable before/after.
WITH before_rows AS MATERIALIZED (
 SELECT o.*,crm_proposal_opportunity_stage(o.id) expected_stage
 FROM crm_opportunities o
 WHERE o.status='open' AND crm_proposal_opportunity_stage(o.id) IS NOT NULL
 AND o.commercial->>'stage' IS DISTINCT FROM crm_proposal_opportunity_stage(o.id)
 FOR UPDATE OF o
), corrected AS (
 UPDATE crm_opportunities o
 SET commercial=jsonb_set(coalesce(o.commercial,'{}'),'{stage}',to_jsonb(b.expected_stage),true),
 version=o.version+1,updated_at=now(),updated_by='Sistema CRM'
 FROM before_rows b WHERE o.id=b.id
 RETURNING o.*
)
INSERT INTO crm_events(actor,action,opportunity_id,details)
SELECT 'Sistema CRM','opportunity_updated',c.id,
 jsonb_build_object('source','146_crm_negotiation_stage','before',to_jsonb(b)-'expected_stage','after',to_jsonb(c))
FROM corrected c JOIN before_rows b ON b.id=c.id;
