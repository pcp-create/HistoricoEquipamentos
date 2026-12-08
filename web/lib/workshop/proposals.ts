import { proposalDisplayStatusSql } from "../crm/stage-sql";
import type { WorkshopFinancialQuote } from "./financial";

/** Live equipment relationship: no copied links to become stale after CRM edits. */
export async function workshopProposals(db: any, equipmentIds: string[]) {
  const grouped = new Map<string, WorkshopFinancialQuote[]>();
  if (!equipmentIds.length) return grouped;
  const { rows } = await db.query(
    `SELECT p.document->>'equipment' equipment_id,p.id::text,
      o.company_id company,COALESCE(NULLIF(p.proposal_code,''),p.number::text) number,
      p.title,(${proposalDisplayStatusSql}) status,p.total_cents::numeric/100 amount,
      'crm' source
    FROM crm_proposals p
    JOIN crm_opportunities o ON o.id=p.opportunity_id
    LEFT JOIN crm_proposal_workflows w ON w.proposal_id=p.id
    WHERE p.document->>'equipment'=ANY($1::text[])
      AND o.status='open' AND p.status IN ('pending','converting')
      AND (${proposalDisplayStatusSql}) NOT IN ('order','lost','not_selected','cancelled')
    ORDER BY p.created_at DESC,p.id`,
    [equipmentIds],
  );
  for (const row of rows) {
    const key = String(row.equipment_id);
    if (!grouped.has(key)) grouped.set(key, []);
    grouped.get(key)!.push(row);
  }
  return grouped;
}
