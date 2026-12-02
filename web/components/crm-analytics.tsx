"use client";
import { useEffect, useState } from "react";
import {
  BarChart3,
  RefreshCw,
  TrendingUp,
  Target,
  FileText,
  Clock3,
  Wallet,
} from "lucide-react";
import type { CrmAnalytics } from "@/lib/crm/analytics-model";
import { crmApi, crmStatus } from "./crm-api";
import "./crm-analytics.css";
const money = (value: number | null) =>
  value === null
    ? "—"
    : value.toLocaleString("pt-BR", {
        style: "currency",
        currency: "BRL",
        maximumFractionDigits: 2,
      });
const count = (value: number) => value.toLocaleString("pt-BR");
const percent = (value: number | null) =>
  value === null
    ? "—"
    : value.toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + "%";
const date = (value: string) =>
  new Date(value.length > 10 ? value : value + "T12:00:00Z").toLocaleDateString(
    "pt-BR",
    {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      timeZone: "America/Sao_Paulo",
    },
  );
function Bars({
  rows,
  moneyValues = false,
  percentage = false,
  onSelect,
  selected,
  disabled,
}: {
  rows: { id?: string; label: string; value: number | null; note?: string }[];
  onSelect?: (id: string, label: string) => void;
  selected?: string;
  disabled?: boolean;
  moneyValues?: boolean;
  percentage?: boolean;
}) {
  const max = percentage ? 100 : Math.max(1, ...rows.map((r) => r.value || 0));
  return rows.length ? (
    <ul className="crm-insight-bars">
      {rows.map((row, index) => (
        <li key={row.id || row.label + index}>
          <button
            className="crm-insight-bar-button"
            type="button"
            disabled={disabled || !onSelect}
            aria-pressed={!!selected && selected === row.id}
            aria-label={`Filtrar por ${row.label}`}
            onClick={() => onSelect?.(row.id!, row.label)}
          >
            <div>
              <span>{row.label}</span>
              <strong>
                {moneyValues
                  ? money(row.value)
                  : percentage
                    ? percent(row.value)
                    : row.value === null
                      ? "—"
                      : count(row.value)}
              </strong>
            </div>
            <div className="crm-insight-track" aria-hidden="true">
              <span
                style={{
                  width: `${Math.min(100, ((row.value || 0) / max) * 100)}%`,
                }}
              />
            </div>
            {row.note && <small>{row.note}</small>}
          </button>
        </li>
      ))}
    </ul>
  ) : (
    <p className="crm-insight-empty">
      Nenhum registro para os filtros selecionados.
    </p>
  );
}
function Activity({ data }: { data: CrmAnalytics }) {
  const [selected, setSelected] = useState<string>("");
  const monthly = data.daily.length > 90,
    weekly = data.daily.length > 31 && !monthly;
  const bins = new Map<
    string,
    { key: string; label: string; proposals: number; opportunities: number }
  >();
  data.daily.forEach((row, index) => {
    const key = monthly
      ? row.day.slice(0, 7)
      : weekly
        ? data.daily[Math.floor(index / 7) * 7].day
        : row.day;
    const b = bins.get(key) || {
      key,
      label: monthly ? key.slice(5) + "/" + key.slice(0, 4) : date(key),
      proposals: 0,
      opportunities: 0,
    };
    b.proposals += row.proposals;
    b.opportunities += row.opportunities;
    bins.set(key, b);
  });
  const rows = [...bins.values()],
    max = Math.max(1, ...rows.flatMap((r) => [r.proposals, r.opportunities])),
    active = rows.find((r) => r.key === selected);
  return (
    <>
      <div className="crm-insight-legend">
        <span>
          <i />
          Propostas criadas
        </span>
        <span>
          <i />
          Oportunidades criadas
        </span>
      </div>
      <p className="crm-insight-caption">
        {monthly
          ? "Agrupamento mensal"
          : weekly
            ? "Agrupamento a cada 7 dias"
            : "Volume diário"}{" "}
        · selecione uma coluna para consultar os números.
      </p>
      <div
        className="crm-insight-activity"
        role="group"
        aria-label="Evolução dos registros criados"
      >
        {rows.map((r, index) => (
          <button
            key={r.key}
            type="button"
            aria-pressed={active?.key === r.key}
            aria-label={`${r.label}: ${r.proposals} propostas e ${r.opportunities} oportunidades`}
            title={`${r.label}: ${r.proposals} propostas · ${r.opportunities} oportunidades`}
            onClick={() => setSelected(r.key)}
          >
            <span className="crm-insight-columns">
              <i style={{ height: `${(r.proposals / max) * 100}%` }}>
                <b className="crm-insight-data-label">{r.proposals || ""}</b>
              </i>
              <i style={{ height: `${(r.opportunities / max) * 100}%` }}>
                <b className="crm-insight-data-label">
                  {r.opportunities || ""}
                </b>
              </i>
            </span>
            <small>
              {index % Math.ceil(rows.length / 8) === 0
                ? r.label.slice(0, 5)
                : "\u00a0"}
            </small>
          </button>
        ))}
      </div>
      <p className="crm-insight-selection" role="status">
        {active
          ? `${active.label}${weekly ? " · intervalo de até 7 dias" : ""}: ${count(active.proposals)} propostas e ${count(active.opportunities)} oportunidades.`
          : `${count(data.summary.proposals)} propostas e ${count(data.summary.opportunities)} oportunidades criadas no período.`}
      </p>
    </>
  );
}
export default function CrmAnalyticsPanel({
  revision = 0,
}: {
  revision?: number;
}) {
  const [days, setDays] = useState("30"),
    [seller, setSeller] = useState(""),
    [estimator, setEstimator] = useState(""),
    [type, setType] = useState({ id: "", label: "" }),
    [status, setStatus] = useState({ id: "", label: "" }),
    [data, setData] = useState<CrmAnalytics | null>(null),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(""),
    [retry, setRetry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    crmApi(
      `?analytics=1&days=${days}&seller=${encodeURIComponent(seller)}&estimator=${encodeURIComponent(estimator)}&analyticsType=${encodeURIComponent(type.id)}&analyticsStatus=${encodeURIComponent(status.id)}`,
      undefined,
      controller.signal,
    )
      .then((result) => {
        if (!controller.signal.aborted) setData(result);
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(e.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [days, seller, estimator, type.id, status.id, retry, revision]);
  return (
    <section
      className="crm-insights"
      aria-label="Indicadores de gestão do CRM"
      aria-busy={loading}
    >
      <header className="crm-insight-heading">
        <div>
          <span className="crm-insight-eyebrow">
            <BarChart3 size={16} />
            INTELIGÊNCIA COMERCIAL
          </span>
          <h2>O que está acontecendo no CRM?</h2>
          <p>
            Acompanhe a entrada de negócios, a carteira e o desempenho
            comercial.
          </p>
        </div>
        <button
          type="button"
          className="button"
          disabled={loading}
          onClick={() => setRetry((n) => n + 1)}
          aria-label="Atualizar indicadores"
        >
          <RefreshCw size={17} />
        </button>
      </header>
      <div className="crm-insight-filters">
        <label>
          Período de criação
          <select
            aria-label="Período de criação"
            value={days}
            onChange={(e) => setDays(e.target.value)}
          >
            <option value="30">Últimos 30 dias</option>
            <option value="90">Últimos 90 dias</option>
            <option value="365">Últimos 12 meses (365 dias)</option>
          </select>
        </label>
        <label>
          Vendedor responsável
          <select
            aria-label="Vendedor responsável"
            value={seller}
            onChange={(e) => setSeller(e.target.value)}
          >
            <option value="">Todos os vendedores</option>
            {seller && !data?.sellers.some((s) => s.id === seller) && (
              <option value={seller}>{seller}</option>
            )}
            {data?.sellers.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
        <label>Orçamentista
          <select aria-label="Orçamentista" value={estimator} onChange={e=>setEstimator(e.target.value)}>
            <option value="">Todos os orçamentistas</option>
            {data?.estimators?.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </label>
        {(seller || estimator || type.id || status.id || days !== "30") && (
          <button
            type="button"
            className="button"
            onClick={() => {
              setSeller("");
              setEstimator("");
              setDays("30");
              setType({ id: "", label: "" });
              setStatus({ id: "", label: "" });
            }}
          >
            Limpar filtros
          </button>
        )}
        <span>
          Filtros aplicados aos gráficos abaixo. O resumo acima considera todo o
          histórico.
        </span>
      </div>
      <div className="crm-insight-crossfilters">
        <span>
          Clique em uma barra para cruzar os gráficos. Clique novamente para
          remover a seleção.
        </span>
        {estimator && <button type="button" onClick={()=>setEstimator("")}>Orçamentista: {data?.estimators?.find(s=>s.id===estimator)?.name||estimator} ×</button>}
        {seller && (
          <button type="button" onClick={() => setSeller("")}>
            Vendedor:{" "}
            {data?.sellers.find((s) => s.id === seller)?.name || seller} ×
          </button>
        )}
        {type.id && (
          <button type="button" onClick={() => setType({ id: "", label: "" })}>
            Tipo: {type.label} ×
          </button>
        )}
        {status.id && (
          <button
            type="button"
            onClick={() => setStatus({ id: "", label: "" })}
          >
            Situação: {status.label} ×
          </button>
        )}
      </div>
      {loading && data && (
        <p role="status">Atualizando gráficos com os filtros selecionados…</p>
      )}
      <nav className="crm-insight-nav" aria-label="Seções dos indicadores">
        <a href="#crm-volume">Volume e situação</a>
        <a href="#crm-performance">Desempenho</a>
        <a href="#crm-delays">Atenção aos atrasos</a>
      </nav>
      {loading && !data ? (
        <p className="crm-insight-loading" role="status">
          Carregando indicadores…
        </p>
      ) : error ? (
        <div className="crm-insight-error" role="alert">
          <p>{error}</p>
          <button
            type="button"
            className="button"
            onClick={() => setRetry((n) => n + 1)}
          >
            Tentar novamente
          </button>
        </div>
      ) : (
        data && (
          <>
            <p className="crm-insight-caption">
              Registros criados de {date(data.range.start)} a{" "}
              {date(data.range.end)} · situação atual · horário de Brasília.
            </p>
            <div className="crm-insight-kpis">
              {[
                {
                  label: "Propostas criadas",
                  value: count(data.summary.proposals),
                  note: "Inclui as canceladas",
                  Icon: FileText,
                },
                {
                  label: "Oportunidades criadas",
                  value: count(data.summary.opportunities),
                  note: "Cada oportunidade uma vez",
                  Icon: Target,
                },
                {
                  label: "Ticket médio de propostas",
                  value: money(data.summary.ticket),
                  note: "Exclui propostas canceladas",
                  Icon: Wallet,
                },
                {
                  label: "Conversão de oportunidades",
                  value: percent(data.summary.conversion),
                  note: `${count(data.summary.converted)} com OS criada`,
                  Icon: TrendingUp,
                },
              ].map((k) => (
                <article key={k.label}>
                  <k.Icon size={19} />
                  <span>{k.label}</span>
                  <strong>{k.value}</strong>
                  <small>{k.note}</small>
                </article>
              ))}
            </div>
            <div id="crm-volume" className="crm-insight-grid">
              <article className="crm-insight-card crm-insight-wide">
                <h3>Entrada de propostas e oportunidades</h3>
                <Activity data={data} />
              </article>
              <article className="crm-insight-card">
                <h3>Situação das propostas</h3>
                <p>
                  Etapa atual das propostas criadas no período, incluindo
                  canceladas.
                </p>
                <Bars
                  disabled={loading}
                  selected={status.id}
                  onSelect={(id, label) =>
                    setStatus(
                      status.id === id ? { id: "", label: "" } : { id, label },
                    )
                  }
                  rows={data.statuses.map((s) => ({
                    id: s.name,
                    label: crmStatus(s.name),
                    value: s.value,
                  }))}
                />
              </article>
              <article className="crm-insight-card">
                <h3>Propostas por vendedor</h3>
                <p>
                  Vendedor cadastrado na proposta. Exclui propostas canceladas.
                </p>
                <Bars
                  disabled={loading}
                  selected={seller}
                  onSelect={(id) => setSeller(seller === id ? "" : id)}
                  rows={data.bySeller.map((s) => ({
                    id: s.id,
                    label: s.name,
                    value: s.count,
                    note: money(s.value / 100) + " em propostas",
                  }))}
                />
              </article>
            </div>
            <article className="crm-insight-card">
              <h3>Propostas por orçamentista</h3>
              <p>Responsável pela elaboração cadastrado na proposta. Exclui propostas canceladas. Registros antigos sem atribuição aparecem como “Não informado”.</p>
              <Bars disabled={loading} selected={estimator} onSelect={id=>setEstimator(estimator===id?"":id)} rows={(data.byEstimator||[]).map(s=>({id:s.id,label:s.name,value:s.count,note:money(s.value/100)+" em propostas"}))}/>
            </article>
            <div id="crm-performance" className="crm-insight-grid">
              <article className="crm-insight-card">
                <h3>Ticket médio por tipo de oportunidade</h3>
                <p>
                  Valor total ÷ propostas não canceladas criadas no período.
                </p>
                <Bars
                  moneyValues
                  disabled={loading}
                  selected={type.id}
                  onSelect={(id, label) =>
                    setType(
                      type.id === id ? { id: "", label: "" } : { id, label },
                    )
                  }
                  rows={data.types.map((t) => ({
                    id: t.id,
                    label: t.name,
                    value: t.ticket,
                    note: `${count(t.proposals)} propostas na média`,
                  }))}
                />
              </article>
              <article className="crm-insight-card">
                <h3>Conversão por tipo de oportunidade</h3>
                <p>
                  Oportunidades criadas no período que já geraram ao menos uma
                  OS.
                </p>
                <Bars
                  percentage
                  disabled={loading}
                  selected={type.id}
                  onSelect={(id, label) =>
                    setType(
                      type.id === id ? { id: "", label: "" } : { id, label },
                    )
                  }
                  rows={data.types.map((t) => ({
                    id: t.id,
                    label: t.name,
                    value: t.conversion,
                    note: `${count(t.converted)} convertidas de ${count(t.opportunities)} oportunidades`,
                  }))}
                />
                <small className="crm-insight-caption">
                  Oportunidades recentes ainda podem estar em negociação. Sem
                  oportunidades, a taxa aparece como “—”.
                </small>
              </article>
            </div>
            <section id="crm-delays" className="crm-insight-delays">
              <header>
                <div>
                  <h3>
                    <Clock3 size={20} />
                    Propostas em atraso agora
                  </h3>
                  <p>
                    Todo o histórico, respeitando os filtros de vendedor, orçamentista, tipo e
                    situação. Considera o prazo da etapa configurado no CRM, não
                    a validade da proposta.
                  </p>
                </div>
                <strong>{count(data.summary.overdue)}</strong>
              </header>
              <div className="crm-insight-grid">
                <article className="crm-insight-card">
                  <h3>Atrasos por etapa</h3>
                  {data.summary.overdue ? (
                    <Bars
                      disabled={loading}
                      selected={status.id}
                      onSelect={(id, label) =>
                        setStatus(
                          status.id === id
                            ? { id: "", label: "" }
                            : { id, label },
                        )
                      }
                      rows={data.overdueStages.map((s) => ({
                        id: s.name,
                        label: crmStatus(s.name),
                        value: s.value,
                      }))}
                    />
                  ) : (
                    <p className="crm-insight-empty">
                      Nenhuma proposta ultrapassou o prazo configurado.
                    </p>
                  )}
                </article>
                <article className="crm-insight-card">
                  <h3>Priorize o acompanhamento</h3>
                  <p>
                    Até 10 propostas atrasadas, com entrada mais antiga na
                    etapa.
                  </p>
                  <ul className="crm-insight-overdue">
                    {data.overdue.map((p) => (
                      <li key={p.id}>
                        <a href={`/crm/propostas/${p.id}`}>
                          <strong>
                            Proposta {p.number} · {p.title}
                          </strong>
                          <span>
                            {crmStatus(p.status)} · {p.seller}
                          </span>
                          <small>Na etapa desde {date(p.since)}</small>
                        </a>
                      </li>
                    ))}
                  </ul>
                  {!data.overdue.length && (
                    <p className="crm-insight-empty">
                      Nenhum acompanhamento pendente por atraso.
                    </p>
                  )}
                </article>
              </div>
            </section>
            <details className="crm-insight-method">
              <summary>Como os indicadores são calculados</summary>
              <p>
                Os filtros dos gráficos são combinados. Ao selecionar uma
                situação de proposta, os indicadores de oportunidades consideram
                apenas aquelas com ao menos uma proposta nessa situação, sem
                duplicá-las. O período continua sendo a data de criação de cada
                registro. Os atrasos consideram todo o histórico.
              </p>
              <p>
                O período considera a data de criação de cada proposta ou
                oportunidade, em Brasília, e mostra sua situação atual. Não
                representa um histórico diário do saldo em aberto. O gráfico de
                volume inclui canceladas; o ticket médio e a distribuição por
                vendedor não incluem canceladas. Propostas alternativas são
                contadas individualmente no ticket.
              </p>
              <p>
                A conversão divide as oportunidades com OS criada pelo total de
                oportunidades da mesma seleção, sem duplicar oportunidades com
                várias propostas ou OSs. As propostas usam seu vendedor cadastrado;
                quando ainda não definido, usam o vendedor explícito da oportunidade.
                Orçamentista e criador são informações independentes. O filtro de
                orçamentista seleciona oportunidades com propostas atribuídas a ele.
              </p>
              <p>
                Os atrasos incluem propostas de qualquer data, somente em etapas
                monitoradas e oportunidades abertas. Seguem os limites por
                tipo/etapa já utilizados pelo CRM: dias úteis, exceto
                negociação, que usa tempo corrido. Etapas sem prazo configurado
                não são classificadas como atrasadas.
              </p>
            </details>
            <p className="crm-insight-caption">
              Atualizado em{" "}
              {new Date(data.updatedAt).toLocaleString("pt-BR", {
                timeZone: "America/Sao_Paulo",
              })}{" "}
              · Brasília
            </p>
          </>
        )
      )}
    </section>
  );
}
