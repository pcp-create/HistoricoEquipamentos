"use client";
import ActionNotice from "./action-notice";
import OrderTypeEquipmentSelect from "./order-type-equipment-select";
import { FlowAreaSelect, FlowDeadlineInput } from "./schedule-flow-responsibilities";
import { matchesSearch } from "@/lib/filters";

import { useEffect, useState, useRef } from "react";
import {
  Database,
  RefreshCw,
  ChevronRight,
  ArrowLeft,
  CheckCircle2,
  XCircle,
  Pencil,
} from "lucide-react";
import Link from "next/link";
import ModuleHeaderActions from "./module-header-actions";
import SiteHeader from "./site-header";
import type { OrderType } from "@/lib/order-type-model";
import "./registries.css";
import ServiceOrderRegistryEditor from "./service-order-registry-editor";
type Row = OrderType & {
  collected_at: string;
  flowArea?: string;
  deadline?: {limit_minutes:number|null;clock:string;version:number}|null;
  creates_maintenance_plan?: boolean;
  maintenance_interval_hours?: number | string | null;
  warranty_id?: number;
  warranty_description?: string;
};
const registries = [
  {
    id: "order-types",
    title: "Tipo Ordens de Serviço",
    updated: "tipos de OS",
  },
  {
    id: "quote-types",
    title: "Tipos de Orçamento",
    updated: "tipos de orçamento",
  },
  {
    id: "payment-terms",
    title: "Condições de Pagamento",
    updated: "condições",
  },
  {
    id: "order-statuses",
    title: "Situação Ordem de Serviço",
    updated: "situações",
  },
  { id: "flow-statuses", title: "Status Fluxo", updated: "status de fluxo" },
  { id: "freight", title: "Fretes", updated: "fretes" },
  {
    id: "service-types",
    title: "Tipo Atendimento",
    updated: "tipos de atendimento",
  },
  { id: "service-origins", title: "Origem Atendimento", updated: "origens" },
];
const manual = (id: string | null) =>
  id === "service-types" || id === "service-origins" || id === "order-statuses";
export default function Registries() {
  const requestId = useRef(0);
  const [editing, setEditing] = useState<Row | null>(null);
  const [updated, setUpdated] = useState<string | null>(null);
  const [opened, setOpened] = useState<string | null>(null),
    [rows, setRows] = useState<Row[]>([]),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [message, setMessage] = useState(""),
    [search, setSearch] = useState(""),
    [status, setStatus] = useState("all");
  const selected = registries.find((r) => r.id === opened);
  function select(id: string | null) {
    requestId.current++;
    setOpened(id);
    setEditing(null);
    setRows([]);
    setUpdated(null);
    setSearch("");
    setStatus("all");
    setError("");
    setMessage("");
  }
  async function load(refresh = false) {
    if (!selected) return;
    const current = ++requestId.current;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch("/api/registries/" + selected.id, {
        method: refresh ? "POST" : "GET",
        cache: "no-store",
      });
      const data = await response.json();
      if (current !== requestId.current) return;
      if (!response.ok) throw new Error(data.error);
      setRows(data.rows);
      setUpdated(data.lastManualUpdate ?? null);
      if (refresh)
        setMessage(data.count + " " + selected.updated + " atualizados.");
    } catch (e) {
      if (current === requestId.current)
        setError(
          e instanceof Error
            ? e.message
            : "Não foi possível carregar o cadastro.",
        );
    } finally {
      if (current === requestId.current) setBusy(false);
    }
  }
  useEffect(() => {
    if (opened) void load();
  }, [opened]);
  const normalize = (s: string) =>
    s
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase();
  const filtered = rows.filter(
    (r) =>
      matchesSearch(normalize(r.id + " " + r.name), normalize(search)) &&
      (status === "all" || r.active === (status === "active")),
  );
  return (
    <>
      <SiteHeader active="registries" />
      <main className="registry-main">
        <h1>Cadastros</h1>
        <p>
          Listas utilizadas no sistema, integradas ao M8 ou cadastradas
          manualmente.
        </p>
        {!opened ? (
          <div className="registry-grid">
            <Link
              className="registry-card"
              href="/configuracoes/cadastros/sincronismos"
            >
              <Database size={26} />
              <span>
                <strong>Pendências de sincronização M8</strong>
                <small>Corrigir e conferir contatos pendentes</small>
              </span>
              <ChevronRight />
            </Link>
            <Link
              className="registry-card"
              style={{ textDecoration: "none" }}
              href="/configuracoes/cadastros/crm"
            >
              <Database size={26} />
              <span>
                <strong>Tipos de Oportunidades / Tipos de Proposta</strong>
                <small>CRM · Cadastro local e IDs de tipos de OS M8</small>
              </span>
              <ChevronRight />
            </Link>
            <Link
              className="registry-card"
              style={{ textDecoration: "none" }}
              href="/configuracoes/cadastros/tipos-cargo"
            >
              <Database size={26} />
              <span>
                <strong>Tipos de Cargo</strong>
                <small>Contatos de clientes · Descrições e IDs no M8</small>
              </span>
              <ChevronRight />
            </Link>
            {registries.map((registry) => (
              <button
                key={registry.id}
                className="registry-card"
                onClick={() => select(registry.id)}
              >
                <Database size={26} />
                <span>
                  <strong>{registry.title}</strong>
                  <small>
                    {manual(registry.id)
                      ? "Cadastro manual"
                      : "M8 · Atualização manual"}
                  </small>
                </span>
                <ChevronRight />
              </button>
            ))}
            <Link
              className="registry-card"
              style={{ textDecoration: "none" }}
              href="/configuracoes/cadastros/divisao-comercial"
            >
              <Database size={26} />
              <span>
                <strong>Divisão Comercial</strong>
                <small>
                  Cadastro manual · Cidades, vendedores e orçamentistas
                </small>
              </span>
              <ChevronRight />
            </Link>
          </div>
        ) : (
          <>
            <button className="registry-button" onClick={() => select(null)}>
              <ArrowLeft size={16} /> Todos os cadastros
            </button>
            <section className="registry-panel">
              <header>
                <div>
                  <h2>{selected?.title}</h2>
                  <p>
                    {manual(opened)
                      ? "Cadastro manual · IDs correspondentes ao M8"
                      : "Origem: M8 · Armazenado no sistema · Atualização manual"}
                  </p>
                </div>
                {!manual(opened) && (
                  <ModuleHeaderActions>
                    <button
                      title="Atualizar"
                      className="registry-button primary"
                      disabled={busy}
                      onClick={() => void load(true)}
                    >
                      <RefreshCw size={16} />
                      {busy ? "Carregando…" : "Atualizar do M8"}
                    </button>
                  </ModuleHeaderActions>
                )}
              </header>
              <div className="registry-filters">
                <label>
                  Pesquisar por ID ou nome
                  <input
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Digite o ID ou nome"
                  />
                </label>
                <label>
                  Ativo
                  <select
                    value={status}
                    onChange={(e) => setStatus(e.target.value)}
                  >
                    <option value="all">Todos</option>
                    <option value="active">Sim</option>
                    <option value="inactive">Não</option>
                  </select>
                </label>
              </div>
              {error && (
                <ActionNotice
                  type="error"
                  actions={
                    <>
                      <button
                        className="registry-button"
                        disabled={busy}
                        onClick={() => void load()}
                      >
                        Tentar novamente
                      </button>
                    </>
                  }
                  onClose={() => setError("")}
                >
                  {error}
                </ActionNotice>
              )}
              {message && (
                <ActionNotice type="success" onClose={() => setMessage("")}>
                  {message}
                </ActionNotice>
              )}
              <p className="registry-meta">
                {filtered.length} registro(s) · Última atualização manual:{" "}
                {updated
                  ? new Date(updated).toLocaleString("pt-BR", {
                      timeZone: "America/Sao_Paulo",
                    })
                  : "ainda não realizada"}
              </p>
              {opened === "flow-statuses" && <p>Prazo contado desde a entrada no fluxo. Dias úteis consideram segunda a sexta, 24 horas por dia, sem feriados. Deixe vazio para não monitorar. Para OSs anteriores à ativação deste controle, a contagem começa na ativação, pois a data histórica de entrada não está disponível.</p>}
              <div className="registry-table">
                <table>
                  <thead>
                    <tr>
                      <th>ID</th>
                      <th>Nome</th>
                      <th>Ativo</th>
                      {opened === "flow-statuses" && (
                        <><th>Responsável Status Fluxo</th><th>Prazo da etapa</th></>
                      )}
                      {opened === "order-types" && (
                        <>
                          <th>Buscar equipamento por cliente</th>
                          <th>Exige equipamento?</th>
                        </>
                      )}
                      {opened === "service-types" && (
                        <>
                          <th>Cria plano de manutenção?</th>
                          <th>Intervalo em horas</th>
                          <th>ID Prazo Garantia</th>
                          <th>Prazo Garantia</th>
                          <th>Ações</th>
                        </>
                      )}
                    </tr>
                  </thead>
                  <tbody>
                    {filtered.map((r) => (
                      <tr key={r.id}>
                        <td>{r.id}</td>
                        <td>{r.name}</td>
                        <td>
                          <span
                            className={
                              r.active ? "registry-active" : "registry-inactive"
                            }
                          >
                            {r.active ? (
                              <CheckCircle2 size={16} />
                            ) : (
                              <XCircle size={16} />
                            )}{" "}
                            {r.active ? "Sim" : "Não"}
                          </span>
                        </td>
                        {opened === "flow-statuses" && (
                          <><td>
                            <FlowAreaSelect
                              id={r.id}
                              name={r.name}
                              area={r.flowArea || "Outro"}
                            />
                          </td><td><FlowDeadlineInput id={String(r.id)} name={r.name} deadline={r.deadline}/></td></>
                        )}
                        {opened === "order-types" && (
                          <>
                            <td>
                              {r.customer_equipment_only == null
                                ? "Atualize do M8"
                                : r.customer_equipment_only
                                  ? "Sim"
                                  : "Não"}
                            </td>
                            <td>
                              <OrderTypeEquipmentSelect
                                id={r.id}
                                name={r.name}
                                required={
                                  r.equipment_required ?? String(r.id) !== "6"
                                }
                                disabled={busy}
                                onSaved={(value) =>
                                  setRows((previous) =>
                                    previous.map((row) =>
                                      row.id === r.id
                                        ? { ...row, equipment_required: value }
                                        : row,
                                    ),
                                  )
                                }
                              />
                            </td>
                          </>
                        )}
                        {opened === "service-types" && (
                          <>
                            <td>
                              {r.creates_maintenance_plan ? "Sim" : "Não"}
                            </td>
                            <td>
                              {r.maintenance_interval_hours == null
                                ? "—"
                                : Number(
                                    r.maintenance_interval_hours,
                                  ).toLocaleString("pt-BR")}
                            </td>
                            <td>{r.warranty_id}</td>
                            <td>{r.warranty_description}</td>
                            <td>
                              <button
                                type="button"
                                className="registry-button"
                                onClick={() => setEditing({ ...r })}
                                aria-label={`Editar ${r.name}`}
                              >
                                <Pencil size={16} /> Editar
                              </button>
                            </td>
                          </>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {!busy && !filtered.length && (
                <p>
                  {rows.length
                    ? "Nenhum tipo corresponde aos filtros."
                    : "Nenhum tipo cadastrado. Cadastre abaixo ou atualize do M8 para importar."}
                </p>
              )}
              {manual(opened) && (
                <ServiceOrderRegistryEditor
                  key={opened}
                  kind={opened!}
                  rows={rows}
                  editing={editing}
                  onSaved={() => {
                    setEditing(null);
                    void load();
                  }}
                />
              )}
            </section>
          </>
        )}
      </main>
    </>
  );
}
