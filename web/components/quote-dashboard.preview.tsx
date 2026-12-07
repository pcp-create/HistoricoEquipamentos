"use client";
import {EquipmentEditDialog,type EditedEquipment} from "./equipment-edit-button";
import ActionNotice from "./action-notice";
import { matchesSearch } from "@/lib/filters";

import Link from "next/link";
import SaveActionIcon from "./save-action-icon";
import ProductReservations from "./product-reservations";
import { apiFetch } from "@/lib/client-api-cache";
import { mergeQuoteItems } from "@/lib/quotes/merge-items";
import { groupedProducts } from "@/lib/manufacturer/products";
import VersionPicker from "./version-picker";
import { matchesInterval } from "../lib/manufacturer/intervals";
import { useEffect, useId, useRef, useState } from "react";
import { ClipboardList, Pencil, Plus, Save, Trash2, FileDown, ChevronRight } from "lucide-react";
import SiteHeader from "./site-header";
import { compareQuoteItems } from "@/lib/quotes/presentation";
import QuoteItemRow from "./quote-item-row";
import QuoteCatalogPicker from "./quote-catalog-picker";
import { fold } from "@/lib/filters";
import {
  blankQuote,
  quoteItemIdentity,
  quoteTotals,
  lineAmount,
  type Quote,
  type QuoteItem,
  type ManufacturerRecommendation,
  type QuoteSalesHistory,
} from "@/lib/quotes/types";
type Draft = Quote & { number?: string };
type Summary = {
  id: string;
  number: string;
  client_name: string;
  equipment: string;
  total_cents: string;
  responsible?: string;
  pending_amounts?: boolean;
  updated_at: string;
  updated_by: string;
};
type Client = { id: string; name: string; document: string };
type Equipment = {
  equipment_id?: string;
  source?: string;
  serial_source?: string;
  name: string;
  model: string;
  serial: string;
};
type Suggestions = {
  histories?: Record<string, QuoteSalesHistory>;
  recommendations?: ManufacturerRecommendation[];
  items: QuoteItem[];
  warnings: string[];
  variants: {
    id: string;
    name: string;
    header: string[];
    issues: string[];
    suggested?: boolean;
  }[];
  intervals: { value: string; label: string; count: number }[];
};
const emptySuggestions = (): Suggestions => ({
  items: [],
  warnings: [],
  variants: [],
  intervals: [],
});
const money = (v: number | null) =>
  v === null
    ? "—"
    : new Intl.NumberFormat("pt-BR", {
        style: "currency",
        currency: "BRL",
      }).format(v / 100);
async function api(url: string, options?: RequestInit) {
  const r = await apiFetch(url, options);
  if (r.status === 401) {
    window.location.assign(
      "/login?next=" +
        encodeURIComponent(window.location.pathname + window.location.search),
    );
    throw new Error("Sessão expirada.");
  }
  const body = await r.json();
  if (!r.ok)
    throw new Error(body.error || "Não foi possível concluir a operação.");
  return body;
}
type LookupOption = { key: string; name: string; detail: string };
function QuoteLookup<T>({
  label,
  value,
  url,
  option,
  onSelect,
  onManual,
  placeholder,
  equipmentId,
  onEquipmentSaved,
}: {
  equipmentId?: (row:T)=>string;
  onEquipmentSaved?: (equipment:EditedEquipment)=>void;
  label: string;
  value: string;
  url: string;
  option: (row: T, index: number) => LookupOption;
  onSelect: (row: T) => void;
  onManual: (name: string) => void;
  placeholder: string;
}) {
  const [editing,setEditing]=useState<string|null>(null);
  const id = useId();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [rows, setRows] = useState<T[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [more, setMore] = useState(false);
  const [active, setActive] = useState(-1);
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    setRows([]);
    setMore(false);
    setError("");
    setLoading(true);
    setActive(-1);
    const timer = setTimeout(() => {
      api(url + "&q=" + encodeURIComponent(query), {
        signal: controller.signal,
      })
        .then((result) => {
          if (!controller.signal.aborted) {
            setRows(result.rows);
            setMore(result.truncated);
          }
        })
        .catch((e) => {
          if (!controller.signal.aborted) setError(e.message);
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoading(false);
        });
    }, 250);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [open, query, url]);
  const manual = query.trim();
  const count = rows.length + (manual ? 1 : 0);
  function select(index: number) {
    if (index < rows.length) onSelect(rows[index]);
    else if (manual) onManual(manual);
    setOpen(false);
  }
  function show() {
    if (!open) {
      setQuery("");
      setRows([]);
      setLoading(true);
      setActive(-1);
      setOpen(true);
    }
  }
  return (
    <div
      className="manual-global quote-lookup"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null))
          setOpen(false);
      }}
    >
      {editing&&<EquipmentEditDialog id={editing} onClose={()=>setEditing(null)} onSaved={equipment=>{onEquipmentSaved?.(equipment);setEditing(null);}}/>}
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={open}
        aria-controls={id + "-list"}
        aria-activedescendant={
          open && active >= 0 ? id + "-" + active : undefined
        }
        autoComplete="off"
        maxLength={500}
        value={open ? query : value}
        placeholder={open ? placeholder : value || placeholder}
        onFocus={show}
        onClick={show}
        onChange={(e) => {
          setQuery(e.target.value);
          setRows([]);
          setActive(-1);
          setLoading(true);
          setOpen(true);
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.preventDefault();
            setOpen(false);
          }
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            if (!open) show();
            else if (count) {
              const next =
                e.key === "ArrowDown"
                  ? (active + 1) % count
                  : active <= 0
                    ? count - 1
                    : active - 1;
              setActive(next);
              document
                .getElementById(id + "-" + next)
                ?.scrollIntoView({ block: "nearest" });
            }
          }
          if (e.key === "Enter" && open) {
            e.preventDefault();
            if (active >= 0) select(active);
          }
        }}
      />
      {open && (
        <div className="quote-lookup-menu">
          <div
            id={id + "-list"}
            role="listbox"
            aria-label={label}
            aria-busy={loading}
          >
            {rows.map((row, index) => {
              const item = option(row, index);
              return (
                <div className="equipment-choice-edit-row" key={item.key}><button
                  type="button"
                  role="option"
                  id={id + "-" + index}
                  key={item.key}
                  aria-selected={active === index}
                  tabIndex={-1}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => select(index)}
                >
                  <strong>{item.name}</strong>
                  <small>{item.detail}</small>
                </button>{equipmentId?.(row)&&<button type="button" className="equipment-edit-trigger" aria-label={"Editar equipamento "+equipmentId(row)} onMouseDown={e=>e.preventDefault()} onClick={e=>{e.preventDefault();e.stopPropagation();setEditing(equipmentId(row));setOpen(false);}}><Pencil size={16}/></button>}</div>
              );
            })}
            {manual && (
              <button
                type="button"
                role="option"
                id={id + "-" + rows.length}
                aria-selected={active === rows.length}
                tabIndex={-1}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => select(rows.length)}
              >
                Usar “{manual}” como nome manual
              </button>
            )}
          </div>
          <small role="status">
            {loading
              ? "Buscando…"
              : error ||
                (more
                  ? "Digite mais detalhes para encontrar outros resultados."
                  : !rows.length
                    ? "Nenhum cadastro encontrado."
                    : `${rows.length} resultado(s)`)}
          </small>
        </div>
      )}
    </div>
  );
}
export default function QuoteDashboard() {
  const [draftSearch, setDraftSearch] = useState("");
  const [quote, setQuote] = useState<Draft>(blankQuote),
    [drafts, setDrafts] = useState<Summary[]>([]),
    [email, setEmail] = useState("");
  const [suggestions, setSuggestions] = useState<Suggestions>(emptySuggestions),
    [busy, setBusy] = useState(false),
    [saving, setSaving] = useState(false);
  const [error, setError] = useState(""),
    [message, setMessage] = useState(""),
    [dirty, setDirty] = useState(false);
  const [filter, setFilter] = useState("");
  const [extraFilter, setExtraFilter] = useState("");
  const [pickerKind, setPickerKind] = useState<QuoteItem["kind"] | null>(null);
  const [kind, setKind] = useState("all");
  const [extrasOpen, setExtrasOpen] = useState(false);
  const [revisionCollapsed, setRevisionCollapsed] = useState(false);
  const [onlySalesHistory, setOnlySalesHistory] = useState(false);
  const suggestionRequest = useRef<AbortController | null>(null);
  const dirtyRef = useRef(false);
  dirtyRef.current = dirty;

  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("id");
    if (id) void open(id);
  }, []);

  async function refreshList() {
    const body = await api(
      "/api/quotes?" + new URLSearchParams({ q: draftSearch }),
    );
    setDrafts(body.rows);
    setEmail(body.email);
  }
  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => {
      api("/api/quotes?" + new URLSearchParams({ q: draftSearch }), {
        signal: controller.signal,
      })
        .then((body) => {
          setDrafts(body.rows);
          setEmail(body.email);
        })
        .catch((e) => {
          if (e.name !== "AbortError") setError(e.message);
        });
    }, 250);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [draftSearch]);
  useEffect(() => {
    const handler = (e: BeforeUnloadEvent) => {
      if (dirtyRef.current) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", handler);
    return () => {
      window.removeEventListener("beforeunload", handler);
      suggestionRequest.current?.abort();
    };
  }, []);
  useEffect(() => {
    const timer = setTimeout(() => {
      loadSuggestions();
    }, 250);
    return () => clearTimeout(timer);
  }, [quote.clientId, quote.equipmentId, quote.model, quote.serial]);
  function change(patch: Partial<Draft>) {
    setQuote((q) => ({ ...q, ...patch }));
    setDirty(true);
    setMessage("");
  }
  function invalidateSuggestions() {
    setExtrasOpen(false);
    suggestionRequest.current?.abort();
    setBusy(false);
    setSuggestions((previous) => ({
      ...emptySuggestions(),
      variants: previous.variants.map((v) => ({ ...v, suggested: false })),
    }));
    setExtraFilter("");
    setPickerKind(null);
  }
  function context(patch: Partial<Draft>) {
    if (
      quote.items.length &&
      !window.confirm(
        "Alterar cliente ou equipamento remove os itens deste rascunho. Continuar?",
      )
    )
      return null;
    invalidateSuggestions();
    setExtrasOpen(false);
    const next = {
      ...quote,
      equipmentId:
        Object.keys(patch).length === 1 &&
        ("model" in patch || "serial" in patch)
          ? quote.equipmentId
          : "",
      ...patch,
      items: [],
      variant: "",
      interval: "",
    };
    setQuote(next);
    setDirty(true);
    setMessage("");
    return next;
  }
  async function loadSuggestions(target = quote) {
    suggestionRequest.current?.abort();
    const controller = new AbortController();
    suggestionRequest.current = controller;
    setBusy(true);
    setSuggestions((s) => ({ ...s, recommendations: [] }));
    setError("");
    const params = new URLSearchParams({
      action: "suggestions",
      company: target.company,
      clientId: target.clientId,
      equipmentId: target.equipmentId || "",
      model: target.model,
      serial: target.serial,
      variant: target.variant,
      interval: "",
    });
    try {
      setSuggestions(
        await api("/api/quotes?" + params, { signal: controller.signal }),
      );
    } catch (e) {
      if (!controller.signal.aborted) setError((e as Error).message);
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  function isDuplicate(item: QuoteItem) {
    return quote.items.some(
      (i) =>
        i.selected &&
        i.key !== item.key &&
        quoteItemIdentity(i) === quoteItemIdentity(item),
    );
  }
  function updateItem(item: QuoteItem, patch: Partial<QuoteItem>) {
    if (patch.selected && isDuplicate(item)) {
      setMessage("Este item já está selecionado em outra linha.");
      return;
    }
    setQuote((q) => ({
      ...q,
      items: q.items.some((i) => i.key === item.key)
        ? q.items.map((i) => (i.key === item.key ? { ...i, ...patch } : i))
        : [...q.items, { ...item, ...patch }],
    }));
    setDirty(true);
    setMessage("");
  }
  function addFromCatalog(item: QuoteItem) {
    if (
      [...quote.items, ...suggestions.items].some(
        (i) => quoteItemIdentity(i) === quoteItemIdentity(item),
      )
    ) {
      setMessage("Este item já está na lista. Utilize a linha existente.");
      return;
    }
    updateItem(item, { selected: true });
    setExtrasOpen(true);
    setKind("all");
    setFilter("");
    setExtraFilter("");
  }
  async function save() {
    setSaving(true);
    setError("");
    setMessage("");
    const snapshot = quote;
    try {
      const saved = await api("/api/quotes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(snapshot),
      });
      setQuote({
        ...saved,
        items: saved.items.map((item: QuoteItem) => ({
          ...item,
          products: snapshot.items.find((i) => i.key === item.key)?.products,
        })),
      });
      setDirty(false);
      setMessage("Rascunho salvo.");
      await refreshList();
      return saved;
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  }
  async function generatePdf() {
    const tab = window.open("about:blank", "_blank");
    if (tab) { tab.opener = null; tab.document.title = "Gerando orçamento…"; tab.document.body.textContent = "Gerando PDF do orçamento…"; }
    setError("");
    try {
      const current = dirty ? await save() : quote;
      if (!current?.id) { tab?.close(); return; }
      setSaving(true);
      const response = await apiFetch("/api/quotes/pdf?id=" + encodeURIComponent(current.id));
      if (!response.ok) { const result = await response.json(); throw Error(result.error || "Falha ao gerar PDF."); }
      const url = URL.createObjectURL(await response.blob());
      if (tab) tab.location.href = url;
      else { const link = document.createElement("a"); link.href=url; link.download=`orcamento-${current.number}.pdf`; link.click(); }
      window.setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch (e) { tab?.close(); setError((e as Error).message); }
    finally { setSaving(false); }
  }
  async function removeDraft() {
    if (
      !quote.id ||
      saving ||
      !window.confirm(
        `Excluir o rascunho ORÇ-${String(quote.number || "").padStart(5, "0")}? Ele sairá da lista da equipe.${dirty ? " As alterações não salvas também serão descartadas." : ""}`,
      )
    )
      return;
    setSaving(true);
    setError("");
    setMessage("");
    try {
      await api("/api/quotes", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: quote.id, version: quote.version }),
      });
      setDrafts((rows) => rows.filter((d) => d.id !== quote.id));
      invalidateSuggestions();
      setQuote(blankQuote());
      setDirty(false);
      dirtyRef.current = false;
      window.history.replaceState(null, "", window.location.pathname);
      setMessage("Rascunho excluído.");
      await refreshList();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  }
  async function open(id: string) {
    if (
      dirty &&
      !window.confirm(
        "Há alterações não salvas. Abrir outro orçamento e descartá-las?",
      )
    )
      return;
    setError("");
    setSaving(true);
    try {
      const saved = await api("/api/quotes?id=" + encodeURIComponent(id));
      invalidateSuggestions();
      setQuote(saved);
      setExtrasOpen(saved.items.some((i: QuoteItem) => i.selected));
      setDirty(false);
      loadSuggestions(saved);
      setMessage("");
      setFilter("");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  }
  function newDraft() {
    if (
      dirty &&
      !window.confirm(
        "Descartar alterações não salvas e iniciar um novo orçamento?",
      )
    )
      return;
    invalidateSuggestions();
    setQuote(blankQuote());
    setDirty(false);
    setError("");
    setMessage("");
    setFilter("");
  }
  const {
    all,
    aliases,
    histories: mergedHistories,
    references,
  } = mergeQuoteItems(quote.items, suggestions.items, suggestions.histories);
  function applyLastSales() {
    let changed = 0;
    const items = quote.items.map((i) => {
      if (!i.selected) return i;
      const last = mergedHistories[i.key]?.rows[0]?.unitPrice;
      if (
        last == null ||
        !/^\d+(\.\d+)?$/.test(last) ||
        Number(last) > 10000000
      )
        return i;
      changed++;
      return { ...i, price: Number(last).toFixed(2), lastPrice: last };
    });
    change({ items });
    setMessage(
      `${changed} itens atualizados com o valor da última venda do cliente/equipamento.`,
    );
  }
  const showManufacturer = true;
  const recommendations = (suggestions.recommendations || []).map((r) => ({
    ...r,
    itemKeys: [...new Set(r.itemKeys.map((k) => aliases.get(k) || k))],
  }));
  const recommendationKeys = new Set(
    recommendations.flatMap((r) => r.itemKeys),
  );
  const hasSalesHistory = (key: string) =>
    (mergedHistories?.[key]?.count ?? 0) > 0;
  const recommendedRows = recommendations.filter(
    (r) =>
      (!onlySalesHistory || r.itemKeys.some(hasSalesHistory)) &&
      matchesInterval(
        {
          interval_original: r.interval_original ?? r.interval,
          interval_hours: r.interval_hours,
        },
        quote.interval,
      ) &&
      matchesSearch([
        r.name,
        r.code,
        r.variant,
        ...r.products.map(
          (p) =>
            `${p.name} ${p.product_id} ${p.reference || ""} ${p.similarity || ""}`,
        ),
      ]
        .join(" ")
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase(), fold(filter)),
  );
  const visibleRecommendationKeys = new Set(
    recommendedRows.flatMap((r) => r.itemKeys),
  );
  const rows = [...all.values()].filter(
    (i) =>
      (!visibleRecommendationKeys.has(i.key) || revisionCollapsed) &&
      (kind === "all" || i.kind === kind) &&
      matchesSearch(fold([i.name, i.code].join(" ")), fold(extraFilter).trim()),
  );
  rows.sort((a, b) =>
    compareQuoteItems(
      a,
      b,
      mergedHistories,
      recommendations.flatMap((r) => r.products),
    ),
  );
  const selectedExtras = quote.items.filter(i => i.selected && !recommendationKeys.has(i.key));
  const totals = quoteTotals(quote.items);
  return (
    <>
      <SiteHeader active="quotes" email={email} />
      {pickerKind && (
        <QuoteCatalogPicker
          kind={pickerKind}
          existing={new Set([...all.values()].map(quoteItemIdentity))}
          onAdd={addFromCatalog}
          onClose={() => setPickerKind(null)}
        />
      )}
      <main className="manual-page quotes-page">
        <Link className="button" href="/orcamentos">← Voltar para Orçamentos</Link>
        <div className="manual-title">
          <ClipboardList size={30} />
          <div>
            <h1>Novo Orçamento</h1>
            <p>
              Monte uma proposta com o histórico do equipamento e as referências
              do fabricante.
            </p>
          </div>
        </div>
        <div className="quote-workspace">
          <aside className="manual-card quote-list">
            <button
              className="primary-button"
              onClick={newDraft}
              disabled={saving}
            >
              <Plus size={16} /> Novo orçamento
            </button>
            <h2>Rascunhos da equipe</h2>
            <label className="quote-draft-search">
              Buscar rascunhos
              <input
                value={draftSearch}
                onChange={(e) => setDraftSearch(e.target.value)}
                placeholder="Número, cliente ou equipamento"
              />
            </label>
            <small>Até 100 resultados · mais recentes primeiro</small>
            {drafts.length === 0 && <p>Nenhum rascunho salvo.</p>}
            {drafts.map((d) => (
              <button
                className={
                  "quote-draft " +
                  (quote.id === d.id ? "quote-draft-active" : "")
                }
                key={d.id}
                onClick={() => open(d.id)}
                disabled={saving}
              >
                <strong>ORÇ-{d.number.padStart(5, "0")}</strong>
                <span>{d.client_name || "Cliente a definir"}</span>
                <small>{d.equipment || "Equipamento a definir"}</small>
                {d.responsible && <small>Responsável: {d.responsible}</small>}
                <span>
                  {d.pending_amounts
                    ? "Valores pendentes"
                    : money(Number(d.total_cents))}
                </span>
              </button>
            ))}
          </aside>
          <div className="quote-editor">
            {error && (
              <ActionNotice type="error" onClose={()=>setError('')}>{error}</ActionNotice>
            )}
            {message && (
              <ActionNotice type="success" onClose={()=>setMessage('')}>{message}</ActionNotice>
            )}
            <fieldset disabled={saving} className="quote-fieldset">
              <section className="manual-card">
                <div className="quote-section-title">
                  <h2>
                    {quote.number
                      ? "ORÇ-" + quote.number.padStart(5, "0")
                      : "Novo orçamento"}{" "}
                    <span className="count-pill">Rascunho interno</span>
                  </h2>
                  <div className="quote-header-actions">
                  {quote.id && (
                    <button
                      type="button"
                      className="secondary-button"
                      disabled={saving}
                      onClick={removeDraft}
                    >
                      <Trash2 size={15} /> Excluir rascunho
                    </button>
                  )}
                  {quote.id && <button type="button" className="secondary-button" disabled={saving} onClick={generatePdf}><FileDown size={15} /> Gerar PDF</button>}
                  </div>
                  <small>
                    {dirty
                      ? "Alterações não salvas"
                      : quote.id
                        ? "Salvo"
                        : "Preencha os dados para começar"}
                  </small>
                </div>
                <div className="manual-filters quote-fields quote-context-fields">
                  <QuoteLookup<Client>
                    key={
                      "client-" +
                      (quote.id || "new") +
                      "-" +
                      quote.clientId +
                      "-" +
                      quote.client
                    }
                    label="Cliente"
                    value={quote.client}
                    url="/api/quotes?lookup=clients"
                    placeholder="Selecione ou digite nome, documento ou código"
                    option={(c) => ({
                      key: c.id,
                      name: c.name,
                      detail: c.document || c.id,
                    })}
                    onSelect={(c) => {
                      if (c.id === quote.clientId) return;
                      if (
                        !quote.clientId &&
                        !quote.client &&
                        quote.equipmentId &&
                        quote.items.length
                      ) {
                        change({ clientId: c.id, client: c.name });
                        return;
                      }
                      context({
                        clientId: c.id,
                        client: c.name,
                        equipment: "",
                        model: "",
                        serial: "",
                      });
                    }}
                    onManual={(client) =>
                      !quote.clientId &&
                      !quote.client &&
                      quote.equipmentId &&
                      quote.items.length
                        ? change({ client, clientId: "" })
                        : context({
                            client,
                            clientId: "",
                            equipment: "",
                            model: "",
                            serial: "",
                          })
                    }
                  />
                  <QuoteLookup<Equipment>
                    equipmentId={eq=>eq.equipment_id||""}
                    onEquipmentSaved={equipment=>{if(quote.equipmentId===equipment.id)context({equipment:equipment.name,equipmentId:equipment.id,model:equipment.model,serial:equipment.serial});}}
                    key={
                      "equipment-" +
                      (quote.id || "new") +
                      "-" +
                      quote.clientId +
                      "-" +
                      quote.equipment +
                      "-" +
                      quote.serial
                    }
                    label="Equipamento"
                    value={quote.equipment}
                    url={
                      "/api/quotes?lookup=equipment&clientId=" +
                      encodeURIComponent(quote.clientId)
                    }
                    placeholder="Selecione ou digite equipamento, modelo ou série"
                    option={(eq, i) => ({
                      key: String(i),
                      name: eq.name,
                      detail: [
                        eq.model || "Sem modelo",
                        eq.serial || "Sem série",
                        eq.source,
                      ]
                        .filter(Boolean)
                        .join(" · "),
                    })}
                    onSelect={(eq) => {
                      if (
                        eq.name === quote.equipment &&
                        eq.serial === quote.serial &&
                        eq.model === quote.model &&
                        (eq.equipment_id || "") === (quote.equipmentId || "")
                      )
                        return;
                      const next = context({
                        equipment: eq.name,
                        equipmentId: eq.equipment_id || "",
                        model: eq.model,
                        serial: eq.serial,
                      });
                      // The context effect refreshes suggestions after selection.
                    }}
                    onManual={(equipment) =>
                      context({ equipment, model: "", serial: "" })
                    }
                  />
                  <label>
                    Modelo
                    <input
                      maxLength={80}
                      value={quote.model}
                      onChange={(e) => context({ model: e.target.value })}
                      placeholder="Ex.: GA 15"
                    />
                  </label>
                  <label>
                    Número de série
                    <input
                      maxLength={60}
                      value={quote.serial}
                      onChange={(e) => context({ serial: e.target.value })}
                    />
                  </label>
                  <label className="manual-global">
                    Tipo de manutenção
                    <input
                      maxLength={200}
                      list="maintenance-types"
                      value={quote.serviceType}
                      onChange={(e) => change({ serviceType: e.target.value })}
                      placeholder="Selecione ou descreva o serviço"
                    />
                    <datalist id="maintenance-types">
                      <option>Manutenção preventiva</option>
                      <option>Manutenção corretiva</option>
                      <option>Revisão geral</option>
                      <option>Inspeção técnica</option>
                    </datalist>
                  </label>
                </div>
                <div className="quote-toolbar">
                  <button
                    className="primary-button"
                    onClick={() => loadSuggestions()}
                    disabled={busy}
                  >
                    {busy
                      ? "Buscando sugestões…"
                      : "Buscar histórico e fabricante"}
                  </button>
                  <small>
                    O histórico reúne RJ Industria, Serrana e Criciúma. A
                    seleção do equipamento já inicia a busca. Para dados
                    manuais, use este botão.
                    {quote.equipmentId
                      ? " Com série preenchida, o histórico usa cliente e série; com série vazia ou NC, usa cliente e equipamento selecionado. Modelo orienta somente o fabricante."
                      : " Sem equipamento identificado, o histórico exige cliente e uma série válida."}
                  </small>
                </div>
                {!quote.model &&
                  !quote.serial &&
                  suggestions.variants.length > 0 && (
                    <p className="muted">
                      Modelo e série não informados. Escolha uma versão do
                      fabricante na lista completa abaixo. Essa seleção orienta
                      as peças, mas não identifica o histórico de uma máquina.
                    </p>
                  )}
                <div className="manual-filters quote-fields">
                  <label className="manual-global">
                    Versão do fabricante
                    <VersionPicker
                      label="Versão do fabricante"
                      value={quote.variant}
                      versions={suggestions.variants}
                      grouped
                      placeholder={
                        !quote.model && !quote.serial
                          ? "Selecione a versão do fabricante…"
                          : "Todas as versões candidatas"
                      }
                      onChange={(variant) => {
                        change({ variant, interval: "" });
                        loadSuggestions({ ...quote, variant, interval: "" });
                      }}
                    />
                  </label>
                  <label>
                    Intervalo da revisão
                    <select
                      value={quote.interval}
                      onChange={(e) => {
                        setExtrasOpen(false);
                        change({ interval: e.target.value });
                        setRevisionCollapsed(false);
                      }}
                    >
                      <option value="">Todos os intervalos</option>
                      {suggestions.intervals.map((i) => (
                        <option key={i.value} value={i.value}>
                          {i.label}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                {quote.interval.startsWith("h:") && (
                  <p className="muted">
                    Inclui os intervalos menores que se repetem nesta revisão.
                  </p>
                )}
                {quote.items.length > 0 && (
                  <p className="muted">
                    Atualizar as sugestões não altera os itens já incluídos.
                    Revise a seleção ao mudar a versão ou o intervalo.
                  </p>
                )}
                {suggestions.warnings.length > 0 && (
                  <details className="quote-guidance">
                    <summary>
                      Conferir as sugestões ({suggestions.warnings.length})
                    </summary>
                    {suggestions.warnings.map((w, i) => (
                      <p key={i}>{w}</p>
                    ))}
                  </details>
                )}
                {suggestions.variants
                  .filter((v) =>
                    quote.variant ? quote.variant === v.id : v.suggested,
                  )
                  .map((v) => (
                    <details className="quote-guidance" key={v.id}>
                      <summary>Condições: {v.name}</summary>
                      <p>{v.header.join(" · ")}</p>
                      {v.issues.map((issue, i) => (
                        <p key={i}>{issue}</p>
                      ))}
                    </details>
                  ))}
              </section>
              <section className="manual-card quote-items quote-manufacturer-card">
                <div className="quote-section-title">
                  <div>
                    <h2>
                      <button
                        type="button"
                        className="quote-revision-toggle"
                        aria-expanded={!revisionCollapsed}
                        aria-controls="quote-revision-content"
                        onClick={() => setRevisionCollapsed((value) => !value)}
                      >
                        <ChevronRight size={20} aria-hidden="true" />
                        Peças e recomendações do catálogo do fabricante
                      </button>
                    </h2>
                    <p className="muted">
                      {showManufacturer
                        ? "Recomendações do fabricante, incluindo os intervalos menores que se repetem. Escolha a opção genuína ou similar."
                        : "Selecione o catálogo do fabricante para consultar as recomendações."}
                    </p>
                  </div>
                  <span className="count-pill">
                    {quote.items.filter((i) => i.selected && recommendationKeys.has(i.key)).length} selecionados
                  </span>
                </div>
                <div id="quote-revision-content" hidden={revisionCollapsed}>
                  {showManufacturer && (
                    <label className="quote-material-search">
                      Filtrar recomendações
                      <input
                        value={filter}
                        onChange={(e) => setFilter(e.target.value)}
                        placeholder="Descrição, código interno ou referência"
                      />
                    </label>
                  )}
                  <button
                    type="button"
                    className={
                      onlySalesHistory ? "primary-button" : "secondary-button"
                    }
                    aria-pressed={onlySalesHistory}
                    onClick={() => setOnlySalesHistory((value) => !value)}
                  >
                    Itens com histórico de venda
                  </button>
                  {showManufacturer && (
                    <div className="quote-revision-list" aria-busy={busy}>
                      {busy ? (
                        <p role="status">Atualizando as peças desta revisão…</p>
                      ) : (
                        <>
                          {!recommendedRows.length && (
                            <p>
                              Nenhuma recomendação encontrada. Confira modelo,
                              série e versão, ou consulte os demais itens
                              abaixo.
                            </p>
                          )}
                          {recommendedRows.map((r) => (
                            <article
                              className="quote-revision-group"
                              key={r.id}
                            >
                              <header>
                                <div>
                                  <h3>{r.name}</h3>
                                  <small>
                                    {r.code?.startsWith("M8:")
                                      ? "Código interno M8:"
                                      : "Referência fabricante (Genuína):"}{" "}
                                    <b>
                                      {r.code?.replace(/^M8:/, "") ||
                                        "Não informada"}
                                    </b>
                                  </small>
                                </div>
                                <small>{r.interval}</small>
                              </header>
                              <small className="quote-revision-version">
                                {r.variant}
                              </small>
                              {(r.observation || r.issues.length > 0) && (
                                <details className="quote-application">
                                  <summary>Condições de aplicação</summary>
                                  <p>{r.observation}</p>
                                  {r.issues.map((issue, n) => (
                                    <p key={n}>{issue}</p>
                                  ))}
                                </details>
                              )}
                              {!r.products.length && (
                                <p className="muted">
                                  Sem correspondência no M8. Informe unidade e
                                  preço para incluir.
                                </p>
                              )}
                              {[...r.itemKeys]
                                .filter(
                                  (key) =>
                                    !onlySalesHistory || hasSalesHistory(key),
                                )
                                .sort((a, b) =>
                                  all.has(a) && all.has(b)
                                    ? compareQuoteItems(
                                        all.get(a)!,
                                        all.get(b)!,
                                        mergedHistories,
                                        r.products,
                                      )
                                    : 0,
                                )
                                .map((key) => {
                                  const i = all.get(key);
                                  return (
                                    i && (
                                      <QuoteItemRow
                                        key={key}
                                        item={i}
                                        duplicate={isDuplicate(i)}
                                        reference={
                                          references.get(key) ||
                                          suggestions.items.find(
                                            (item) => item.key === key,
                                          )
                                        }
                                        history={mergedHistories?.[key]}
                                        products={r.products.filter(
                                          (product) =>
                                            product.product_id === i.code,
                                        )}
                                        serial={quote.serial}
                                        onChange={(patch) =>
                                          updateItem(i, patch)
                                        }
                                      />
                                    )
                                  );
                                })}
                            </article>
                          ))}
                        </>
                      )}
                    </div>
                  )}
                </div>
              </section>
              <section className="manual-card quote-items quote-extras-card">
                <details
                  className="quote-extras"
                  open={!showManufacturer || extrasOpen}
                  onToggle={(e) => {
                    if (showManufacturer) setExtrasOpen(e.currentTarget.open);
                  }}
                >
                  <summary>
                    <div className="quote-section-title">
                      <h2 className="quote-block-heading"><ChevronRight size={18} aria-hidden="true" />Demais peças e serviços</h2>
                      <span className="count-pill">{selectedExtras.length} selecionados</span>
                    </div>
                    <p className="muted">Histórico do cliente/equipamento e itens do cadastro geral. {rows.length} na lista.</p>
                  </summary>
                  <div className="quote-toolbar">
                    <label className="quote-extra-filter">
                      Filtrar materiais e serviços
                      <input
                        value={extraFilter}
                        onChange={(e) => setExtraFilter(e.target.value)}
                        placeholder="Digite descrição ou código"
                      />
                    </label>
                    <button
                      type="button"
                      className="secondary-button"
                      onClick={() => setPickerKind("material")}
                    >
                      <Plus size={16} /> Adicionar material
                    </button>
                    <button
                      type="button"
                      className="secondary-button"
                      onClick={() => setPickerKind("service")}
                    >
                      <Plus size={16} /> Adicionar serviço
                    </button>
                    <label>
                      Tipo de item
                      <select
                        value={kind}
                        onChange={(e) => setKind(e.target.value)}
                      >
                        <option value="all">Todos</option>
                        <option value="material">Materiais</option>
                        <option value="service">Serviços</option>
                      </select>
                    </label>
                  </div>
                  {!rows.length && (
                    <p className="quote-empty">
                      Nenhum item corresponde ao filtro. Use Adicionar material
                      ou Adicionar serviço para consultar a base geral.
                    </p>
                  )}
                  <div className="quote-item-list">
                    {rows.map((i) => (
                      <QuoteItemRow
                        key={i.key}
                        item={i}
                        duplicate={isDuplicate(i)}
                        reference={
                          references.get(i.key) ||
                          suggestions.items.find((item) => item.key === i.key)
                        }
                        history={mergedHistories?.[i.key]}
                        serial={quote.serial}
                        onChange={(patch) => updateItem(i, patch)}
                        onRemove={
                          i.key.startsWith("manual:")
                            ? () =>
                                change({
                                  items: quote.items.filter(
                                    (x) => x.key !== i.key,
                                  ),
                                })
                            : undefined
                        }
                      />
                    ))}
                  </div>
                </details>

              </section>
              <section
                className="manual-card quote-selected-summary"
                aria-label="Resumo dos itens do orçamento"
              >
                <div className="quote-selected-heading">
                  <h3>Itens deste orçamento</h3>
                  <button
                    type="button"
                    className="secondary-button"
                    disabled={
                      busy ||
                      saving ||
                      !quote.items.some(
                        (i) =>
                          i.selected && mergedHistories[i.key]?.rows.length,
                      )
                    }
                    onClick={applyLastSales}
                  >
                    Usar últimas vendas nos itens selecionados
                  </button>
                  <span className="count-pill">
                    {quote.items.filter((i) => i.selected).length} selecionados
                  </span>
                </div>
                {!quote.items.some((i) => i.selected) ? (
                  <p className="muted">
                    Selecione materiais ou serviços para montar o resumo do
                    orçamento.
                  </p>
                ) : (
                  (["material", "service"] as const).map((kind) => {
                    const selected = quote.items.filter(
                      (i) => i.selected && i.kind === kind,
                    );
                    if (!selected.length) return null;
                    return (
                      <div key={kind} className="quote-selected-group">
                        <h4>
                          {kind === "material" ? "Materiais" : "Serviços"}{" "}
                          <span className="count-pill">{selected.length}</span>
                        </h4>
                        <div className="quote-selected-table">
                          <table>
                            <thead>
                              <tr>
                                <th>Código</th>
                                <th>Descrição</th>
                                <th>Quantidade</th>
                                <th>Unitário</th>
                                <th>Total</th>
                                <th>Ações</th>
                              </tr>
                            </thead>
                            <tbody>
                              {selected.map((item) => {
                                const reference = suggestions.items.find(
                                  (r) => r.key === item.key,
                                );
                                const ref = item.source.startsWith("Base geral")
                                  ? item
                                  : reference || item;
                                const products = reference?.products?.length
                                  ? reference.products
                                  : item.products || [];
                                const stock = groupedProducts(products).find(
                                  (p) => p.id === item.code,
                                );
                                const manufacturerReference =
                                  [
                                    ...new Set(
                                      (stock?.companies || [])
                                        .map((p) => p.reference?.trim())
                                        .filter(Boolean),
                                    ),
                                  ].join(" · ") ||
                                  (item.key.startsWith("m:") ? item.code : "");
                                const balance = (
                                  field: "stock" | "available",
                                ) => {
                                  const total = stock?.[field];
                                  return total?.value == null
                                    ? "A consultar"
                                    : `${total.value.toLocaleString("pt-BR", { maximumFractionDigits: 3 })} ${stock?.unit || ""}${total.complete ? "" : " (parcial)"}`;
                                };
                                const priceReference = (value: string) =>
                                  value?.trim() &&
                                  Number.isFinite(Number(value))
                                    ? money(Number(value) * 100)
                                    : "A consultar";
                                return (
                                  <tr key={item.key}>
                                    <td>{item.code || "—"}</td>
                                    <td>
                                      {item.name || "Sem descrição"}
                                      {item.kind === "material" && (
                                        <small className="quote-summary-note">
                                          Ref. fabricante:{" "}
                                          {manufacturerReference ||
                                            "Não informada"}
                                        </small>
                                      )}
                                    </td>
                                    <td>
                                      {item.quantity
                                        ? item.quantity.replace(".", ",")
                                        : "Pendente"}{" "}
                                      {item.unit}
                                      {item.kind === "material" && (
                                        <>
                                          <small className="quote-summary-note">
                                            Estoque: {balance("stock")}
                                          </small>
                                          <small className="quote-summary-note">
                                            Disponível: {balance("available")}
                                          </small>
                                          <ProductReservations orders={stock?.reservedOrders} showCompany/>
                                        </>
                                      )}
                                    </td>
                                    <td>
                                      {/^\d{1,8}(\.\d{1,2})?$/.test(item.price)
                                        ? money(Number(item.price) * 100)
                                        : "Pendente"}
                                      <small className="quote-summary-note">
                                        Venda:{" "}
                                        {priceReference(ref.referencePrice)}
                                      </small>
                                      <small className="quote-summary-note">
                                        Mínimo:{" "}
                                        {priceReference(ref.minimumPrice)}
                                      </small>
                                    </td>
                                    <td
                                      className={
                                        lineAmount(item) === null
                                          ? "quote-warning"
                                          : undefined
                                      }
                                    >
                                      {lineAmount(item) === null
                                        ? "Pendente"
                                        : money(lineAmount(item))}
                                    </td>
                                    <td>
                                      <button
                                        type="button"
                                        className="quote-summary-remove"
                                        disabled={saving}
                                        aria-label={`Remover ${item.name} do orçamento`}
                                        title="Remover do orçamento"
                                        onClick={() =>
                                          updateItem(item, { selected: false })
                                        }
                                      >
                                        <Trash2 size={15} aria-hidden="true" />
                                      </button>
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    );
                  })
                )}
              </section>
              <section className="manual-card quote-bottom">
                <label>
                  Observações do orçamento
                  <textarea
                    maxLength={5000}
                    rows={4}
                    value={quote.notes}
                    onChange={(e) => change({ notes: e.target.value })}
                    placeholder="Escopo, condições e observações para a equipe"
                  />
                </label>
                <div className="quote-total" aria-label="Total do orçamento">
                  <div>
                    <span>Materiais Aplicados</span>
                    <strong>{money(totals.materials)}</strong>
                  </div>
                  <div>
                    <span>Serviços Aplicados</span>
                    <strong>{money(totals.services)}</strong>
                  </div>
                  <div>
                    <span>Valor Total do Orçamento</span>
                    <strong>
                      {totals.invalid ? "Pendente" : money(totals.total)}
                    </strong>
                  </div>
                  {totals.invalid > 0 && (
                    <p className="quote-warning">
                      {totals.invalid} item(ns) selecionado(s) sem quantidade ou
                      preço válido.
                    </p>
                  )}
                  <button
                    className="primary-button"
                    disabled={saving}
                    onClick={save}
                   aria-label="Salvar rascunho" title="Salvar rascunho"><SaveActionIcon /></button>
                  <small>
                    Você pode salvar com campos e valores pendentes e continuar
                    depois. Não há envio ao M8 nem reserva de estoque.
                  </small>
                </div>
              </section>
            </fieldset>
          </div>
        </div>
      </main>
    </>
  );
}
