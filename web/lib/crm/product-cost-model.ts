import type { OrderItem } from "../service-orders/model";
import { sameUnit } from "../product-values";
export type AverageCost = {
  availableStock?: number | null;
  stockAt?: string;
  manufacturerReference?: string;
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
  return source === "composition" ? "Custo unitário · subprodutos" : source === "last_purchase" ? "Custo unitário · última compra" : source === "supplier" ? "Custo unitário · fornecedor" : "Custo médio unitário";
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
    if (item.subproducts?.length) {
      const subproducts = applyAverageCosts(item.subproducts, costs);
      return withCompositionCost({ ...item, subproducts });
    }
    const selected = effectiveProductCost(row);
    return {
      ...item,
      manufacturerReference: row?.manufacturerReference,
      availableStock: mismatch ? null : row?.availableStock ?? null,
      stockAt: row?.stockAt,
      averageUnitCost: !mismatch ? row?.unitCost : undefined,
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

export function compositionUnitCost(item: OrderItem): string {
  const children=item.kind==='service'?item.subservices:item.subproducts;
  if (!children?.length) return item.unitCost || "";
  let total = 0;
  for (const sub of children) {
    const cost=Number(sub.unitCost), quantity=Number(sub.quantity);
    if (!(cost > 0) || !Number.isFinite(cost) || !(quantity > 0) || !Number.isFinite(quantity)) return "";
    total += cost * quantity;
  }
  return Number.isFinite(total) && total < 100000000 ? total.toFixed(6).replace(/\.?0+$/, "") : "";
}
export function withCompositionCost(item: OrderItem): OrderItem {
  if (!(item.kind==='service'?item.subservices:item.subproducts)?.length) return item;
  const unitCost=compositionUnitCost(item);
  return {...item,unitCost,unitCostSource:'composition',unitCostAt:undefined,unitCostReason:unitCost?'':'missing'};
}
export function costMaterials(items: OrderItem[]): OrderItem[] {
  return items.flatMap(item=>item.kind==='material'?[item,...(item.subproducts||[])]:[]);
}

/** Internal sales reference for one kit; never changes its commercial price. */
export function compositionSale(item: OrderItem) {
  const children = item.subproducts || [];
  const priced = children.filter(s=>s.kitSalePrice?.trim());
  if (!priced.length) return null;
  if (priced.some(s=>!Number.isFinite(Number(s.kitSalePrice)) || Number(s.kitSalePrice)<0 || !(Number(s.quantity)>0))) return null;
  return {value:priced.reduce((sum,s)=>sum+Math.round(Number(s.kitSalePrice)*Number(s.quantity)*100),0)/100,complete:priced.length===children.length};
}
