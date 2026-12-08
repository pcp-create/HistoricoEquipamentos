"use client";
import { useEffect, useState, useRef } from "react";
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
function Activity({ data, selected, onSelect, disabled }: { data: CrmAnalytics; selected: string; onSelect: (day: string) => void; disabled: boolean }) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const rows = data.daily.map(row => ({...row, key: row.day, label: date(row.day)}));
  const max = Math.max(1, ...rows.flatMap(r => [r.opportunities, r.proposals]));
  const active = rows.find(r => r.key === selected);
  useEffect(() => {
    const container = scrollRef.current;
    if (container) container.scrollLeft = container.scrollWidth;
  }, [data.range.start, data.range.end]);
  return (
    <>
      <div className="crm-insight-legend">
        <span>
          <i />
          Oportunidades criadas
        </span>
        <span>
          <i />
          Propostas criadas
        </span>
      </div>
      <p className="crm-insight-caption">
        Volume diário · selecione um dia para filtrar os indicadores. Clique novamente para remover a seleção.
      </p>
      <div
        ref={scrollRef}
        className="crm-insight-activity"
        role="group"
        aria-label="Evolução dos registros criados"
      >
        {rows.map((r) => (
          <button
            key={r.key}
            type="button"
            aria-pressed={active?.key === r.key}
            aria-label={`${r.label}: ${r.opportunities} oportunidades e ${r.proposals} propostas`}
            title={`${r.label}: ${r.opportunities} oportunidades · ${r.proposals} propostas`}
            disabled={disabled}
            onClick={() => onSelect(selected === r.key ? "" : r.key)}
          >
            <span className="crm-insight-columns">
              <i style={{ height: `${(r.opportunities / max) * 100}%` }}>
                <b className="crm-insight-data-label">{r.opportunities || ""}</b>
              </i>
              <i style={{ height: `${(r.proposals / max) * 100}%` }}>
                <b className="crm-insight-data-label">
                  {r.proposals || ""}
                </b>
              </i>
            </span>
            <small>
              {r.label.slice(0, 5)}
            </small>
          </button>
        ))}
      </div>
      <p className="crm-insight-selection" role="status">
        {active
          ? `${active.label}: ${count(active.opportunities)} oportunidades e ${count(active.proposals)} propostas.`
          : `${count(data.summary.opportunities)} oportunidades e ${count(data.summary.proposals)} propostas criadas no período.`}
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
    [day, setDay] = useState(""),
    [seller, setSeller] = useState(""),
    [type, setType] = useState({ id: "", label: "" }),
    [status, setStatus] = useState({ id: "", label: "" }),
    [opportunityCreator, setOpportunityCreator] = useState({ id: "", label: "" }),
    [creator, setCreator] = useState({ id: "", label: "" }),
    [data, setData] = useState<CrmAnalytics | null>(null),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(""),
    [retry, setRetry] = useState(0);
  const creatorRefreshAttempted = useRef(false);
  useEffect(() => {
    // Fast Refresh can preserve a response fetched before the creator chart existed.
    if (data && (!Array.isArray(data.byCreator) || !Array.isArray(data.byOpportunityCreator) || !Array.isArray(data.proposals)) && !creatorRefreshAttempted.current) {
      creatorRefreshAttempted.current = true;
      setRetry(value => value + 1);
    }
  }, [data]);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    crmApi(
      `?analytics=1&days=${days}&seller=${encodeURIComponent(seller)}&analyticsType=${encodeURIComponent(type.id)}&analyticsStatus=${encodeURIComponent(status.id)}&analyticsDay=${encodeURIComponent(day)}&analyticsCreator=${encodeURIComponent(creator.id)}&analyticsOpportunityCreator=${encodeURIComponent(opportunityCreator.id)}`,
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
  }, [days, day, seller, type.id, status.id, creator.id, opportunityCreator.id, retry, revision]);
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
            onChange={(e) => {setDays(e.target.value);setDay("");}}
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
        {(opportunityCreator.id || creator.id || day || seller || type.id || status.id || days !== "30") && (
          <button
            type="button"
            className="button"
            onClick={() => {
              setSeller("");
              setCreator({id:"",label:""});
              setOpportunityCreator({id:"",label:""});
              setDays("30");
              setDay("");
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
        {opportunityCreator.id && <button type="button" onClick={()=>setOpportunityCreator({id:"",label:""})}>Criador da oportunidade: {opportunityCreator.label} ×</button>}
        {creator.id && <button type="button" onClick={()=>setCreator({id:"",label:""})}>Criador: {creator.label} ×</button>}
        {day && <button type="button" onClick={()=>setDay("")}>Data: {date(day)} ×</button>}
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
              {date(data.range.end)}{day ? ` · Dia selecionado: ${date(day)}` : ""} · situação atual · horário de Brasília.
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
                <h3>Entrada de oportunidades e propostas</h3>
                <Activity data={data} selected={day} onSelect={setDay} disabled={loading} />
              </article>
            <section id="crm-delays" className="crm-insight-delays crm-insight-wide">
              <header>
                <div>
                  <h3>
                    <Clock3 size={20} />
                    Propostas em atraso agora
                  </h3>
                  <p>
                    Todo o histórico, ou o dia selecionado, respeitando os filtros de criador, vendedor, tipo e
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
              <article className="crm-insight-card crm-insight-people">
                <h3>Oportunidades por criador</h3>
                <p>Usuário que criou a oportunidade no período.</p>
                {Array.isArray(data.byOpportunityCreator) ? <Bars disabled={loading} selected={opportunityCreator.id}
                  onSelect={(id,label)=>setOpportunityCreator(opportunityCreator.id===id?{id:"",label:""}:{id,label})}
                  rows={data.byOpportunityCreator.map(c=>({id:c.id,label:c.name,value:c.count,note:c.count===1?"1 oportunidade":c.count+" oportunidades"}))}/> : <div role="status"><p>Atualize os indicadores para carregar as oportunidades por criador.</p><button type="button" className="button" disabled={loading} onClick={()=>setRetry(value=>value+1)}>Recarregar oportunidades por criador</button></div>}
              </article>
              <article className="crm-insight-card crm-insight-people">
                <h3>Propostas por criador</h3>
                <p>Usuário que criou a proposta. Exclui propostas canceladas.</p>
                {Array.isArray(data.byCreator) ? <Bars disabled={loading} selected={creator.id}
                  onSelect={(id,label)=>setCreator(creator.id===id?{id:"",label:""}:{id,label})}
                  rows={data.byCreator.map(c=>({id:c.id,label:c.name,value:c.count,note:money(c.value/100)+" em propostas"}))}/> : <div role="status"><p>Atualize os indicadores para carregar as propostas por criador.</p><button type="button" className="button" disabled={loading} onClick={()=>setRetry(value=>value+1)}>Recarregar gráfico por criador</button></div>}
              </article>
              <article className="crm-insight-card crm-insight-people">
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
            </div>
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
            <section className="crm-insight-card crm-insight-proposals" aria-label="Lista de propostas">
              <h3>Propostas do período <small>{count(data.proposals?.length ?? data.summary.proposals)} registros</small></h3>
              <p>Lista completa conforme o período e os filtros selecionados. Clique para abrir a proposta.</p>
              {Array.isArray(data.proposals) ? data.proposals.length ? (
                <ul className="crm-insight-proposal-list">
                  {data.proposals.map(p=>(
                    <li key={p.id}>
                      <a href={`/crm/propostas/${p.id}`}>
                        <span className="crm-insight-proposal-title"><strong>{p.number}</strong><span>{p.title || "Sem título"}</span></span>
                        <span className="crm-insight-proposal-meta">{date(p.day)} · {p.seller} · {crmStatus(p.status)}</span>
                        <strong className="crm-insight-proposal-value">{money(p.value)}</strong>
                      </a>
                    </li>
                  ))}
                </ul>
              ) : <p className="crm-insight-empty">Nenhuma proposta para os filtros selecionados.</p> : <button type="button" className="button" disabled={loading} onClick={()=>setRetry(value=>value+1)}>Carregar lista de propostas</button>}
            </section>
            <details className="crm-insight-method">
              <summary>Como os indicadores são calculados</summary>
              <p>
                Os filtros dos gráficos são combinados. Ao selecionar uma
                situação de proposta, os indicadores de oportunidades consideram
                apenas aquelas com ao menos uma proposta nessa situação, sem
                duplicá-las. O período continua sendo a data de criação de cada
                registro. Os atrasos consideram todo o histórico quando nenhum dia está selecionado.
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
                Vendedor e criador são informações independentes.
              </p>
              <p>
                Os atrasos respeitam o dia de criação selecionado e incluem somente etapas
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
