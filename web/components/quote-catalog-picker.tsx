"use client";
import {Layers, Settings2, Building2, PackageSearch} from "lucide-react";
import ActionNotice from "./action-notice";
import { apiFetch } from "@/lib/client-api-cache";
import { companyName } from "@/lib/company-names";
import { useEffect, useRef, useState } from "react";
import QuoteOrderLink from "./quote-order-link";
import { quoteItemIdentity, type QuoteItem } from "@/lib/quotes/types";
const money = (v: string) =>
  v === ""
    ? "—"
    : Number(v).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
export default function QuoteCatalogPicker({
  kind,
  historyContext,
  existing,
  onAdd,
  onClose,
}: {
  kind: QuoteItem["kind"];
  historyContext?: {customer:string;equipment:string};
  existing: Set<string>;
  onAdd: (item: QuoteItem) => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [scope,setScope]=useState("all");
  const [query, setQuery] = useState(""),
    [page, setPage] = useState(1);
  const [items, setItems] = useState<QuoteItem[]>([]),
    [more, setMore] = useState(false),
    [loading, setLoading] = useState(true),
    [error, setError] = useState("");
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setItems([]);
    setMore(false);
    setError("");
    const timer = setTimeout(async () => {
      try {
        const response = await apiFetch(
          "/api/quotes?" +
            new URLSearchParams({
              lookup: kind === "material" ? "materials" : "services",
              q: query,
              page: String(page),
              ...(historyContext ? {historyFirst:"1",catalogScope:scope,customer:historyContext.customer,equipment:historyContext.equipment} : {}),
            }),
          { signal: controller.signal },
        );
        if (response.status === 401) {
          window.location.assign("/login");
          return;
        }
        const result = await response.json();
        if (!response.ok)
          throw new Error(
            result.error || "Não foi possível consultar o cadastro.",
          );
        if (!controller.signal.aborted) {
          setItems(result.items);
          setMore(result.truncated);
        }
      } catch (e) {
        if (!controller.signal.aborted) setError((e as Error).message);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }, 250);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [kind, query, page, scope, historyContext?.customer, historyContext?.equipment]);
  return (
    <dialog
      ref={dialog}
      className="quote-catalog-dialog"
      aria-labelledby="quote-catalog-title"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <header>
        <div>
          <h2 id="quote-catalog-title">
            {kind === "material" ? "Adicionar material" : "Adicionar serviço"}
          </h2>
          <p>{historyContext ? "Encontre os materiais para sua proposta" : "Cadastro geral · todas as empresas, clientes e equipamentos"}</p>
        </div>
        <button type="button" className="secondary-button" onClick={onClose}>
          Fechar
        </button>
      </header>
      <label>
        Pesquisar no cadastro
        <input
          autoFocus
          value={query}
          maxLength={120}
          placeholder="Nome, código ou referência"
          onChange={(e) => {
            setQuery(e.target.value);
            setPage(1);
            setItems([]);
            setLoading(true);
          }}
        />
      </label>
      <section className="quote-catalog-panel" aria-label="Catálogo de itens">
      {historyContext && kind === "material" && <div className="quote-catalog-tabs" role="tablist" aria-label="Origem dos produtos">
        {[["all","Todos"],["equipment","Cliente/Equipamento"],["customer","Cliente"],["general","Base Geral"]].map(([value,label])=><button key={value} type="button" role="tab" aria-selected={scope===value} tabIndex={scope===value?0:-1} onKeyDown={e=>{const keys=["ArrowLeft","ArrowRight","Home","End"];if(!keys.includes(e.key))return;e.preventDefault();const tabs=Array.from(e.currentTarget.parentElement!.querySelectorAll<HTMLButtonElement>('[role="tab"]'));const index=tabs.indexOf(e.currentTarget);const next=e.key==="Home"?0:e.key==="End"?tabs.length-1:(index+(e.key==="ArrowRight"?1:-1)+tabs.length)%tabs.length;tabs[next].focus();tabs[next].click();}} className={scope===value?"active":""} onClick={()=>{setScope(value);setPage(1);setItems([]);setLoading(true);}}>{value==="all"?<Layers aria-hidden="true"/>:value==="equipment"?<Settings2 aria-hidden="true"/>:value==="customer"?<Building2 aria-hidden="true"/>:<PackageSearch aria-hidden="true"/>}<span>{label}</span></button>)}
      </div>}
      <div className="quote-catalog-hint">
        <strong>{historyContext && kind === "material" ? ({all:"Todos os produtos",equipment:"Histórico do cliente e equipamento",customer:"Histórico do cliente",general:"Produtos da base geral"} as Record<string,string>)[scope] : "Produtos e serviços cadastrados"}</strong>
        <small>Última venda referente à base geral. Itens já incluídos ficam indisponíveis para nova inclusão.</small>
      </div>
      {error && (
        <ActionNotice type="error" onClose={()=>setError('')}>{error}</ActionNotice>
      )}
      <div className="quote-catalog-options" aria-busy={loading}>
        {loading ? (
          <p role="status">Buscando no cadastro…</p>
        ) : items.length === 0 ? (
          <p>Nenhum cadastro encontrado.</p>
        ) : (
          items.map((item) => (
            <article key={item.key}>
              <div>
                <strong>{item.name}</strong>
                {historyContext && <small>{item.source?.startsWith("Histórico") ? item.source.split(" · ")[0] : kind === "material" ? "Demais produtos cadastrados" : "Demais serviços cadastrados"}</small>}
                <small>
                  Cód. {item.code} · {item.unit || "Unidade não informada"}
                </small>
                {kind === "material" && (
                  <small>
                    Referência: {[...new Set((item.products || []).map(product => product.reference?.trim()).filter(Boolean))].join(" · ") || "Não informada"}
                  </small>
                )}
                <small>
                  Venda M8: {money(item.referencePrice)} · Mínimo M8:{" "}
                  {money(item.minimumPrice)}
                </small>
                <small>
                  Última venda geral:{" "}
                  {item.generalSale ? (
                    <>
                      {money(item.generalSale.unitPrice)} ·{" "}
                      <QuoteOrderLink sale={item.generalSale} /> ·{" "}
                      {companyName(item.generalSale.company)}
                    </>
                  ) : (
                    "Sem venda registrada"
                  )}
                </small>
                {item.generalSale?.customer && (
                  <small>{item.generalSale.customer}</small>
                )}
              </div>
              <button
                type="button"
                className="secondary-button"
                disabled={existing.has(quoteItemIdentity(item))}
                onClick={() => onAdd(item)}
              >
                {existing.has(quoteItemIdentity(item))
                  ? "Já incluído"
                  : "Adicionar"}
              </button>
            </article>
          ))
        )}
      </div>
      <footer>
        <button
          type="button"
          className="secondary-button"
          disabled={page === 1 || loading}
          onClick={() => setPage((p) => p - 1)}
        >
          Anterior
        </button>
        <span>Página {page}</span>
        <button
          type="button"
          className="secondary-button"
          disabled={!more || loading}
          onClick={() => setPage((p) => p + 1)}
        >
          Próxima
        </button>
      </footer>
      </section>
    </dialog>
  );
}
