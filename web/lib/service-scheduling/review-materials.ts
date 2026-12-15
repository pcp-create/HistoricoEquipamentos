import 'server-only';
import type {PoolClient} from 'pg';
import {materialBalance} from './material-balance';

/** Historical withdrawals remain actionable even when ERP approval or item visibility changes. */
export async function reviewMaterials(db:Pick<PoolClient,'query'>,scheduleId:string,visible:any[]) {
  const historical=(await db.query(`SELECT p.*,u.item_id::text AS id_m8,u.item_company,u.item_order::text,
    COALESCE(p.produto_nome,'Item removido da OS · '||u.item_id::text) AS produto_nome,
    CASE WHEN p.id_m8 IS NULL THEN 'Item removido da OS' WHEN p.esta_excluido IS TRUE THEN 'Item excluído da OS' WHEN lower(trim(COALESCE(p.aprovado::text,''))) IN ('false','nao','não') THEN 'Item não aprovado na OS' ELSE 'Item fora da lista atual de peças' END AS review_note
    FROM web_service_item_usage u LEFT JOIN m8_os_produtos p ON p.company_id=u.item_company AND p.ordem_servico_id=u.item_order AND p.id_m8=u.item_id
    WHERE u.schedule_id=$1 ORDER BY u.item_company,u.item_order,u.item_id`,[scheduleId])).rows;
  const key=(item:any)=>`${item.item_company}:${item.item_order}:${item.id_m8}`;
  const keys=new Set(visible.map(key));
  return [...visible,...historical.filter(item=>!keys.has(key(item)))];
}

export function outstandingOperationMaterials(usage:any[],operationId:string) {
  return usage.filter(row=>materialBalance({usage:row},operationId).own>0);
}
