"use client";
import ActionNotice from "./action-notice";
import { useEffect, useRef, useState } from "react";
import type { OrderItem } from "@/lib/service-orders/model";
import { costMaterials, type AverageCost } from "@/lib/crm/product-cost-model";
export default function CrmProductCosts({
  company,
  items,
  onCosts,
}: {
  company: string;
  items: OrderItem[];
  onCosts: (company: string, costs: AverageCost[]) => void;
}) {
  const callback = useRef(onCosts);
  callback.current = onCosts;
  const [error, setError] = useState("");
  const codes = [
      ...new Set(costMaterials(items).map((i) => i.code)),
    ]
      .sort()
      .join(","),
    units = costMaterials(items)
      .map((i) => i.quote?.unit || "")
      .join("|");
  useEffect(() => {
    if (!company || !codes) return;
    const controller = new AbortController();
    setError("");
    (async()=>{
      const all:AverageCost[]=[];
      const list=codes.split(',');
      for(let offset=0;offset<list.length;offset+=200){
        const response=await fetch('/api/crm?'+new URLSearchParams({productCosts:'1',company,codes:list.slice(offset,offset+200).join(',')}),{signal:controller.signal,cache:'no-store'});
        const body=await response.json();
        if(!response.ok||!Array.isArray(body.rows))throw Error(body.error||'Não foi possível consultar os custos dos produtos.');
        all.push(...body.rows);
      }
      if(!controller.signal.aborted)callback.current(company,all);
    })()
      .catch((e) => {
        if (!controller.signal.aborted) setError(e.message);
      });
    return () => controller.abort();
  }, [company, codes, units]);
  if (!codes || !error) return null;
  return (
    <div className="crm-cost-refresh">
      {error && (
        <ActionNotice type="error" onClose={()=>setError('')}>{error+' Os valores exibidos podem estar desatualizados.'}</ActionNotice>
      )}
    </div>
  );
}
