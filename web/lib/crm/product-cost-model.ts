import type { OrderItem } from "../service-orders/model";
import { sameUnit } from "../product-values";
export type AverageCost = {
  availableStock?: number | null;
  stockAt?: string;
  lastPurchaseCost?: string;
  lastPurchaseAt?: string;
  supplierCost?: string;
  supplierCostAt?: string;
  code: string;
  unit: string | null;
  unitCost: string;
  costAt: string | null;
};
function positiveCost(value?: string) {
  const number = Number(value);
  return value && Number.isFinite(number) && number > 0 && number < 100000000
    ? number.toFixed(6).replace(/\.?0+$/, "") : "";
}
export function effectiveProductCost(row?: AverageCost) {
  const average = positiveCost(row?.unitCost);
  if (average) return { unitCost: average, unitCostSource: "average" as const, unitCostAt: row?.costAt || undefined };
  const candidates = [
    { unitCost: positiveCost(row?.lastPurchaseCost), unitCostSource: "last_purchase" as const, unitCostAt: row?.lastPurchaseAt },
    { unitCost: positiveCost(row?.supplierCost), unitCostSource: "supplier" as const, unitCostAt: row?.supplierCostAt },
  ].filter(candidate => candidate.unitCost);
  const timestamp = (value?: string) => { const time = Date.parse(value || ""); return Number.isFinite(time) ? time : -Infinity; };
  candidates.sort((a, b) => timestamp(b.unitCostAt) - timestamp(a.unitCostAt));
  return candidates[0] || { unitCost: "", unitCostSource: "average" as const, unitCostAt: undefined };
}
export function productCostLabel(source?: OrderItem["unitCostSource"]) {
  return source === "last_purchase" ? "Custo unitário · última compra" : source === "supplier" ? "Custo unitário · fornecedor" : "Custo médio unitário";
}
export function applyAverageCosts(
  items: OrderItem[],
  costs: AverageCost[],
): OrderItem[] {
  const byCode = new Map(costs.map((row) => [row.code, row]));
  return items.map((item) => {
    if (item.kind !== "material") return item;
    const row = byCode.get(item.code),
      mismatch =
        !!row &&
        !!item.quote?.unit?.trim() &&
        !sameUnit(item.quote.unit, row.unit);
    const selected = effectiveProductCost(row);
    return {
      ...item,
      availableStock: mismatch ? null : row?.availableStock ?? null,
      stockAt: row?.stockAt,
      lastPurchaseCost: !mismatch ? row?.lastPurchaseCost : undefined,
      lastPurchaseAt: row?.lastPurchaseAt,
      supplierCost: !mismatch ? row?.supplierCost : undefined,
      supplierCostAt: row?.supplierCostAt,
      unitCost: !mismatch ? selected.unitCost : "",
      unitCostSource: selected.unitCostSource,
      unitCostAt: !mismatch ? selected.unitCostAt : undefined,
      unitCostReason: mismatch
        ? "unit_mismatch"
        : selected.unitCost
          ? ""
          : "missing",
    };
  });
}
