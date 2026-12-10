import {scopedCrmDatabase} from './visibility';
import {personName} from '../person-name';
import "server-only";
import { database } from "../db";
import { CrmError } from "./model";
import { stageLimitSettings } from "./stage-limit-store";
import { proposalDisplayStatusSql, proposalStageSinceSql } from "./stage-sql";
import {
  aggregateCrmAnalytics,
  analyticsRange,
  type AnalyticsOpportunity,
  type AnalyticsProposal,
} from "./analytics-model";
import {proposalCreatorNameSql,opportunitySellerIdSql, opportunitySellerNameSql, proposalSellerIdSql, proposalSellerNameSql, proposalEstimatorIdSql, proposalEstimatorNameSql} from './seller-sql';
export async function crmAnalytics(
  days = 30,
  seller = "",
  type = "",
  status = "",
  estimator = "",
  sellerScope = "",
  day = "",
  creator = "",
  opportunityCreator = "",
) {
  if (
    ![30, 90, 365].includes(days) ||
    seller.length > 200 || creator.length > 200 || opportunityCreator.length > 200 ||
    estimator.length > 200 ||
    type.length > 30 ||
    status.length > 40
  )
    throw new CrmError("Filtro de indicadores inválido.");
  const now = new Date(),
    range = analyticsRange(days, now),
    db = scopedCrmDatabase(sellerScope,'both',true);
  if(day && (!/^\d{4}-\d{2}-\d{2}$/.test(day) || day < range.start || day > range.end || Number.isNaN(Date.parse(day)) || new Date(day).toISOString().slice(0,10)!==day))throw new CrmError("Data dos indicadores inválida.");
  const [opportunities, proposals, settings] = await Promise.all([
    db.query<AnalyticsOpportunity>(
      `SELECT lower(o.created_by) creator,COALESCE((SELECT NULLIF(btrim(u.display_name),'') FROM web_user_access u WHERE lower(u.email)=lower(o.created_by) ORDER BY u.email LIMIT 1),o.created_by) creator_name,o.id,(o.created_at AT TIME ZONE 'America/Sao_Paulo')::date::text AS day,o.type_id::text,t.name type_name,${opportunitySellerIdSql} seller,${opportunitySellerNameSql} seller_name,
 EXISTS(SELECT 1 FROM crm_proposals p JOIN crm_order_links l ON l.proposal_id=p.id WHERE p.opportunity_id=o.id AND l.order_id IS NOT NULL) converted
 FROM crm_opportunities o JOIN crm_opportunity_types t ON t.id=o.type_id
 WHERE o.created_at >= ($1::date::timestamp AT TIME ZONE 'America/Sao_Paulo') AND o.created_at < (($2::date+1)::timestamp AT TIME ZONE 'America/Sao_Paulo')`,
      [range.start, range.end],
    ),
    scopedCrmDatabase(sellerScope,'proposals',true).query<AnalyticsProposal>(
      `SELECT lower(o.created_by) opportunity_creator,lower(p.created_by) creator,${proposalCreatorNameSql} creator_name,p.id,p.opportunity_id,p.number::text,p.title,(p.created_at AT TIME ZONE 'America/Sao_Paulo')::date::text AS day,o.type_id::text,t.name type_name,${proposalSellerIdSql} seller,${proposalSellerNameSql} seller_name,${proposalEstimatorIdSql} estimator,${proposalEstimatorNameSql} estimator_name,${proposalDisplayStatusSql} status,p.total_cents,${proposalStageSinceSql} stage_since,pt.creation_limit_minutes,o.status opportunity_status
 FROM crm_proposals p JOIN crm_opportunities o ON o.id=p.opportunity_id JOIN crm_opportunity_types t ON t.id=o.type_id JOIN crm_proposal_types pt ON pt.id=p.type_id LEFT JOIN crm_proposal_workflows w ON w.proposal_id=p.id
 WHERE p.created_at >= ($1::date::timestamp AT TIME ZONE 'America/Sao_Paulo') OR o.created_at >= ($1::date::timestamp AT TIME ZONE 'America/Sao_Paulo') OR (o.status='open' AND p.status IN ('pending','converting'))`,
      [range.start],
    ),
    stageLimitSettings(),
  ]);
  return aggregateCrmAnalytics(
    opportunities.rows.map(o=>({...o,creator_name:personName(o.creator_name),seller_name:personName(o.seller_name)})),
    proposals.rows.map((p) => ({
      ...p,
      seller_name: personName(p.seller_name),
      creator_name: personName(p.creator_name),
      stage_since: new Date(p.stage_since).toISOString(),
    })),
    settings.limits,
    range,
    seller.toLowerCase(),
    now.getTime(),
    { type, status, day, opportunityCreator:opportunityCreator.toLowerCase(), creator:creator.toLowerCase(), estimator: estimator.toLowerCase() },
  );
}
