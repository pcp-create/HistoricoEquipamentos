"use client";
import type { OrderDraft, OrderItem } from "@/lib/service-orders/model";
import { currentTaxes, deliveryTerm } from "@/lib/crm/product-terms";
import { crmMoney } from "./crm-api";
export default function CrmProductTerms({
  draft,
  item,
  disabled,
  onChange,
  showDelivery = true,
  showTaxes = true,
}: {
  showDelivery?: boolean;
  showTaxes?: boolean;
  draft: OrderDraft;
  item: OrderItem;
  disabled: boolean;
  onChange: (item: OrderItem) => void;
}) {
  const taxes = currentTaxes(draft, item);
  return (
    <div className="crm-product-terms">
      <small>
        Estoque disponível{draft.company === "2" ? " · RJ Industria · Est. 1" : ""}:{" "}
        <span
          title={
            item.stockAt
              ? `Estoque consultado em ${new Date(item.stockAt).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })}`
              : undefined
          }
        >
          {item.availableStock == null
            ? "Não informado"
            : item.availableStock.toLocaleString("pt-BR")}{" "}
          {item.quote?.unit || ""}
        </span>
      </small>
      {showDelivery && (
        <CrmDeliveryTerm
          draft={draft}
          item={item}
          disabled={disabled}
          onChange={onChange}
        />
      )}
      {showTaxes && (taxes && item.kind === "service" ? (
        <small>Impostos estimados: PIS {crmMoney(taxes.pis)} · COFINS {crmMoney(taxes.cofins)}</small>
      ) : taxes ? (
        <small>
          Impostos simulados: ICMS {taxes.icms===null?'—':crmMoney(taxes.icms)} · ICMS ST{" "}
          {taxes.icmsSt===null?'—':crmMoney(taxes.icmsSt)} · IPI {taxes.ipi===null?'—':crmMoney(taxes.ipi)} · PIS{" "}
          {crmMoney(taxes.pis)} · COFINS {crmMoney(taxes.cofins)}
        </small>
      ) : (
        <small>Impostos não calculados para estes dados.</small>
      ))}
    </div>
  );
}

export function CrmDeliveryTerm({
  draft,
  item,
  disabled,
  onChange,
  compact = false,
}: {
  compact?: boolean;
  draft: OrderDraft;
  item: OrderItem;
  disabled: boolean;
  onChange: (item: OrderItem) => void;
}) {
  return (
    <div className="crm-product-terms crm-delivery-term">
      <label>
        {!compact && "Disponibilidade"}
        <input
          aria-label={`Disponibilidade: ${item.name}`}
          maxLength={100}
          disabled={disabled}
          placeholder={deliveryTerm(draft, { ...item, deliveryLeadTime: "" })}
          value={item.deliveryLeadTime || ""}
          onChange={(e) =>
            onChange({ ...item, deliveryLeadTime: e.target.value })
          }
        />
      </label>
      {!compact && <small>
        {item.deliveryLeadTime
          ? "Disponibilidade definida pelo vendedor"
          : `Automático: ${deliveryTerm(draft, item)}`}
        . Deixe vazio para usar o automático.
      </small>}
    </div>
  );
}
