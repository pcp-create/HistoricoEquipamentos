"use client";
import CrmClosingCreate from "./crm-closing-create";
import {closingStages,closingStatus} from "@/lib/crm/closing-model";
import {TaskDrawer} from "./tasks-dashboard";
import CrmAnalyticsPanel from "./crm-analytics";
import { proposalCode } from "@/lib/crm/proposal-code";

import {stageOverdue} from '../lib/crm/stage-limits';
import CrmProposalTiming from "./crm-proposal-timing";
import { useSessionAccess } from "./session-access";
import dynamic from "next/dynamic";
import ModuleHeaderActions from "./module-header-actions";
import ActionNotice from "./action-notice";
import { useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { createPortal } from "react-dom";
import {
  Users,
  UserRound,
  Clock3,
  LoaderCircle,
  FileText,
  ClipboardList,
  TrendingUp,
  Plus,
  RefreshCw,
  X,
  Pencil,
  Target,
  UserPlus,
  Building2,
  ContactRound,
  Save,
  CircleX,
  List,
  Columns3,
  Funnel,
  Settings,
} from "lucide-react";
import SiteHeader from "./site-header";
import CrmEmailSettings from "./crm-email-settings";
import ContactDeleteButton from "./contact-delete-button";
import ContactJobEditor from "./contact-job-editor";
import OrderDetailLink from "./order-detail-link";
import OrderSearchSelect from "./order-search-select";
import { companyName } from "@/lib/company-names";
import { contactJobLabel } from "@/lib/contact-job-label";
import { crmApi, crmStatus, crmMoney, crmDate } from "./crm-api";
import "./crm.css";
const crmTabs = [
  ["overview", "Visão geral"],
  ["leads", "Leads"],
  ["customers", "Clientes"],
  ["contacts", "Contatos"],
  ["opportunities", "Oportunidades"],
  ["proposals", "Propostas"],
  ["closings", "Fechamentos"],
  ["orders", "Pedidos de Venda (OS)"],
];
const LeadDialog = dynamic(() => import("./crm-lead-dialog"), { ssr: false });
const stages: Record<string, string> = {
  prospecting: "Prospecção",
  qualification: "Qualificação",
  proposal: "Proposta",
  negotiation: "Negociação",
  financial: "Aprovação financeira",
  closed: "Encerrada",
};
const day = (value: string) =>
  value ? new Date(value + "T12:00:00").toLocaleDateString("pt-BR") : "—";
export default function Crm() {
  const { visitManager } = useSessionAccess();
  const [overdueOnly,setOverdueOnly] = useState(false);
  const [filterClock,setFilterClock] = useState(Date.now);
  useEffect(()=>{const timer=setInterval(()=>setFilterClock(Date.now()),60000);return()=>clearInterval(timer);},[]);
  const [mineTabs,setMineTabs] = useState<Record<string,boolean>>({});
  const params = useSearchParams(),
    [kind, setKind] = useState(
      crmTabs.some(([key]) => key === params.get("tab"))
        ? params.get("tab")!
        : "overview",
    ),
    [page, setPage] = useState(1),
    [refresh, setRefresh] = useState(0);
  const [tabFilters, setTabFilters] = useState<Record<string,{q:string;search:string;status:string}>>({});
  const {q,search,status} = tabFilters[kind] || {q:"",search:"",status:""};
  function updateFilter(field:"q"|"search"|"status",value:string) {
    setTabFilters(current=>({...current,[kind]:{...(current[kind] || {q:"",search:"",status:""}),[field]:value}}));
  }
  const setQ=(value:string)=>updateFilter("q",value);
  const setSearch=(value:string)=>updateFilter("search",value);
  const setStatus=(value:string)=>updateFilter("status",value);
  useEffect(() => {
    if (q === search) return;
    const timer = window.setTimeout(() => {
      setSearch(q);
      setPage(1);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [kind, q, search]);
  const [creatingClosing,setCreatingClosing]=useState(false);
  const [emailSettings, setEmailSettings] = useState<any>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  useEffect(() => {
    let active = true;
    setEmailSettings(null);setSettingsOpen(false);
    crmApi("?proposalEmailSettings=1"+(kind==='closings'?'&mode=closing':''))
      .then((value) => { if (active) setEmailSettings(value); })
      .catch(() => {});
    return () => { active = false; };
  }, [kind]);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [views, setViews] = useState<Record<string, "list" | "kanban">>({});
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem("crm-view-preferences") || "{}");
      const restored: Record<string, "list" | "kanban"> = {};
      for (const key of ["opportunities", "proposals", "closings"]) {
        if (saved?.[key] === "list" || saved?.[key] === "kanban") restored[key] = saved[key];
      }
      setViews(restored);
    } catch {}
  }, []);
  function selectView(view: "list" | "kanban") {
    const next = {...views, [kind]: view};
    setViews(next);
    setPage(1);
    try { localStorage.setItem("crm-view-preferences", JSON.stringify(next)); } catch {}
  }
  const kanban = ["opportunities", "proposals", "closings"].includes(kind) && views[kind] === "kanban";
  const [rawResult, setResult] = useState<any>(null),
    [overview, setOverview] = useState<any>(null),
    [catalog, setCatalog] = useState<any>(null),
    [error, setError] = useState(""),
    [loading, setLoading] = useState(true),
    [creatingLead, setCreatingLead] = useState(false),
    [opportunity, setOpportunity] = useState<any>(null),
    [contact, setContact] = useState<any>(null);
  const overdue = ["proposals","closings"].includes(kind) && overdueOnly;
  const overdueRows = overdue ? (rawResult?.rows || []).filter((row:any)=>stageOverdue(row,filterClock)) : [];
  const result = overdue && rawResult ? {...rawResult,total:overdueRows.length,rows:kanban?overdueRows:overdueRows.slice((page-1)*30,page*30)} : rawResult;
  const [sortTabs,setSortTabs]=useState<Record<string,{column:string;direction:string}>>({});
  const sorting=sortTabs[kind]||{column:"",direction:"asc"};
  const mine = Boolean(mineTabs[kind]) && ["opportunities","proposals","closings"].includes(kind);
  useEffect(() => {
    if (kind === "overview") { setLoading(false); return; }
    const c = new AbortController();
    setLoading(true);
    setError("");
    crmApi(
      "?" +
        new URLSearchParams({ kind, q: search, status, sort:sorting.column,direction:sorting.direction, mine: mine ? "1" : "0", page: String(kanban || overdue ? 1 : page) }),
      undefined,
      c.signal,
    )
      .then(async (data) => {
        if (kanban || overdue) {
          const rows = [...data.rows];
          for (let next = 2; rows.length < data.total; next++) {
            const batch = await crmApi("?" + new URLSearchParams({kind, q: search, status, sort:sorting.column,direction:sorting.direction, mine: mine ? "1" : "0", page: String(next)}), undefined, c.signal);
            if (!batch.rows.length) break;
            rows.push(...batch.rows);
          }
          data = {...data, rows};
        }
        if (!c.signal.aborted) setResult(data);
      })
      .catch((e) => {
        if (!c.signal.aborted) setError(e.message);
      })
      .finally(() => {
        if (!c.signal.aborted) setLoading(false);
      });
    return () => c.abort();
  }, [kind, search, status, page, refresh, kanban, mine, overdue, sorting.column, sorting.direction]);
  useEffect(() => {
    const c = new AbortController();
    crmApi("?catalogs=1", undefined, c.signal)
      .then(setCatalog)
      .catch((e) => { if (!c.signal.aborted) setError(e.message); });
    return () => c.abort();
  }, [refresh]);
  useEffect(() => {
    if (kind !== "overview") return;
    const c = new AbortController();
    crmApi("?overview=1", undefined, c.signal)
      .then((data) => { if (!c.signal.aborted) setOverview(data); })
      .catch((e) => { if (!c.signal.aborted) setError(e.message); });
    return () => c.abort();
  }, [kind, refresh]);
  const opportunityRequest = useRef(0);
  const linkedOpportunity = params.get("opportunity");
  function closeOpportunity() {
    opportunityRequest.current++;
    setOpportunity(null);
    const url = new URL(window.location.href);
    if (url.searchParams.has("opportunity") || url.searchParams.has("visitOpportunity")) {
      url.searchParams.delete("visitOpportunity");
      url.searchParams.delete("opportunity");
      window.history.replaceState(null, "", url);
    }
  }
  async function open(id: string) {
    const request = ++opportunityRequest.current;
    setError("");
    try {
      const record = await crmApi("?opportunity=" + id);
      if (request === opportunityRequest.current) setOpportunity(record);
    } catch (e) {
      if (request === opportunityRequest.current) setError((e as Error).message);
    }
  }
  useEffect(() => {
    if (!linkedOpportunity) return;
    const url = new URL(window.location.href);
    // Consume the deep link once; tab changes must never reopen the same dialog.
    if (url.searchParams.get("opportunity") !== linkedOpportunity) return;
    url.searchParams.delete("opportunity");
    window.history.replaceState(null, "", url);
    void open(linkedOpportunity);
  }, [linkedOpportunity]);
  const sourceTask = params.get("taskOpportunity");
  useEffect(() => {
    if (!sourceTask) return;
    let active = true;
    crmApi("?taskOpportunity=" + encodeURIComponent(sourceTask)).then(result => {
      if (!active) return;
      setKind("opportunities");
      if (result.opportunity_id) void open(result.opportunity_id);
      else setOpportunity(result.initial);
    }).catch(e => { if (active) setError(e.message); });
    return () => { active = false; };
  }, [sourceTask]);
  const sourceVisit = params.get("visitOpportunity");
  useEffect(() => {
    if (!sourceVisit) return;
    let active = true;
    crmApi("?visitOpportunity=" + encodeURIComponent(sourceVisit)).then(result => {
      if (!active) return;
      setKind("opportunities");
      if (result.opportunity_id) void open(result.opportunity_id);
      else setOpportunity(result.initial);
    }).catch(e => { if (active) setError(e.message); });
    return () => { active = false; };
  }, [sourceVisit]);
  function selectTab(key: string) {
    closeOpportunity();
    setKind(key);
    setFiltersOpen(false);
    setPage(1);
    setResult(null);
    const url = new URL(window.location.href);
    url.searchParams.set("tab", key);
    window.history.replaceState(null, "", url);
  }
  const stats = [
    ["Clientes", overview?.customers, Building2, "Clientes únicos na base M8", "customers"],
    ["Oportunidades", overview?.opportunities, Target, "Registradas no CRM", "opportunities"],
    ["Propostas", overview?.proposals, FileText, overview ? `${overview.proposals.toLocaleString("pt-BR")} ${overview.proposals === 1 ? "proposta" : "propostas"}${overview.cancelled_proposals ? ` + ${overview.cancelled_proposals.toLocaleString("pt-BR")} ${overview.cancelled_proposals === 1 ? "cancelada" : "canceladas"}` : ""}` : "Propostas comerciais locais", "proposals"],
    [
      "Pedidos de Venda (OSs)",
      overview?.orders,
      ClipboardList,
      "OSs vinculadas às propostas",
      "orders",
    ],
    [
      "Taxa de conversão",
      overview ? overview.conversion.toLocaleString("pt-BR") + "%" : undefined,
      TrendingUp,
      `${overview?.converted ?? 0} oportunidades convertidas`,
      "opportunities",
    ],
  ] as const;
  const directSearch = ["leads", "customers", "contacts"].includes(kind);
  const directory = ["leads", "customers", "contacts"].includes(kind);
  const count = result?.total ?? 0;
  return (
    <>
      <SiteHeader active="crm" />
      <main className="main crm-main">
            {emailSettings && (
              <ModuleHeaderActions><button title="Configurações" type="button" className="button" onClick={() => setSettingsOpen(true)}>
                <Settings size={16} />
                Configurações
              </button></ModuleHeaderActions>
            )}
            <ModuleHeaderActions><button title="Atualizar"
              className="button"
              disabled={loading}
              onClick={() => setRefresh((n) => n + 1)}
            >
              <RefreshCw size={16} />
              Atualizar
            </button></ModuleHeaderActions>

        <section className="results-panel crm-workspace">
          <nav
            className="view-tabs app-section-tabs"
            aria-label="Abas do CRM"
          >
            {crmTabs.map(([key, label]) => (
              <button
                type="button"
                key={key}
                className={kind === key ? "active" : ""}
                aria-pressed={kind === key}
                onClick={() => selectTab(key)}
              >
                {key === "overview" ? <TrendingUp size={17} aria-hidden="true" />
                  : key === "leads" ? <UserPlus size={17} aria-hidden="true" />
                  : key === "customers" ? <Building2 size={17} aria-hidden="true" />
                  : key === "contacts" ? <ContactRound size={17} aria-hidden="true" />
                  : key === "opportunities" ? <Target size={17} aria-hidden="true" />
                  : key === "proposals" ? <FileText size={17} aria-hidden="true" />
                  : <ClipboardList size={17} aria-hidden="true" />}
                <span>{label}</span>
              </button>
            ))}
          </nav>
          {kind === "overview" ? <section className="crm-overview" aria-label="Visão geral do CRM">
            <h2>Visão geral</h2>
            {error && <ActionNotice type="error" onClose={() => setError("")}>{error}</ActionNotice>}
        <div className="crm-overview-layout">
        <section className="stats" aria-label="Resumo do CRM">
          {stats.map(([label, value, Icon, note, target]) => (
            <a className="stat crm-stat-link" key={label} href={`/crm?tab=${target}`} onClick={(event) => {
              if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
              event.preventDefault();
              selectTab(target);
            }}>
              <div className="stat-top">
                <span>{label}</span>
                <span className="stat-icon">
                  <Icon size={21} />
                </span>
              </div>
              <strong>
                {value === undefined
                  ? "—"
                  : typeof value === "number"
                    ? value.toLocaleString("pt-BR")
                    : value}
              </strong>
              <small>{note}</small>
            </a>
          ))}
        </section>
            <section className="crm-sales-funnel" aria-label="Funil de vendas">
              <h2>Funil de vendas</h2>
              <p>Da atividade comercial à venda · todos os períodos</p>
              <div className="crm-funnel-metrics-layout">
              <aside className="crm-funnel-metric crm-funnel-conversion"><span>Taxa de conversão</span><strong>{overview ? overview.conversion.toLocaleString("pt-BR") + "%" : "—"}</strong><small>Oportunidades que geraram vendas</small></aside>
              <ol className="crm-funnel-chart" aria-label="Etapas do funil comercial">
                {[
                  ["Visitas realizadas", overview?.visits?.completed, visitManager ? "/visitas/gestao?tab=visits&status=completed" : "/visitas?tab=list&status=completed"],
                  ["Leads", overview?.leads, "/crm?tab=leads"],
                  ["Oportunidades", overview?.opportunities, "/crm?tab=opportunities"],
                  ["Vendas", overview?.converted, "/crm?tab=orders"],
                ].map(([label, count, href]) => (
                  <li key={label}>
                    <Link href={href} onClick={event => {
                      if (!href.startsWith("/crm?") || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                      const target = new URLSearchParams(href.split("?")[1]).get("tab");
                      if (target) {
                        event.preventDefault();
                        selectTab(target);
                      }
                    }}>
                      <span>{label}</span>
                      <strong>{count === undefined ? "—" : Number(count).toLocaleString("pt-BR")}</strong>
                    </Link>
                  </li>
                ))}
              </ol>
              <svg className="crm-funnel-conversion-brace" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true" focusable="false"><path d="M65 25 H32 Q20 25 20 35 V40 Q20 50 5 50 Q20 50 20 60 V65 Q20 75 32 75 H90" /></svg>
              <span className="crm-funnel-connector crm-funnel-opportunity-connector" aria-hidden="true" />
              <span className="crm-funnel-connector crm-funnel-sales-connector" aria-hidden="true" />
              <aside className="crm-funnel-metric crm-funnel-opportunity-value"><span>Valor das oportunidades</span><strong>{overview?.opportunity_value == null ? "—" : Number(overview.opportunity_value).toLocaleString("pt-BR",{style:"currency",currency:"BRL"})}</strong><small>Valores das propostas ou estimativas{overview?.opportunities_without_value > 0 && ` · ${overview.opportunities_without_value} sem valor informado`}</small></aside>
              <aside className="crm-funnel-metric crm-funnel-sales-value"><span>Valor das vendas</span><strong>{overview?.sales_value == null ? "—" : Number(overview.sales_value).toLocaleString("pt-BR",{style:"currency",currency:"BRL"})}</strong><small>Total das propostas com OS criada</small></aside>
              </div>
              <p className="crm-funnel-caption">Vendas = oportunidades com OS criada. Os totais são independentes; o formato ilustra as etapas e não representa uma proporção ou conversão entre visitas e leads.</p>
            </section>
            </div>
            <p className="data-note">Conversão = oportunidades com ao menos uma OS criada ÷ total de oportunidades. Uma oportunidade é contada uma única vez.</p>
            <CrmAnalyticsPanel revision={refresh}/>
          </section> : <>
          <div className="crm-list-heading">
            <div>
              <h2>{crmTabs.find(([key]) => key === kind)?.[1]}</h2>
              {!loading && <span>{count.toLocaleString("pt-BR")} registros</span>}
            </div>

            {kind==='closings'&&<button type="button" className="button primary" onClick={()=>setCreatingClosing(true)}><Plus size={17}/>Criar fechamento</button>}
            {kind === "contacts" && <button type="button" className="button primary" onClick={()=>setContact({})}><Plus size={17}/> Adicionar contato</button>}
            {kind === "leads" && (
              <button type="button" className="button primary" onClick={() => setCreatingLead(true)}>
                <Plus size={17} aria-hidden="true" /> Novo lead
              </button>
            )}
            {kind === "opportunities" && (
              <button
                className="button primary"
                disabled={!catalog}
                onClick={() => setOpportunity({})}
              >
                <Plus size={16} />
                <span className="crm-create-full">Nova oportunidade</span><span className="crm-create-short">Nova</span>
              </button>
            )}

          </div>
          <form
            className={`crm-filter${filtersOpen ? " crm-filter-open" : ""}${directSearch ? " crm-filter-direct" : ""}${kind === "orders" ? " crm-filter-orders" : ""}`}
            onSubmit={(e) => {
              e.preventDefault();
              setSearch(q);
              setPage(1);
            }}
          >
            <label className="crm-search-field" id="crm-search-field">
              <span>Pesquisar</span>
              <input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder={
                  kind === "customers" ? "Razão social, nome fantasia, CNPJ ou ID M8"
                    : directory ? "Nome, documento, telefone ou e-mail"
                    : "Pesquisar em todas as colunas"
                }
              />
            </label>
            {!directory && (
              <label className="crm-status-filter" id="crm-status-filter">
                Status
                <select
                  aria-label="Status"
                  value={status}
                  onChange={(e) => {
                    setStatus(e.target.value);
                    setPage(1);
                  }}
                >
                  <option value="">Todos</option>
                  {(kind === "opportunities"
                    ? ["open", "lost", "cancelled"]
                    : ["proposals","closings"].includes(kind)
                      ? kind==='closings'?closingStages.map(([key])=>key):["creating", "in_review", "reviewed", "sent", "negotiation", "financial", "order", "converting", "not_selected", "lost", "cancelled"]
                      : [
                          "complete",
                          "preparing",
                          "ready",
                          "sending",
                          "partial",
                          "uncertain",
                          "rejected",
                          "validation_failed",
                        ]
                  ).map((s) => (
                    <option key={s} value={s}>
                      {kind==='closings'?closingStatus(s):crmStatus(s)}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <div className="crm-filter-actions">
            {!directSearch && <button type="button" className="button crm-filter-toggle" aria-expanded={filtersOpen} aria-controls={directory ? "crm-search-field" : "crm-search-field crm-status-filter"} onClick={() => setFiltersOpen(value => !value)}>
              <Funnel size={16}/><span>Filtros{(status || search) ? ` (${Number(Boolean(status)) + Number(Boolean(search))})` : ""}</span>
            </button>}
            {["proposals","closings"].includes(kind) && <button type="button" className="button crm-mine-toggle" aria-label="Em Atraso" aria-pressed={overdueOnly} title={kind === "closings" ? "Mostrar somente fechamentos em atraso" : "Mostrar somente propostas em atraso"} onClick={()=>{setOverdueOnly(value=>!value);setPage(1);setFilterClock(Date.now());}}><Clock3 size={16} aria-hidden="true"/><span>Em Atraso</span></button>}
            {["opportunities", "proposals", "closings"].includes(kind) && !result?.sellerRestricted && <button type="button" className="button crm-mine-toggle" aria-label={kind === "closings" ? "Meus fechamentos" : kind === "proposals" ? "Minhas propostas" : "Minhas oportunidades"} title={kind === "closings" ? "Meus fechamentos" : kind === "proposals" ? "Minhas propostas" : "Minhas oportunidades"} aria-pressed={mine} onClick={() => {setMineTabs(value=>({...value,[kind]:!mine}));setPage(1);}}><UserRound size={16} aria-hidden="true"/><span>{kind === "closings" ? "Meus fechamentos" : kind === "proposals" ? "Minhas propostas" : "Minhas oportunidades"}</span></button>}
            {["opportunities", "proposals", "closings"].includes(kind) && <div className="crm-view-switch" role="group" aria-label="Visualização">
              <button type="button" className="button" aria-pressed={!kanban} onClick={() => selectView("list")}><List size={16}/> Lista</button>
              <button type="button" className="button" aria-pressed={kanban} onClick={() => selectView("kanban")}><Columns3 size={16}/> Kanban</button>
            </div>}
            </div>
          </form>
          {error && (
            <ActionNotice type="error" onClose={()=>setError('')}>{error}</ActionNotice>
          )}
          {loading ? (
            <div className="crm-records crm-loading" role="status" aria-label="Carregando registros">
              <LoaderCircle size={30} aria-hidden="true" />
            </div>
          ) : (
            <>
              {kanban ? <CrmKanban kind={kind} rows={result?.rows || []} open={open}/> : <>
              <div className={`table-scroll crm-records${["proposals","closings"].includes(kind) ? " crm-proposals-list" : kind === "customers" ? " crm-customers-list" : kind === "contacts" ? " crm-contacts-list" : ""}`}>
                <table>
                  <thead>
                    <tr>
                      {(kind === "opportunities"
                        ? [
                            "Oportunidade",
                            "Cliente / conta",
                            "Fase",
                            "Fechamento previsto",
                            "Valor",
                            "Probabilidade",
                            "Responsável",
                            "Vendedor",
                            "Tipo",
                            "Propostas / OSs",
                          ]
                        : ["proposals","closings"].includes(kind)
                          ? [
                              kind==='closings'?"Fechamento":"Proposta",
                              "Cliente / conta",
                              "Equipamento",
                              "Vendedor",
                              "Criado por",
                              kind==='closings'?"Origem do fechamento":"Oportunidade",
                              kind==='closings'?"Tipo de fechamento":"Tipo de proposta",
                              "Status",
                              "Valor total",
                              "OS",
                              "Atualização",
                            ]
                          : kind === "orders"
                            ? [
                                "Pedido / OS",
                                "Cliente",
                                "CNPJ",
                                "Empresa",
                                "Proposta",
                                "Oportunidade",
                                "Status",
                                "Atualização",
                              ]
                            : kind === "contacts"
                              ? [
                                  "Contato",
                                  "Cliente",
                                  "Cargo",
                                  "Telefone",
                                  "E-mail",
                                  "Ações",
                                ]
                              : [
                                  ...(kind === "customers" ? ["Razão social"] : ["Nome"]),
                                  kind === "leads"
                                    ? "Responsável"
                                    : "CPF / CNPJ",
                                  "Cidade / UF",
                                  ...(kind === "customers" ? ["Endereço"] : []),
                                  kind === "leads" ? "Endereço" : "Telefone",
                                  "E-mail",
                                ]
                      ).map((label,index) => (
                        <th key={label} aria-sort={sorting.column===String(index)?sorting.direction==='asc'?'ascending':'descending':undefined}>{label==='Ações'?label:<button type="button" className="crm-column-sort" onClick={()=>{setSortTabs(value=>({...value,[kind]:{column:String(index),direction:sorting.column===String(index)&&sorting.direction==='asc'?'desc':'asc'}}));setPage(1);}}>{label}<span aria-hidden="true">{sorting.column===String(index)?sorting.direction==='asc'?' ↑':' ↓':' ↕'}</span></button>}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {result?.rows.map((row: any) => (
                      <tr key={row.id}>
                        {kind === "opportunities" ? (
                          <>
                            <td>
                              <button
                                className="crm-record-link"
                                onClick={() => void open(row.id)}
                                aria-label={`OP-${row.number} · ${row.title}`}
                              >
                                OP-{row.number}
                              </button>
                              <strong>{row.title}</strong>
                              <CrmProposalTiming proposal={row} label="Tempo da oportunidade"/>
                            </td>
                            <td>
                              {row.customer_name}
                              {(row.customer_city || row.customer_state) && (
                                <small>
                                  {[row.customer_city, row.customer_state]
                                    .filter(Boolean)
                                    .join(" / ")}
                                </small>
                              )}
                            </td>
                            <td>
                              <span
                                className={
                                  "crm-status crm-stage-" +
                                  (row.order_count > 0
                                    ? "won"
                                    : row.commercial?.stage || "prospecting")
                                }
                              >
                                {row.order_count > 0
                                  ? "Ganha"
                                  : row.status !== "open"
                                    ? crmStatus(row.status)
                                    : stages[
                                        row.commercial?.stage || "prospecting"
                                      ]}
                              </span>
                            </td>
                            <td>{day(row.commercial?.closeDate)}</td>
                            <td>
                              {(row.effective_amount != null || row.commercial?.amount)
                                ? crmMoney(
                                    Math.round(
                                      Number(row.effective_amount ?? row.commercial.amount) * 100,
                                    ),
                                  )
                                : "—"}
                            </td>
                            <td>
                              {row.order_count > 0
                                ? "100"
                                : (row.commercial?.probability ?? 0)}
                              %
                            </td>
                            <td>{row.owner_name || row.created_by || "—"}</td>
                            <td>{row.seller_name || "Não informado"}</td>
                            <td>{row.type_name}</td>
                            <td>
                              {row.proposal_count} propostas
                              <small>{row.order_count} OSs</small>
                            </td>
                          </>
                        ) : ["proposals","closings"].includes(kind) ? (
                          <>
                            <td>
                              <Link
                                className="crm-proposal-number"
                                href={(kind==='closings'?"/crm/fechamentos/":"/crm/propostas/") + row.id}
                              >
                                {proposalCode(row)}
                              </Link>
                              <strong>{row.title}</strong>
                              <CrmProposalTiming proposal={row} label={kind==='closings'?"Tempo do fechamento":"Tempo da proposta"}/>
                            </td>
                            <td>{row.customer_name}</td>
                            <td>{row.equipment_name || "Não informado"}</td>
                            <td>{row.seller_name || "Não informado"}</td>
                            <td>{row.creator_name || "Não informado"}</td>
                            <td>
                              {kind==='closings'?row.closing_origin:<button
                                className="crm-record-link"
                                onClick={() => void open(row.opportunity_id)}
                              >
                                OP-{row.opportunity_number}
                              </button>}
                            </td>
                            <td>{row.type_name}</td>
                            <td>
                              <span
                                className={
                                  "crm-status crm-status-" + row.status
                                }
                              >
                                {kind==='closings'?closingStatus(row.status):crmStatus(row.status)}
                              </span>
                            </td>
                            <td>{crmMoney(row.total_cents)}</td>
                            <td>{row.order_id ? <OrderDetailLink id={String(row.order_id)} company={row.order_company_id}>{`OS-${row.order_id}`}</OrderDetailLink> : '—'}</td>
                            <td>{crmDate(row.updated_at)}</td>
                          </>
                        ) : kind === "orders" ? (
                          <>
                            <td>
                              <OrderDetailLink id={String(row.order_id)} company={row.company_id}>
                                OS-{row.order_id}
                              </OrderDetailLink>
                            </td>
                            <td>{row.customer_name}<small style={{display:"block",marginTop:4}}>{row.customer_trade_name || "Não informado"}</small></td>
                            <td>{row.customer_document ? String(row.customer_document).replace(/\D/g, '').replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5') : "—"}</td>
                            <td>{companyName(String(row.company_id))}</td>
                            <td>
                              <Link
                                className="crm-proposal-number"
                                href={"/crm/propostas/" + row.proposal_id}
                              >
                                {row.proposal_code || `PROP-${row.proposal_number}`}
                              </Link>
                            </td>
                            <td>
                              <button
                                className="crm-record-link"
                                onClick={() => void open(row.opportunity_id)}
                              >
                                OP-{row.opportunity_number}
                              </button>
                            </td>
                            <td>
                              <span
                                className={
                                  "crm-status crm-status-" + row.status
                                }
                              >
                                {crmStatus(row.status)}
                              </span>
                            </td>
                            <td>{crmDate(row.updated_at)}</td>
                          </>
                        ) : kind === "contacts" ? (
                          <>
                            <td>
                              <strong>{row.name}</strong><br/><small>{row.m8_id&&!row.sync_requested?"Migrado":"Pendente"}</small>
                            </td>
                            <td>{row.customer_name}<small>{row.customer_trade_name || "Não informado"}</small></td>
                            <td>{contactJobLabel(row) || "—"}</td>
                            <td>{row.phone || "—"}</td>
                            <td>{row.email || "—"}</td>
                            <td>
                              <div className="crm-contact-actions">
                              <button
                                className="button"
                                aria-label={`Editar contato ${row.name}`}
                                title="Editar contato"
                                onClick={() => setContact(row)}
                              >
                                <Pencil size={15} />
                              </button>
                              <ContactDeleteButton iconOnly className="button crm-contact-delete" customer={row.customer_key} contact={row} onDeleted={()=>setRefresh(n=>n+1)}/>
                              </div>
                            </td>
                          </>
                        ) : (
                          <>
                            <td>
                              <strong>{row.name}</strong>
                              {kind === "customers" && <small>{row.tradeName || "Não informado"}</small>}
                            </td>
                            <td>
                              {kind === "leads"
                                ? row.owner_name
                                : row.document || "—"}
                            </td>
                            <td>
                              {[row.city, row.uf].filter(Boolean).join(" / ") ||
                                "—"}
                            </td>
                            {kind === "customers" && <td>{row.address || "—"}</td>}
                            <td>
                              {kind === "leads"
                                ? row.address || "—"
                                : row.phone || "—"}
                            </td>
                            <td>{kind === "customers" ? (() => {
                              const emails = String(row.email || "").split(/[;,\s]+/).filter(Boolean);
                              return emails.length ? emails.map((email,index)=><div className="crm-customer-email" key={index}>{email}</div>) : "—";
                            })() : row.email || "—"}</td>
                          </>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {!result?.rows.length && (
                <div className="crm-empty">
                  <Users size={28} />
                  <h3>Nenhum registro encontrado</h3>
                  <p>
                    {directory
                      ? "Os cadastros disponíveis no sistema aparecem nesta lista."
                      : "Crie uma oportunidade ou ajuste a pesquisa para começar."}
                  </p>
                </div>
              )}
              <footer className="crm-pagination">
                <span>
                  {count
                    ? `${(page - 1) * 30 + 1}–${Math.min(page * 30, count)} de ${count}`
                    : "0 registros"}
                </span>
                <div className="crm-actions">
                  <button
                    className="button"
                    disabled={page <= 1}
                    onClick={() => setPage((p) => p - 1)}
                  >
                    Anterior
                  </button>
                  <span>Página {page}</span>
                  <button
                    className="button"
                    disabled={page * 30 >= count}
                    onClick={() => setPage((p) => p + 1)}
                  >
                    Próxima
                  </button>
                </div>
              </footer>
              </>}
            </>
          )}
          </>}
        </section>
      </main>
      {creatingLead && <LeadDialog users={catalog?.users} onClose={() => setCreatingLead(false)} onCreated={() => {
        setCreatingLead(false);
        setQ("");
        setSearch("");
        setPage(1);
        setRefresh(value => value + 1);
      }} />}
      {creatingClosing&&<CrmClosingCreate onClose={()=>setCreatingClosing(false)}/>}
      {settingsOpen && (
        <CrmEmailSettings closing={kind==='closings'} initial={emailSettings} onClose={() => setSettingsOpen(false)} onSaved={setEmailSettings} />
      )}
      {contact && (
        <ContactJobEditor
          customer={contact.customer_key}
          contact={contact}
          onClose={() => setContact(null)}
          onDeleted={contact.id?()=>{setContact(null); setRefresh(n=>n+1);}:undefined}
          onSaved={() => {
            setContact(null);
            setRefresh((n) => n + 1);
          }}
        />
      )}
      {opportunity && catalog && (
        <OpportunityDialog
          initial={opportunity}
          catalog={catalog}
          close={closeOpportunity}
          saved={(r: any) => {
            setOpportunity(r);
            setRefresh((n) => n + 1);
          }}
        />
      )}
    </>
  );
}
function CrmKanban({kind, rows, open}: {kind: string; rows: any[]; open: (id: string) => Promise<void>}) {
  const boardRef = useRef<HTMLDivElement>(null);
  const topScrollRef = useRef<HTMLDivElement>(null);
  const [scrollSize,setScrollSize] = useState({width:0,overflow:false});
  useEffect(()=>{
    const board=boardRef.current;
    if(!board)return;
    const measure=()=>{
      setScrollSize({width:board.scrollWidth,overflow:board.scrollWidth>board.clientWidth+1});
      if(topScrollRef.current)topScrollRef.current.scrollLeft=board.scrollLeft;
    };
    const observer=new ResizeObserver(measure);
    observer.observe(board);
    for(const column of board.children)observer.observe(column);
    measure();
    return ()=>observer.disconnect();
  },[kind,rows]);
  function syncScroll(source:HTMLDivElement,target:HTMLDivElement|null){
    if(target&&target.scrollLeft!==source.scrollLeft)target.scrollLeft=source.scrollLeft;
  }
  const [clock,setClock]=useState(NaN);
  useEffect(()=>{setClock(Date.now());const timer=setInterval(()=>setClock(Date.now()),60000);return()=>clearInterval(timer);},[]);
  const proposals = ["proposals","closings"].includes(kind);
  const columns = kind==='closings'?closingStages.map(([key,label])=>[key,label]):proposals
    ? ["creating", "in_review", "reviewed", "sent", "negotiation", "financial", "order"].map(key => [key, crmStatus(key)])
    : [...Object.entries(stages), ["won", "Ganha"], ["lost", "Perdida"], ["cancelled", "Cancelada"]];
  const keyFor = (row: any) => proposals ? (row.status==='won'?'order':row.status) : row.order_count > 0 ? "won" : row.status !== "open" ? row.status : row.commercial?.stage || "prospecting";
  for (const row of rows) {
    const key = keyFor(row);
    if (!columns.some(([id]) => id === key)) columns.push([key, crmStatus(key)]);
  }
  return <>
    <div ref={topScrollRef} className="crm-kanban-top-scroll" hidden={!scrollSize.overflow} tabIndex={0} role="region" aria-label="Rolagem horizontal do Kanban" onScroll={event=>syncScroll(event.currentTarget,boardRef.current)}><div style={{width:scrollSize.width,height:1}} /></div>
    <div ref={boardRef} onScroll={event=>syncScroll(event.currentTarget,topScrollRef.current)} className="crm-kanban" aria-label={proposals ? "Kanban de propostas" : "Kanban de oportunidades"}>
    {columns.map(([key, label]) => {
      const items = rows.filter(row => keyFor(row) === key);
      return <section className="crm-kanban-column" key={key} aria-label={label}>
        <header><h3>{label}</h3><span>{items.length}</span></header>{proposals&&key==='financial'&&<p className="crm-kanban-empty">Desabilitado · fluxo em definição</p>}
        <div className="crm-kanban-cards">
          {items.map(row => <article className={"crm-kanban-card"+(stageOverdue(row,clock)?" crm-kanban-card-overdue":"")} key={row.id}>
            {proposals ? <Link className="crm-kanban-proposal-link" href={(kind==='closings'?"/crm/fechamentos/":"/crm/propostas/") + row.id}>{proposalCode(row)} · {row.title}</Link> : <button type="button" className="crm-record-link crm-kanban-opportunity-link" onClick={() => void open(row.id)}>OP-{row.number} · {row.title}</button>}
            <CrmProposalTiming proposal={row} label={kind==='closings'?"Tempo do fechamento":proposals ? "Tempo da proposta" : "Tempo da oportunidade"}/>
            <p>{row.customer_name || "Cliente não informado"}</p>
            {proposals && row.equipment_name && <small>{row.equipment_name}</small>}
            <strong>{proposals ? crmMoney(row.total_cents) : (row.effective_amount != null || row.commercial?.amount) ? crmMoney(Math.round(Number(row.effective_amount ?? row.commercial.amount) * 100)) : "Valor não informado"}</strong>
            <small>{row.type_name}</small>
            <small>Vendedor: {row.seller_name || "Não informado"}</small>
            {proposals && <small>Criado por: {row.creator_name || "Não informado"}</small>}
            {!proposals && <small>{row.owner_name || row.created_by} · Previsão: {day(row.commercial?.closeDate)}</small>}
            {proposals && <Link href={(kind==='closings'?"/crm/fechamentos/":"/crm/propostas/")+row.id}>{kind==='closings'?'Abrir fechamento':'Abrir proposta'}</Link>}
            {proposals && kind!=='closings' && <small>Oportunidade OP-{row.opportunity_number}</small>}
            {row.task_id && <small><a href={"/tarefas?task="+row.task_id} className="crm-task-link">Tarefa TAR-{row.task_id}</a></small>}
            {proposals && row.order_id && <span className="crm-kanban-secondary-link"><OrderDetailLink id={String(row.order_id)} company={row.order_company_id}>OS-{row.order_id}</OrderDetailLink></span>}
          </article>)}
          {!items.length && <p className="crm-kanban-empty">Nenhum registro</p>}
        </div>
      </section>;
    })}
  </div></>;
}
export function OpportunityDialog({
  initial,
  catalog,
  close,
  saved,
}: {
  initial: any;
  catalog: any;
  close: () => void;
  saved: (r: any) => void;
}) {
  const router = useRouter(),
    ref = useRef<HTMLDialogElement>(null),
    request = useRef(initial.id || crypto.randomUUID()),
    proposalRequest = useRef(crypto.randomUUID());
  const [data, setData] = useState(initial),
    [form, setForm] = useState({
      title: initial.title || "",
      typeId: String(initial.type_id || ""),
      customerId: String(initial.customer_id || ""),
      leadId: String(initial.lead_id || ""),
      customerName: initial.customer_name || "",
      company: String(initial.company_id || "1"),
      status: initial.status || "open",
      notes: initial.notes || "",
      commercial: {
        equipmentId:"",equipmentName:"",
        stage: "prospecting",
        probability: 0,
        closeDate: "",
        sellerEmail: "",alertDays: "",
        contact: "",contactId: "",
        origin: "",
        ...initial.commercial,
        amount: initial.commercial?.amount !== undefined && initial.commercial.amount !== "" ? Number(initial.commercial.amount).toFixed(2) : "",
        representation:{mode:"direct",supplierId:"",saleValue:"",discountValue:"0",deliveryDate:"",...initial.commercial?.representation},
        loss: {reason:"",actionPlan:"",...initial.commercial?.loss},
        cancellationReason: initial.commercial?.cancellationReason || "",
        customerProfile: {partsType:"",currentBrands:"",partsBrands:"",offeredBrands:"",servicePartner:"",competitors:"",profileNotes:"",...initial.commercial?.customerProfile},
      },
    }),
    [accountKind, setAccountKind] = useState<'customer'|'lead'>(initial.lead_id?'lead':'customer'),
    [creatingLead,setCreatingLead] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [proposalType, setProposalType] = useState(""),
    [proposalTitle, setProposalTitle] = useState(""),
    [proposalOpen, setProposalOpen] = useState(false),
    [selectedTask, setSelectedTask] = useState<string | null>(null);
  const [contacts,setContacts]=useState<any[]>([]),[contactsError,setContactsError]=useState(''),[contactsLoading,setContactsLoading]=useState(false),[creatingContact,setCreatingContact]=useState(false);
  const contactCustomer=accountKind==='lead'?(form.leadId?'lead:'+form.leadId:''):(form.customerId?'m8:'+form.customerId:'');
  useEffect(()=>{
    setContacts([]);setContactsError('');setCreatingContact(false);
    if(!contactCustomer){setContactsLoading(false);return;}
    const controller=new AbortController();setContactsLoading(true);
    fetch('/api/customer-contacts?customer='+encodeURIComponent(contactCustomer),{signal:controller.signal}).then(async response=>{const result=await response.json();if(!response.ok)throw Error(result.error||'Não foi possível carregar os contatos.');if(!controller.signal.aborted)setContacts(result.contacts||[]);}).catch(error=>{if(!controller.signal.aborted)setContactsError(error.message);}).finally(()=>{if(!controller.signal.aborted)setContactsLoading(false)});
    return()=>controller.abort();
  },[contactCustomer]);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  const change = (k: string, v: string) => setForm((f) => ({ ...f, [k]: v }));
  async function save() {
    setBusy(true);
    setError("");
    try {
      if(!form.commercial.sellerEmail?.trim())throw Error('Selecione o vendedor responsável.');
      if(accountKind==='lead'&&!form.leadId)throw Error('Selecione um lead cadastrado.');
      if(form.status==='cancelled'&&!form.commercial.cancellationReason.trim())throw Error('Informe a justificativa do cancelamento.');
      const confirmCancelProposals=form.status==='cancelled';
      if(confirmCancelProposals&&!window.confirm('Cancelar esta oportunidade também cancela todas as propostas em aberto vinculadas e encerra automaticamente as tarefas desse processo, incluindo as tarefas de revisão das propostas. Deseja continuar?'))return;
      const confirmLoseProposals=form.status==='lost'&&data.status!=='lost'&&!!data.proposals?.length;
      if(confirmLoseProposals&&!window.confirm('Deseja realmente marcar esta oportunidade como perdida? Todas as propostas em aberto vinculadas também serão marcadas como perdidas e não poderão gerar pedidos de venda.'))return;
      const row = await crmApi("", {
        action: "save-opportunity",
        confirmLoseProposals,
        confirmCancelProposals,
        sourceVisitId: data.id ? undefined : initial.sourceVisitId,
        sourceTaskId: data.id ? undefined : initial.sourceTaskId,
        ...form,
        status:form.status,
        id: request.current,
        version: data.version,
      });
      const updated = await crmApi("?opportunity=" + row.id);
      setData(updated);
      setForm(f=>({...f,status:updated.status,commercial:{...f.commercial,stage:updated.commercial?.stage||f.commercial.stage}}));
      saved(updated);
      if (!data.id && updated.task_id) setSelectedTask(String(updated.task_id));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function refreshLinkedTasks() {
    try {const updated = await crmApi("?opportunity=" + data.id); setData(updated); saved(updated);}
    catch(e) {setError((e as Error).message);}
  }
  async function addProposal() {
    setBusy(true);
    setError("");
    try {
      const p = await crmApi("", {
        action: "create-proposal",
        id: proposalRequest.current,
        opportunityId: data.id,
        typeId: proposalType,
        title: proposalTitle,
      });
      router.push("/crm/propostas/" + p.id);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }
  const won = data.status === 'won' || Number(data.order_count || 0) > 0;
  const eventLabel = (s: string) =>
    ({
      opportunity_created: "Oportunidade criada",
      customer_accepted: "Cliente aceitou a proposta",
      customer_requested_seller: "Cliente solicitou contato com o vendedor",
      opportunity_updated: "Oportunidade alterada",
      proposal_created: "Proposta criada",
      proposal_updated: "Proposta alterada",
      attachment_added: "Anexo adicionado à proposta",
      attachment_removed: "Anexo removido da proposta",
      conversion_requested: "Criação de OS solicitada",
      proposal_converted: "Proposta concretizada",
    })[s] || s;
  return createPortal(
    <><dialog
      ref={ref}
      className="crm-dialog crm-opportunity-dialog"
      aria-label={
        data.id ? "Oportunidade OP-" + data.number : "Nova oportunidade"
      }
      onCancel={(e) => {
        if (busy) e.preventDefault();
        else close();
      }}
    >
      <header>
        <div className="crm-opportunity-heading"><span>OPORTUNIDADE</span><h2>{data.id ? "OP-" + data.number : "Nova oportunidade"}</h2>{data.id && <CrmProposalTiming proposal={data} label="Tempo da oportunidade"/>}</div>
        <button
          className="button"
          type="button"
          disabled={busy}
          onClick={close}
          aria-label="Fechar oportunidade"
        >
          <X size={20} />
        </button>
      </header>
      <form className="crm-opportunity-form" id="crm-opportunity-form"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <fieldset disabled={busy} style={{ border: 0, padding: 0 }}>
          <div className="crm-form-grid crm-opportunity-grid">
            <label className="crm-wide">
              Título *
              <input
                required
                maxLength={200}
                value={form.title}
                onChange={(e) => change("title", e.target.value)}
              />
            </label>
            <label>
              Tipo de oportunidade *
              <select
                required
                disabled={!!data.proposals?.length}
                value={form.typeId}
                onChange={(e) => change("typeId", e.target.value)}
              >
                <option value="">Selecione</option>
                {catalog.opportunityTypes
                  .filter((t: any) => t.active || String(t.id) === form.typeId)
                  .map((t: any) => (
                    <option key={t.id} value={t.id}>
                      {t.code} · {t.name}
                    </option>
                  ))}
              </select>
            </label>
            <label>
              Empresa *
              {data.id && form.company === "27404" ? <strong>{companyName(form.company)} · estabelecimento histórico (27404)</strong> : <select
                disabled={!!data.customer_locked || Number(data.order_count) > 0}
                value={form.company}
                onChange={(e) => change("company", e.target.value)}
              >
                {["1", "2", "29164", "29165"].map((id) => (
                  <option key={id} value={id}>
                    {companyName(id)}
                  </option>
                ))}
              </select>}
              {(!!data.customer_locked || Number(data.order_count) > 0) && <small>A empresa não pode ser alterada após a geração ou durante o envio da OS.</small>}
            </label>
            <div className="crm-account-kind"><span>Cadastro *</span><div className="crm-account-kind-switch" role="group" aria-label="Tipo de cadastro">{([['customer','Cliente'],['lead','Lead']] as const).map(([kind,label])=><button key={kind} type="button" aria-pressed={accountKind===kind} disabled={!!data.customer_locked || won} onClick={()=>{if(accountKind===kind)return;setAccountKind(kind);setForm(f=>({...f,customerId:'',customerName:'',leadId:'',commercial:{...f.commercial,equipmentId:'',equipmentName:'',contact:'',contactId:''}}));}}>{label}</button>)}</div></div>
            <label className="crm-wide">
              {accountKind==='lead' ? 'Lead *' : 'Cliente *'}
              <div style={{display:'flex',gap:8,alignItems:'center'}}><div style={{flex:1,minWidth:0}}>
              <OrderSearchSelect
                label={accountKind==='lead' ? "Lead da oportunidade" : "Cliente da oportunidade"}
                disabled={!!data.customer_locked || won}
                endpoint={accountKind==='lead' ? "/api/crm?kind=leads" : "/api/crm?kind=customers"}
                customerIdentity={accountKind==='customer'}
                hideId={accountKind==='lead'}
                searchPlaceholder={accountKind==='lead'?'Pesquisar por nome ou cidade':'Razão social, nome fantasia, CNPJ ou ID M8'}
                value={accountKind==='lead'?form.leadId:form.customerId}
                selectedLabel={form.customerName}
                onChange={(row) =>
                  setForm((f) => ({
                    ...f,
                    customerId: accountKind==='lead'?'':row.id,
                    leadId: accountKind==='lead'?row.id:'',
                    customerName: row.name,
                    commercial:{...f.commercial,equipmentId:"",equipmentName:"",contact:"",contactId:""},
                  }))
                }
              />
              </div>{accountKind==='lead'&&<button type="button" className="button" aria-label="Adicionar Lead" title="Adicionar Lead" disabled={busy||!!data.customer_locked||won} onClick={()=>setCreatingLead(true)}><Plus size={20}/></button>}</div>
            </label>
            <div className="crm-wide"><label>Equipamento</label><OrderSearchSelect label="Equipamento da oportunidade" editEquipment value={form.commercial.equipmentId} selectedLabel={form.commercial.equipmentName} disabled={won||(!form.customerId&&!form.leadId)} endpoint={"/api/crm?"+new URLSearchParams({opportunityEquipment:'1',customer:form.customerId,lead:form.leadId})} onChange={row=>setForm(f=>({...f,commercial:{...f.commercial,equipmentId:row.id,equipmentName:row.name}}))}/>{form.commercial.equipmentId&&!won&&<button type="button" className="crm-remove-equipment" onClick={()=>setForm(f=>({...f,commercial:{...f.commercial,equipmentId:'',equipmentName:''}}))}>Remover equipamento</button>}</div>
            <label>
              Origem da oportunidade
              <select value={form.commercial.origin} onChange={e=>setForm(f=>({...f,commercial:{...f.commercial,origin:e.target.value}}))}>
                <option value="">Selecione</option>
                <option value="visit">Visita comercial</option>
                <option value="preventive">Controle de preventiva</option>
                <option value="customer_contact">Contato do cliente</option>
                <option value="report_review">Revisão de Relatório</option>
              </select>
            </label>
            {accountKind==='lead' && <small className="crm-opportunity-account-hint">Para gerar a OS, vincule a oportunidade a um cliente cadastrado no M8.</small>}
            <label>
              Status
              <select
                value={won ? "won" : form.status}
                disabled={won}
                onChange={(e) => change("status", e.target.value)}
              >
                {[...(won ? ["won"] : []), "open", "lost", "cancelled"].map((s) => (
                  <option key={s} value={s}>
                    {crmStatus(s)}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Fase
              <select
                value={won ? "won" : form.commercial.stage}
                disabled={won || data.proposals?.some((p:any)=>!['lost','cancelled'].includes(p.status))}
                onChange={(e) =>
                  setForm((f) => ({
                    ...f,
                    commercial: { ...f.commercial, stage: e.target.value },
                  }))
                }
              >
                {won && <option value="won">Ganha</option>}
                {Object.entries(stages).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
              {!!data.proposals?.length&&<small>A fase acompanha as propostas vinculadas. Continue o processo pela proposta.</small>}
            </label>
            <label>Vendedor responsável *<OrderSearchSelect label="Vendedor responsável" required hideId searchPlaceholder="Pesquisar pelo nome do vendedor" placeholder="Selecione o vendedor" value={form.commercial.sellerEmail} options={(catalog.users||[]).map((u:any)=>({id:u.email,name:u.display_name||u.email}))} onChange={u=>setForm(f=>({...f,commercial:{...f.commercial,sellerEmail:u.id}}))}/></label>
            <label>Dias de alerta antes do fechamento<input type="number" min="0" max="365" step="1" value={form.commercial.alertDays??''} onChange={e=>setForm(f=>({...f,commercial:{...f.commercial,alertDays:e.target.value}}))}/><small>Alerta ao vendedor às 9h de Brasília. Em branco: sem alerta antecipado.</small></label>
            <label>
              Data prevista de fechamento
              <input
                type="date"
                value={form.commercial.closeDate}
                onChange={(e) =>
                  setForm((f) => ({
                    ...f,
                    commercial: { ...f.commercial, closeDate: e.target.value },
                  }))
                }
              />
            </label>
            {catalog.opportunityTypes.find((t:any)=>String(t.id)===form.typeId)?.code==='VEQ'&&<fieldset className="crm-wide"><legend>Venda de equipamentos</legend><div className="crm-form-grid">
              <label>Modalidade<select value={form.commercial.representation.mode} onChange={e=>setForm(f=>({...f,commercial:{...f.commercial,representation:{...f.commercial.representation,mode:e.target.value}}}))}><option value="direct">Venda direta</option><option value="representation">Representação</option></select></label>
              {form.commercial.representation.mode==='representation'&&<>
                <label>Fornecedor *<select required value={form.commercial.representation.supplierId} onChange={e=>setForm(f=>({...f,commercial:{...f.commercial,representation:{...f.commercial.representation,supplierId:e.target.value}}}))}><option value="">Selecione</option><option value="21662">21662 · METALPLAN EQUIPAMENTOS LTDA</option><option value="21695">21695 · ELGI COMPRESSORES DO BRASIL IMP. EXP.L</option></select></label>
                {([['saleValue','Valor de venda do equipamento (R$)'],['discountValue','Desconto (R$)']] as const).map(([key,label])=><label key={key}>{label} *<input type="number" required min="0" step="0.01" value={form.commercial.representation[key]} onChange={e=>setForm(f=>({...f,commercial:{...f.commercial,representation:{...f.commercial.representation,[key]:e.target.value}}}))}/></label>)}
                <label>Previsão de entrega do equipamento *<input required type="date" value={form.commercial.representation.deliveryDate} onChange={e=>setForm(f=>({...f,commercial:{...f.commercial,representation:{...f.commercial.representation,deliveryDate:e.target.value}}}))}/></label>
                <p>Valor líquido: {Math.max(0,Number(form.commercial.representation.saleValue)-Number(form.commercial.representation.discountValue)).toLocaleString('pt-BR',{style:'currency',currency:'BRL'})}<br/>Comissão a faturar ao fornecedor: <strong>Regra de comissão pendente</strong></p>
              </>}
            </div></fieldset>}
            <label>
              Valor estimado (R$)
              <input
                type="number"
                min="0"
                max="9999999999.99"
                step="0.01"
                readOnly={Boolean(data.proposals?.length)}
                value={data.proposals?.length ? data.effective_amount != null ? Number(data.effective_amount).toFixed(2) : "" : form.commercial.amount}
                onBlur={() => {
                  if (!data.proposals?.length && form.commercial.amount !== "") {
                    setForm(f => ({...f, commercial: {...f.commercial, amount: Number(f.commercial.amount).toFixed(2)}}));
                  }
                }}
                onChange={(e) =>
                  setForm((f) => ({
                    ...f,
                    commercial: { ...f.commercial, amount: e.target.value },
                  }))
                }
              />
              {data.proposals?.length > 0 && <small>Calculado automaticamente: {data.proposals.length === 1 ? "valor da proposta vinculada" : "média das propostas vinculadas"}.</small>}
            </label>
            <label>
              Probabilidade (%)
              <input
                type="number"
                min="0"
                max="100"
                step="1"
                value={won ? 100 : form.commercial.probability}
                disabled={won}
                onChange={(e) =>
                  setForm((f) => ({
                    ...f,
                    commercial: {
                      ...f.commercial,
                      probability: e.target.value,
                    },
                  }))
                }
              />
            </label>
            <div><label>Contato</label><div style={{display:'flex',gap:8,alignItems:'center'}}><div style={{flex:1,minWidth:0}}><OrderSearchSelect label="Contato da oportunidade" value={form.commercial.contactId||(form.commercial.contact?'legacy':'')} selectedLabel={form.commercial.contact} disabled={!contactCustomer||busy||won||contactsLoading} placeholder={contactsLoading?'Carregando contatos…':'Selecione o contato'} searchPlaceholder="Nome, telefone ou e-mail" options={[...(form.commercial.contact&&!contacts.some(c=>String(c.id)===form.commercial.contactId)?[{id:form.commercial.contactId||'legacy',name:form.commercial.contact}]:[]),...contacts.map(c=>({id:String(c.id),name:c.name,detail:[c.phone,c.email].filter(Boolean).join(' · ')}))]} onChange={row=>setForm(f=>({...f,commercial:{...f.commercial,contact:row.name,contactId:row.id==='legacy'?'':row.id}}))}/></div><button type="button" className="button" aria-label="Adicionar contato" title="Adicionar contato" disabled={!contactCustomer||busy||won} onClick={()=>setCreatingContact(true)}><Plus size={18}/></button></div>{contactsError&&<small role="alert">{contactsError}</small>}</div>
            <section className="crm-customer-profile" aria-labelledby="crm-customer-profile-title">
              <h3 id="crm-customer-profile-title">Perfil do cliente e concorrência</h3>
              <p>Informações opcionais para orientar a abordagem e a oferta desta oportunidade.</p>
              <div className="crm-customer-profile-grid">
                <label>Peças utilizadas pelo cliente
                  <select value={form.commercial.customerProfile.partsType} onChange={e=>setForm(f=>({...f,commercial:{...f.commercial,customerProfile:{...f.commercial.customerProfile,partsType:e.target.value}}}))}>
                    <option value="">Selecione</option><option value="original">Genuína (Original fabricante)</option><option value="aftermarket">Similar</option><option value="mixed">Genuína e similar</option><option value="unknown">Ainda não identificado</option>
                  </select>
                </label>
                {[
                  ["currentBrands","Marcas de compressores que utiliza","Ex.: Schulz, Atlas Copco"],
                  ["partsBrands","Marcas das peças utilizadas","Informe uma ou mais marcas"],
                  ["offeredBrands","Marcas que iremos oferecer","Informe uma ou mais marcas"],
                  ["servicePartner","Parceiro atual em compressores / manutenção","Empresa que atende o cliente atualmente"],
                  ["competitors","Com quem iremos concorrer?","Empresas ou marcas concorrentes"],
                ].map(([key,label,placeholder])=><label key={key}>{label}<input maxLength={500} placeholder={placeholder} value={form.commercial.customerProfile[key]} onChange={e=>setForm(f=>({...f,commercial:{...f.commercial,customerProfile:{...f.commercial.customerProfile,[key]:e.target.value}}}))}/></label>)}
                <label className="crm-customer-profile-notes">Preferências e critérios de compra
                  <textarea rows={2} maxLength={2000} placeholder="Ex.: prioriza preço, prazo, garantia ou peças originais; aceita alternativas de marca." value={form.commercial.customerProfile.profileNotes} onChange={e=>setForm(f=>({...f,commercial:{...f.commercial,customerProfile:{...f.commercial.customerProfile,profileNotes:e.target.value}}}))}/>
                </label>
              </div>
            </section>
            {form.status==='lost'&&<fieldset className="crm-wide crm-opportunity-loss"><legend>Perda da oportunidade</legend><label>Justificativa da perda *<textarea required maxLength={4000} rows={3} readOnly={!!data.commercial?.loss?.taskId&&data.status==='lost'} value={form.commercial.loss.reason} onChange={e=>setForm(f=>({...f,commercial:{...f.commercial,loss:{...f.commercial.loss,reason:e.target.value}}}))}/></label><label>Plano de ação para evitar novas perdas *<textarea required maxLength={4000} rows={3} readOnly={!!data.commercial?.loss?.taskId&&data.status==='lost'} value={form.commercial.loss.actionPlan} onChange={e=>setForm(f=>({...f,commercial:{...f.commercial,loss:{...f.commercial.loss,actionPlan:e.target.value}}}))}/></label>{data.commercial?.loss?.taskId?<a href={'/tarefas?task='+data.commercial.loss.taskId}>Acompanhar aprovação · TAR-{data.commercial.loss.taskId}</a>:<small>Ao salvar, o gestor imediato receberá uma tarefa para aprovar e finalizar o plano de ação.</small>}</fieldset>}
            {form.status === 'cancelled' && <label className="crm-wide crm-opportunity-cancellation">
              Justificativa do cancelamento *
              <textarea required maxLength={4000} rows={3} value={form.commercial.cancellationReason}
                onChange={e => setForm(f => ({...f, commercial: {...f.commercial, cancellationReason: e.target.value}}))}/>
              <small>Informe a justificativa e salve a oportunidade para confirmar o cancelamento.</small>
            </label>}
            <label className="crm-wide crm-opportunity-notes">
              Observações
              <textarea
                maxLength={10000}
                rows={2}
                value={form.notes}
                onChange={(e) => change("notes", e.target.value)}
              />
            </label>
          </div>
          <div className="crm-opportunity-save"><button className="button primary" type="submit">
            <Save size={16} aria-hidden="true" />{busy ? "Salvando…" : "Salvar oportunidade"}
          </button>{data.id&&data.status==='open'&&form.status!=='lost'&&<button className="button" type="button" disabled={busy} onClick={()=>{change('status','lost');requestAnimationFrame(()=>ref.current?.querySelector<HTMLTextAreaElement>('.crm-opportunity-loss textarea')?.focus());}}><CircleX size={16} aria-hidden="true" />Marcar como perdida</button>}{data.id&&data.status==='open'&&<button className="button" type="button" disabled={busy||won} onClick={()=>{change('status','cancelled');requestAnimationFrame(()=>ref.current?.querySelector<HTMLTextAreaElement>('.crm-opportunity-cancellation textarea')?.focus());}}><CircleX size={16} aria-hidden="true"/>Cancelar oportunidade</button>}</div>
        </fieldset>
      </form>
      {error && (
        <ActionNotice type="error" onClose={()=>setError('')}>{error}</ActionNotice>
      )}
      {data.id && (
        <>
          <section className="crm-opportunity-proposals crm-opportunity-tasks" aria-label="Tarefas vinculadas">
            <div className="crm-opportunity-proposals-heading"><div><h3>Tarefas vinculadas <span>{data.tasks?.length || 0}</span></h3><p>Complemente as informações e os anexos do processo sem sair da oportunidade.</p></div></div>
            <div className="crm-links">{data.tasks?.map((task:any)=><article key={task.id}>
              <button type="button" className="crm-task-number" onClick={()=>setSelectedTask(String(task.id))} aria-label={`Abrir tarefa TAR-${task.id}`}>TAR-{task.id}</button>
              <span>{task.title}<small className="crm-task-assignee">Responsável: {task.assignee_name || 'Não atribuído'}{task.due_date ? ` · Vencimento: ${day(task.due_date)}` : ''}</small></span>
              <span>{({not_started:'Não iniciada',in_progress:'Em andamento',completed:'Concluída'} as Record<string,string>)[task.status] || task.status}</span>
            </article>)}</div>
            {!data.tasks?.length && <p>Nenhuma tarefa vinculada.</p>}
          </section>
          <section className="crm-opportunity-proposals" aria-label="Propostas vinculadas">
          <div className="crm-opportunity-proposals-heading"><div><h3>Propostas vinculadas <span>{data.proposals?.length || 0}</span></h3><p>Acompanhe as propostas desta oportunidade.</p></div>
          {!proposalOpen && <button type="button" className="button crm-add-proposal" disabled={busy || data.status !== "open" || form.customerId!==String(data.customer_id||'') || form.leadId!==String(data.lead_id||'')} onClick={() => setProposalOpen(true)}><Plus size={16} /> Adicionar proposta</button>}</div>
          <div className="crm-links">
            {data.proposals?.map((p: any) => (
              <article key={p.id}>
                <Link
                  className="crm-proposal-number"
                  title="Abrir e editar proposta"
                  href={"/crm/propostas/" + p.id}
                >
                  {proposalCode(p)}
                </Link>
                <span className="crm-opportunity-proposal-title">{p.title}</span>
                <span className="crm-opportunity-proposal-status">{crmStatus(p.status)}</span>
                <strong className="crm-opportunity-proposal-total">{crmMoney(p.total_cents)}</strong>
              </article>
            ))}
          </div>
          {!data.proposals?.length && <p>Nenhuma proposta cadastrada.</p>}
          {proposalOpen && <form className="crm-opportunity-proposal-form"
            onSubmit={(e) => {
              e.preventDefault();
              void addProposal();
            }}
          >
            <fieldset disabled={busy || data.status !== "open"}>
              <legend>Nova proposta nesta oportunidade</legend>
              <p>
                Tipo de oportunidade:{" "}
                {
                  catalog.opportunityTypes.find(
                    (t: any) => String(t.id) === String(data.type_id),
                  )?.name
                }
              </p>
              <div className="crm-form-grid">
                <label>
                  Tipo de proposta *
                  <select
                    required
                    value={proposalType}
                    onChange={(e) => {
                      setProposalType(e.target.value);
                      proposalRequest.current = crypto.randomUUID();
                    }}
                  >
                    <option value="">Selecione</option>
                    {catalog.proposalTypes
                      .filter(
                        (t: any) =>
                          t.active &&
                          String(t.opportunity_type_id) ===
                            String(data.type_id),
                      )
                      .map((t: any) => (
                        <option key={t.id} value={t.id}>
                          {t.code} · {t.name}
                        </option>
                      ))}
                  </select>
                </label>
                <label>
                  Título da proposta *
                  <input
                    required
                    maxLength={200}
                    value={proposalTitle}
                    onChange={(e) => {
                      setProposalTitle(e.target.value);
                      proposalRequest.current = crypto.randomUUID();
                    }}
                  />
                </label>
              </div>
              <button className="button primary" type="submit">
                <Plus size={16} />
                Criar proposta
              </button>
              <button type="button" className="button" onClick={() => setProposalOpen(false)}>Cancelar</button>
            </fieldset>
          </form>}
          </section>
          <details className="crm-opportunity-history">
            <summary>Histórico da oportunidade</summary>
            <ul className="crm-history">
              {data.history?.map((e: any) => (
                <li key={e.id}>
                  {eventLabel(e.action)} · {e.author} · {crmDate(e.created_at)}
                </li>
              ))}
            </ul>
          </details>
        </>
      )}
      {creatingContact&&<ContactJobEditor customer={contactCustomer} contact={{}} onClose={()=>setCreatingContact(false)} onSaved={contact=>{setContacts(rows=>[...rows.filter(row=>String(row.id)!==String(contact.id)),contact]);setForm(f=>({...f,commercial:{...f.commercial,contact:contact.name,contactId:String(contact.id)}}));setCreatingContact(false);}}/>}
      {creatingLead&&<LeadDialog users={catalog.users} initialOwner={form.commercial.sellerEmail} onClose={()=>setCreatingLead(false)} onCreated={lead=>{setForm(f=>({...f,leadId:lead.id,customerId:'',customerName:lead.name,commercial:{...f.commercial,contact:lead.contact||'',contactId:''}}));setCreatingLead(false);}}/>}
    </dialog>{selectedTask && <TaskDrawer key={selectedTask} id={selectedTask} onClose={()=>{setSelectedTask(null);void refreshLinkedTasks();}} onChanged={()=>void refreshLinkedTasks()}/>}</>,
    document.body,
  );
}
