"use client";
import {EquipmentEditDialog,type EditedEquipment} from "./equipment-edit-button";
import ActionNotice from "./action-notice";
import { matchesSearch } from "@/lib/filters";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Check, Pencil } from "lucide-react";
import "./order-search-select.css";
export type OrderChoice = {
  id: string;
  displayId?: string;
  name: string;
  detail?: string;
  tradeName?: string;
  document?: string;
  city?: string;
  uf?: string;
  disabled?: boolean;
  data?: any;
};
const fold = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
export default function OrderSearchSelect({
  label,
  required = false,
  searchPlaceholder = "Pesquisar por ID ou descrição",
  menuHeader,
  customerIdentity = false,
  editEquipment = false,
  hideId = false,
  renderOptionActions,
  value,
  selectedLabel,
  options = [],
  endpoint,
  disabled = false,
  placeholder = "Selecione",
  onChange,
}: {
  label: string;
  required?: boolean;
  searchPlaceholder?: string;
  menuHeader?: ReactNode;
  customerIdentity?: boolean;
  editEquipment?: boolean;
  hideId?: boolean;
  renderOptionActions?: (row: OrderChoice) => ReactNode;
  value: string;
  selectedLabel?: string;
  options?: OrderChoice[];
  endpoint?: string;
  disabled?: boolean;
  placeholder?: string;
  onChange: (row: OrderChoice) => void;
}) {
  const id = useId(),
    root = useRef<HTMLDivElement>(null),
    trigger = useRef<HTMLInputElement>(null),
    list = useRef<HTMLDivElement>(null),
    search = trigger;
  const [editingEquipment,setEditingEquipment]=useState<OrderChoice|null>(null);
  const [equipmentEdits,setEquipmentEdits]=useState<Record<string,EditedEquipment>>({});
  const [active,setActive] = useState(-1);
  const [open, setOpen] = useState(false),
    [q, setQ] = useState(""),
    [page, setPage] = useState(1),
    [remote, setRemote] = useState<OrderChoice[]>([]),
    [more, setMore] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const close = () => {
    trigger.current?.focus();
    setOpen(false);
  };
  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open]);
  useEffect(() => {
    if(disabled)setOpen(false);
    setActive(-1);
    setRemote([]);
    setPage(1);
  }, [endpoint, disabled]);
  useEffect(() => {
    if (!open || !endpoint) return;
    const c = new AbortController();
    setBusy(true);
    setError("");
    const timer = setTimeout(async () => {
      try {
        const url = new URL(endpoint, window.location.origin);
        url.searchParams.set("q", q);
        url.searchParams.set("page", String(page));
        const r = await fetch(url, { signal: c.signal, cache: "no-store" });
        const d = await r.json();
        if (!r.ok) throw Error(d.error || "Não foi possível carregar a lista.");
        if (c.signal.aborted) return;
        const rows: OrderChoice[] = d.items
          ? d.items.map((i: any) => ({
              id: i.code,
              name: i.name,
              detail: `ID ${i.code} · ${i.unit || ""}`,
              data: i,
            }))
          : (d.rows || [])
              .slice(0, 30)
              .map((i: any) => ({ ...i, detail: hideId ? [i.city,i.uf].filter(Boolean).join(' / ') : i.detail || `ID ${i.id}` }));
        setRemote((prev) =>
          page === 1
            ? rows
            : [
                ...prev,
                ...rows.filter((row) => !prev.some((p) => p.id === row.id)),
              ],
        );
        setMore(d.items ? Boolean(d.truncated) : typeof d.total === 'number' ? page * 30 < d.total : d.rows.length > 30);
      } catch (e) {
        if (!c.signal.aborted)
          setError(
            e instanceof Error ? e.message : "Não foi possível carregar.",
          );
      } finally {
        if (!c.signal.aborted) setBusy(false);
      }
    }, 250);
    return () => {
      clearTimeout(timer);
      c.abort();
    };
  }, [open, endpoint, q, page, hideId]);
  const sourceRows = endpoint
    ? remote
    : options.filter((r) =>
        matchesSearch(fold(`${r.displayId ?? r.id} ${r.name} ${r.tradeName || ""} ${r.detail || ""}`), fold(q)),
      );
  const rows=sourceRows.map(row=>equipmentEdits[row.id]?{...row,...equipmentEdits[row.id]}:row);
  const selected = options.find((r) => String(r.id) === String(value));
  function pick(row: OrderChoice) {
    if (row.disabled) return;
    onChange(row);
    close();
  }
  return (
    <div
      className="order-search-select"
      ref={root}
      onBlur={(e) => {
        if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget as Node))
          setOpen(false);
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape" && open) {
          e.preventDefault();
          e.stopPropagation();
          close();
        }
      }}
    >
      <div><input
        ref={trigger}
        type="text"
        required={required}
        role="combobox"
        aria-label={label}
        aria-autocomplete="list"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-activedescendant={open && active >= 0 ? id+'-'+active : undefined}
        disabled={disabled}
        autoComplete="off"
        className="order-search-trigger order-search-direct"
        value={open ? q : selectedLabel || (selected ? (selected.displayId ? `${selected.displayId} - ${selected.name}` : selected.name) : '')}
        placeholder={open ? searchPlaceholder : placeholder}
        onFocus={()=>{if(!open){setQ('');setPage(1);setRemote([]);setActive(-1);setOpen(true)}}}
        onClick={()=>{if(!open){setQ('');setPage(1);setRemote([]);setActive(-1);setOpen(true)}}}
        onChange={e=>{setQ(e.target.value);setPage(1);setRemote([]);setActive(-1);setOpen(true)}}
        onKeyDown={e=>{
          if(e.key==='ArrowDown'||e.key==='ArrowUp'){
            e.preventDefault();setOpen(true);
            const available=rows.map((row,index)=>({row,index})).filter(x=>!x.row.disabled);
            if(!available.length)return;
            const current=available.findIndex(x=>x.index===active);
            const next=available[current<0?(e.key==='ArrowDown'?0:available.length-1):(current+(e.key==='ArrowDown'?1:-1)+available.length)%available.length].index;
            setActive(next);document.getElementById(id+'-'+next)?.scrollIntoView({block:'nearest'});
          }
          if(e.key==='Enter'&&open){e.preventDefault();if(!busy){if(active>=0&&rows[active])pick(rows[active]);else if(rows.length===1)pick(rows[0])}}
        }}
      />
      </div>
      {editingEquipment&&<EquipmentEditDialog id={editingEquipment.id} onClose={()=>setEditingEquipment(null)} onSaved={equipment=>{setEquipmentEdits(current=>({...current,[equipment.id]:equipment}));if(value===equipment.id)onChange({...editingEquipment,...equipment});setEditingEquipment(null);}}/>}
      {open && (
        <div className="order-search-menu">
          {menuHeader && <div className="order-search-menu-header">{menuHeader}</div>}
          <div
            ref={list}
            id={id}
            role="listbox"
            aria-label={label}
            className="order-search-options"
            aria-busy={busy}
          >
            {rows.map((row,index) => (
              <div key={row.id} className="order-choice-row">
              <button
                type="button"
                role="option"
                aria-selected={row.id === value}
                key={row.id}
                id={id+'-'+index}
                data-active={active===index}
                tabIndex={-1}
                onMouseDown={e=>e.preventDefault()}
                disabled={
                  row.disabled ||
                  options.some((o) => o.id === row.id && o.disabled)
                }
                onClick={(e) => {
                  // A wrapping label must not forward this click back to the input
                  // after the option is removed, reopening the selected list.
                  e.preventDefault();
                  pick(row);
                }}
                onKeyDown={(e) => {
                  if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                    e.preventDefault();
                    const all = Array.from(
                      list.current!.querySelectorAll<HTMLButtonElement>(
                        "button[role=option]:not(:disabled)",
                      ),
                    );
                    const index = all.indexOf(e.currentTarget);
                    const next = all[index + (e.key === "ArrowDown" ? 1 : -1)];
                    if (next) next.focus();
                    else if (e.key === "ArrowUp") search.current?.focus();
                  }
                }}
              >
                <span className="order-choice-content">
                  <span className="order-choice-line">
                    {!hideId && (row.displayId ?? row.id) && <><span className="order-choice-id">{row.displayId ?? row.id}</span><span className="order-choice-separator" aria-hidden="true">-</span></>}
                    <strong>{row.name.startsWith(`${row.id} · `) ? row.name.slice(row.id.length + 3) : row.name}</strong>
                  </span>
                  {row.tradeName && <small className="order-choice-trade-name">{customerIdentity ? 'Nome fantasia: ' : ''}{row.tradeName}</small>}
                  {customerIdentity && [row.city,row.uf].filter(Boolean).length>0 && <small>{[row.city,row.uf].filter(Boolean).join(' / ')}</small>}
                {customerIdentity && row.document && <small>{row.document.replace(/\D/g,'').length === 14 ? 'CNPJ' : 'CPF / CNPJ'}: {row.document.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5')}</small>}
                  {row.detail && row.detail !== row.id && row.detail !== `ID ${row.id}` && (
                    <small>{customerIdentity && row.document ? row.detail.split(" · ").filter(part=>part!==row.document).join(" · ") : row.detail.startsWith(`ID ${row.id} · `) ? row.detail.slice(`ID ${row.id} · `.length) : row.detail}</small>
                  )}
                </span>
                {row.id === value && <Check size={16} />}
              </button>
              {(editEquipment||renderOptionActions)&&<div className="order-choice-actions">
                {editEquipment&&/^\d+$/.test(row.id)&&<button type="button" className="equipment-edit-trigger" aria-label={'Editar equipamento '+row.id} title="Editar equipamento" disabled={disabled||row.disabled} onMouseDown={e=>e.preventDefault()} onClick={e=>{e.preventDefault();e.stopPropagation();setEditingEquipment(row);setOpen(false);}}><Pencil size={16}/></button>}
                {renderOptionActions?.(row)}
              </div>}
              </div>
            ))}
          </div>
          {busy && <p role="status">Carregando…</p>}
          {error && <ActionNotice type="error" onClose={()=>setError('')}>{error}</ActionNotice>}
          {!busy && !error && !rows.length && (
            <p role="status">Nenhum registro encontrado.</p>
          )}
          {more && !busy && !error && (
            <button
              className="order-search-more"
              type="button"
              onClick={() => setPage((p) => p + 1)}
            >
              Carregar mais
            </button>
          )}
        </div>
      )}
    </div>
  );
}
