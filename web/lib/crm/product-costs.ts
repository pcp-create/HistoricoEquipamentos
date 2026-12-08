import "server-only";
import { database } from "../db";
import { productAverageCostSql } from "../product-average-cost";
import { CrmError } from "./model";
import { applyAverageCosts, costMaterials, type AverageCost } from "./product-cost-model";
import type { OrderDraft } from "../service-orders/model";
export async function productAverageCosts(
  company: string,
  codes: string[],
  db: { query: Function } = database(),
): Promise<AverageCost[]> {
  if (
    !["1", "2", "27404", "29164", "29165"].includes(company) ||
    !Array.isArray(codes) ||
    codes.length > 200 ||
    codes.some((code) => !/^\d{1,10}$/.test(code))
  )
    throw new CrmError(
      "Empresa ou produtos inválidos para consulta de custo médio.",
    );
  if (!codes.length) return [];
  const result = await db.query(
    `SELECT p.product_id::text code,p.unit,p.payload->>'referenciaFabricante' manufacturer_reference,s.average_cost,s.cost_at,v.available,v.available_at,p.payload->>'custoFornecedor' supplier_cost,p.payload->>'dataCustoFornecedor' supplier_cost_at,purchase.last_purchase_cost,purchase.last_purchase_at
 FROM m8_product_catalog p LEFT JOIN m8_product_current v ON v.product_id=p.product_id AND v.company_id=CASE WHEN p.company_id=2 THEN 1 ELSE p.company_id END LEFT JOIN LATERAL (
 SELECT payload->>'valorCustoUltimaCompra' last_purchase_cost,payload->>'ultimaCompra' last_purchase_at
 FROM m8_product_stock WHERE company_id=p.company_id AND product_id=p.product_id
 AND NULLIF(payload->>'ultimaCompra','') IS NOT NULL
 ORDER BY payload->>'ultimaCompra' DESC,establishment_id LIMIT 1
 ) purchase ON true LEFT JOIN (
 SELECT product_id,${productAverageCostSql} average_cost,min(collected_at) cost_at
 FROM m8_product_stock WHERE company_id=$1 AND product_id=ANY($2::bigint[]) GROUP BY product_id
 ) s ON s.product_id=p.product_id WHERE p.company_id=$1 AND p.product_id=ANY($2::bigint[])`,
    [company, [...new Set(codes)]],
  );
  return result.rows.map((row: any) => {
    const cost = row.average_cost == null ? NaN : Number(row.average_cost);
    return {
      code: row.code,
      manufacturerReference: row.manufacturer_reference?.trim() || "",
      lastPurchaseCost: row.last_purchase_cost != null && row.last_purchase_cost !== '' && Number.isFinite(Number(row.last_purchase_cost)) && Number(row.last_purchase_cost) >= 0 ? String(Number(row.last_purchase_cost)) : '',
      lastPurchaseAt: row.last_purchase_at || undefined,
      supplierCost: row.supplier_cost != null && row.supplier_cost !== '' && Number.isFinite(Number(row.supplier_cost)) && Number(row.supplier_cost) >= 0 && Number(row.supplier_cost) < 100000000 ? String(Number(row.supplier_cost)) : '',
      supplierCostAt: row.supplier_cost_at || undefined,
      availableStock: row.available == null || !Number.isFinite(Number(row.available)) ? null : Number(row.available),
      stockAt: row.available_at ? new Date(row.available_at).toISOString() : undefined,
      unit: row.unit,
      unitCost:
        Number.isFinite(cost) && cost >= 0 && cost < 100000000
          ? cost.toFixed(6).replace(/\.?0+$/, "") || "0"
          : "",
      costAt: row.cost_at ? new Date(row.cost_at).toISOString() : null,
    };
  });
}
export async function hydrateProductCosts(
  draft: OrderDraft,
  db: { query: Function } = database(),
): Promise<OrderDraft> {
  const codes = [...new Set(costMaterials(draft.items).map(i=>i.code))];
  if (!codes.length) return draft;
  const costs:AverageCost[]=[];
  for(let offset=0;offset<codes.length;offset+=200)costs.push(...await productAverageCosts(draft.company,codes.slice(offset,offset+200),db));
  return {...draft,items:applyAverageCosts(draft.items,costs)};
}

/** Repair only missing material costs; preserve services and costs already recorded. */
export async function hydrateMissingProductCosts(draft: OrderDraft, db: { query: Function } = database()): Promise<OrderDraft> {
  const missing = draft.items.filter(item => item.kind === "material" && !(Number(item.unitCost) > 0));
  if (!missing.length) return draft;
  const hydrated=await hydrateProductCosts({...draft,items:missing},db);
  return { ...draft, items: draft.items.map(item => {
    if (!missing.includes(item)) return item;
    const updated = hydrated.items[missing.indexOf(item)];
    return Number(updated.unitCost) > 0 ? updated : item;
  }) };
}
