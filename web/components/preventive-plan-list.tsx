"use client";
import { useEffect, useMemo, useState } from "react";
import { Save, Undo2, RefreshCw } from "lucide-react";
import { tableFilterValues } from "@/lib/table-filter-values";
import SheetFillCell from "./sheet-fill-cell";
import TerritoryColumnFilter from "./territory-column-filter";
import ActionNotice from "./action-notice";
import "./territory-sheet.css";
const columns = [
  ["equipment_name", "Equipamento"],
  ["customer", "Cliente atribuído"],
  ["ownership", "Classificação"],
  ["operationMode", "Cálculo automático de horas por dia"],
  ["hoursDay", "Horas de operação por dia"],
  ["meter", "Última leitura real do horímetro"],
  ["meterDate", "Data da leitura"],
  ["name", "Serviço / nome do plano"],
  ["m8Identifier", "Identificador M8 / tipo de atendimento"],
  ["hours", "Intervalo em horas"],
  ["months", "Intervalo em meses"],
  ["lastDate", "Data da última intervenção"],
  [
    "lastMeter",
    "Horímetro na última intervenção (0 sem data = nunca realizada)",
  ],
  ["lastOrder", "Última OS vinculada (opcional)"],
  ["archived", "Situação"],
] as const;
const operating = [
  "ownership",
  "operationMode",
  "hoursDay",
  "meter",
  "meterDate",
];
const numeric = ["hoursDay", "meter", "hours", "months", "lastMeter"];
const choices: Record<string, { id: string; name: string }[]> = {
  ownership: [
    { id: "unknown", name: "Não informado" },
    { id: "own", name: "Equipamento próprio" },
    { id: "customer", name: "Equipamento do cliente" },
  ],
  operationMode: [
    { id: "automatic", name: "Automático" },
    { id: "manual", name: "Manual" },
  ],
};
type Row = {
  id: string;
  equipment: string;
  equipment_name: string;
  customer: string;
  archived: boolean;
  version: number;
  settings_version: number | null;
  settings: any;
  document: any;
  rental: boolean;
};
const value = (r: Row, k: string) =>
  operating.includes(k)
    ? (r.settings[k] ?? "")
    : k in r
      ? r[k as keyof Row]
      : (r.document[k] ?? "");
const display = (r: Row, k: string) =>
  k === "archived"
    ? r.archived
      ? "Arquivado"
      : "Ativo"
    : (choices[k]?.find((o) => o.id === value(r, k))?.name ??
      String(value(r, k)));
const changed = (a: unknown, b: unknown) =>
  JSON.stringify(a) !== JSON.stringify(b);
const editable = (r: Row, k: string) =>
  !r.archived &&
  !["equipment_name", "customer", "archived"].includes(k) &&
  !(k === "hoursDay" && r.settings.operationMode === "automatic") &&
  !(k === "ownership" && r.rental);
async function request(body?: unknown) {
  const r = await fetch(
    "/api/preventive-plan-list",
    body
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }
      : { cache: "no-store" },
  );
  const b = await r.json();
  if (!r.ok) throw Error(b.error || "Falha ao consultar os planos.");
  return b;
}
export default function PreventivePlanList() {
  const [rows, setRows] = useState<Row[]>([]),
    [draft, setDraft] = useState<Row[]>([]),
    [types, setTypes] = useState<string[]>([]),
    [busy, setBusy] = useState(true),
    [error, setError] = useState(""),
    [message, setMessage] = useState("");
  const [filters, setFilters] = useState<Record<string, string[] | undefined>>(
      {},
    ),
    [sort, setSort] = useState({ key: "equipment_name", direction: 1 }),
    [query, setQuery] = useState(""),
    [column, setColumn] = useState<number | null>(null),
    [limit, setLimit] = useState(100);
  const originals = useMemo(() => new Map(rows.map((r) => [r.id, r])), [rows]);
  const dirty = draft.filter((r) => changed(r, originals.get(r.id)));
  async function load() {
    const b = await request();
    setRows(b.rows);
    setDraft(b.rows);
    setTypes(b.attendanceTypes);
  }
  useEffect(() => {
    void load()
      .catch((e) => setError(e.message))
      .finally(() => setBusy(false));
  }, []);
  useEffect(() => {
    if (!dirty.length) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty.length]);
  const searched = useMemo(
    () =>
      draft.filter(
        (r) =>
          !query ||
          columns.some(([key]) =>
            display(r, key)
              .toLocaleLowerCase()
              .includes(query.toLocaleLowerCase()),
          ),
      ),
    [draft, query],
  );
  const filtered = useMemo(
    () =>
      searched
        .filter((r) =>
          Object.entries(filters).every(
            ([k, v]) => !v || v.includes(display(r, k)),
          ),
        )
        .sort(
          (a, b) =>
            display(a, sort.key).localeCompare(display(b, sort.key), "pt-BR", {
              numeric: true,
            }) * sort.direction,
        ),
    [searched, filters, sort],
  );
  const visible = filtered.slice(0, limit);
  function apply(updates: { id: string; key: string; val: string }[]) {
    setDraft((current) => {
      let next = current;
      for (const { id, key, val } of updates) {
        const row = next.find((r) => r.id === id);
        if (!row || !editable(row, key)) continue;
        const parsed =
          choices[key]?.find(
            (o) =>
              o.name.toLocaleLowerCase() === val.toLocaleLowerCase() ||
              o.id === val,
          )?.id ?? val;
        const v =
          numeric.includes(key) && parsed !== ""
            ? parsed.replace(",", ".")
            : parsed;
        next = next.map((r) =>
          operating.includes(key) && r.equipment === row.equipment
            ? {
                ...r,
                settings: {
                  ...r.settings,
                  [key]: v,
                  ...(key === "operationMode" &&
                  v === "automatic" &&
                  r.settings.automaticOperation
                    ? {
                        manualHoursDay: r.settings.hoursDay,
                        manualDaysYear: r.settings.daysYear,
                        hoursDay: r.settings.automaticOperation.hoursDay,
                        daysYear: 365,
                      }
                    : key === "operationMode" && v === "manual"
                      ? {
                          hoursDay:
                            r.settings.manualHoursDay ?? r.settings.hoursDay,
                          daysYear:
                            r.settings.manualDaysYear ?? r.settings.daysYear,
                        }
                      : {}),
                },
              }
            : r.id === id
              ? { ...r, document: { ...r.document, [key]: v } }
              : r,
        );
      }
      return next;
    });
    setMessage("");
  }
  function paste(text: string, start: number, col: number, whole = false) {
    const lines = text
      .replace(/\r/g, "")
      .replace(/\n$/, "")
      .split("\n")
      .map((l) => l.split("\t"));
    const targets = whole ? filtered : visible;
    const updates: { id: string; key: string; val: string }[] = [];
    for (
      let i = 0;
      i < (whole && lines.length === 1 ? targets.length : lines.length);
      i++
    ) {
      const row = targets[start + i];
      if (!row) break;
      const cells = lines[lines.length === 1 ? 0 : i];
      cells.forEach((val, j) => {
        const key = columns[col + j]?.[0];
        if (key) updates.push({ id: row.id, key, val });
      });
    }
    apply(updates);
  }
  async function save() {
    setBusy(true);
    setError("");
    setMessage("");
    let saved = 0;
    const errors: string[] = [];
    let baseline = rows.map((r) => ({ ...r }));
    const equipments = new Set(dirty.map((r) => r.equipment));
    for (const equipment of equipments) {
      const row = draft.find((r) => r.equipment === equipment)!,
        old = baseline.find((r) => r.equipment === equipment)!;
      if (changed(row.settings, old.settings)) {
        try {
          await request({
            action: "settings",
            equipment,
            version: old.settings_version,
            document: row.settings,
          });
          baseline = baseline.map((r) =>
            r.equipment === equipment
              ? {
                  ...r,
                  settings: row.settings,
                  settings_version: (old.settings_version ?? 0) + 1,
                }
              : r,
          );
          saved++;
        } catch (e) {
          errors.push(`${row.equipment_name}: ${(e as Error).message}`);
        }
      }
    }
    for (const row of dirty) {
      const old = baseline.find((r) => r.id === row.id)!;
      if (!changed(row.document, old.document)) continue;
      try {
        await request({
          action: "plan",
          equipment: row.equipment,
          id: row.id,
          version: old.version,
          document: row.document,
        });
        baseline = baseline.map((r) =>
          r.id === row.id
            ? { ...r, document: row.document, version: old.version + 1 }
            : r,
        );
        saved++;
      } catch (e) {
        errors.push(
          `${row.equipment_name} · ${row.document.name}: ${(e as Error).message}`,
        );
      }
    }
    setRows(baseline);
    setDraft((current) =>
      current.map((r) => ({
        ...r,
        version: baseline.find((b) => b.id === r.id)!.version,
        settings_version: baseline.find((b) => b.id === r.id)!.settings_version,
      })),
    );
    if (!errors.length) {
      try {
        await load();
      } catch (e) {
        errors.push((e as Error).message);
      }
    }
    setMessage(`${saved} registro(s) salvo(s).`);
    setError(errors.join("\n"));
    setBusy(false);
  }
  return (
    <section className="manual-card territory-sheet">
      <h1>Lista de Planos Preventivos</h1>
      <p>
        Uma linha por plano. Os dados de operação são compartilhados por todos
        os planos do equipamento. Equipamento e cliente seguem o cadastro de
        origem. Planos arquivados são exibidos para consulta.
      </p>
      <div className="territory-sheet-toolbar">
        <input
          aria-label="Pesquisar planos"
          placeholder="Pesquisar equipamento, cliente ou plano"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setLimit(100);
          }}
        />
        <button
          disabled={busy || !!dirty.length}
          onClick={() => {
            setBusy(true);
            void load()
              .catch((e) => setError(e.message))
              .finally(() => setBusy(false));
          }}
        >
          <RefreshCw size={16} />
          Atualizar
        </button>
        <button
          disabled={busy || !dirty.length}
          onClick={() => {
            setDraft(rows);
            setError("");
          }}
        >
          <Undo2 size={16} />
          Descartar alterações
        </button>
        <button
          className="territory-save"
          disabled={busy || !dirty.length}
          onClick={() => void save()}
        >
          <Save size={16} />
          Salvar alterações ({dirty.length})
        </button>
      </div>
      <p>
        {busy
          ? "Processando…"
          : `${filtered.length} planos · ${dirty.length} linhas alteradas`}
        . Arraste o canto da célula para preencher as linhas abaixo. Cole
        células do Excel ou use Shift + clique no título para selecionar uma
        coluna.
      </p>
      {error && (
        <ActionNotice type="error" onClose={() => setError("")}>
          {error}
        </ActionNotice>
      )}
      {message && (
        <ActionNotice type="success" onClose={() => setMessage("")}>
          {message}
        </ActionNotice>
      )}
      <div
        className="territory-sheet-scroll"
        onCopy={(e) => {
          if (column === null) return;
          e.preventDefault();
          e.clipboardData.setData(
            "text/plain",
            filtered.map((r) => display(r, columns[column][0])).join("\n"),
          );
        }}
        onPaste={(e) => {
          if (column === null || busy) return;
          e.preventDefault();
          paste(e.clipboardData.getData("text/plain"), 0, column, true);
        }}
      >
        <table>
          <thead>
            <tr>
              {columns.map(([key, label], i) => (
                <th
                  key={key}
                  aria-sort={
                    sort.key === key
                      ? sort.direction === 1
                        ? "ascending"
                        : "descending"
                      : "none"
                  }
                >
                  <div className="territory-column-heading">
                    <button
                      onClick={(e) => setColumn(e.shiftKey ? i : null)}
                      title="Shift + clique para selecionar a coluna"
                    >
                      {label}
                    </button>
                    <TerritoryColumnFilter
                      label={label}
                      onOpen={() => setColumn(null)}
                      onSort={(direction) => setSort({ key, direction })}
                      values={tableFilterValues(
                        searched,
                        key,
                        filters,
                        display,
                      )}
                      selected={filters[key]}
                      onApply={(v) => {
                        setFilters({ ...filters, [key]: v });
                        setLimit(100);
                      }}
                    />
                  </div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {visible.map((r, i) => (
              <tr
                key={r.id}
                className={dirty.includes(r) ? "territory-dirty" : ""}
              >
                {columns.map(([key, label], j) => (
                  <SheetFillCell
                    key={key}
                    rowIndex={i}
                    column={key}
                    editable={!busy && editable(r, key)}
                    onFill={(last) =>
                      apply(
                        visible.slice(i + 1, last + 1).map((target) => ({
                          id: target.id,
                          key,
                          val: String(value(r, key)),
                        })),
                      )
                    }
                  >
                    {editable(r, key) ? (
                      choices[key] || key === "m8Identifier" ? (
                        <select
                          aria-label={`${label} ${r.id}`}
                          disabled={busy}
                          value={value(r, key)}
                          onFocus={() => setColumn(null)}
                          onChange={(e) =>
                            apply([{ id: r.id, key, val: e.target.value }])
                          }
                          onPaste={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            paste(e.clipboardData.getData("text/plain"), i, j);
                          }}
                        >
                          {key === "m8Identifier" ? (
                            <>
                              <option value="">Não vinculado</option>
                              {Array.from(
                                new Set([...types, String(value(r, key))]),
                              )
                                .filter(Boolean)
                                .map((t) => (
                                  <option key={t}>{t}</option>
                                ))}
                            </>
                          ) : (
                            choices[key].map((o) => (
                              <option key={o.id} value={o.id}>
                                {o.name}
                              </option>
                            ))
                          )}
                        </select>
                      ) : (
                        <input
                          aria-label={`${label} ${r.id}`}
                          disabled={busy}
                          type={
                            key === "meterDate" || key === "lastDate"
                              ? "date"
                              : "text"
                          }
                          inputMode={
                            numeric.includes(key) ? "decimal" : undefined
                          }
                          value={value(r, key)}
                          onFocus={() => setColumn(null)}
                          onChange={(e) =>
                            apply([{ id: r.id, key, val: e.target.value }])
                          }
                          onPaste={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            paste(e.clipboardData.getData("text/plain"), i, j);
                          }}
                        />
                      )
                    ) : (
                      <span className="territory-cell-value">
                        {display(r, key) || "—"}
                      </span>
                    )}
                  </SheetFillCell>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!busy && !filtered.length && <p>Nenhum plano encontrado.</p>}
      {visible.length < filtered.length && (
        <button disabled={busy} onClick={() => setLimit((n) => n + 100)}>
          Mostrar mais planos ({visible.length} de {filtered.length})
        </button>
      )}
    </section>
  );
}
