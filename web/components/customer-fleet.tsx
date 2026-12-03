"use client";
import EquipmentEditButton from "./equipment-edit-button";
import ModuleHeaderActions from "./module-header-actions";
import ActionNotice from "./action-notice";
import ReportBrandFooter from "./report-brand-footer";
import EquipmentCreateDialog from "./equipment-create-dialog";
import {apiFetch} from "@/lib/client-api-cache";
import { matchesSearch } from "@/lib/filters";

import { useEffect, useState } from "react";
import {
  Activity,
  ArrowUpRight,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  Factory,
  FileText,
  Printer,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Wrench,
} from "lucide-react";
import SiteHeader from "./site-header";
import "./customer-fleet.css";
const signals = [
  ["all", "Todas as máquinas"],
  ["ok", "Em dia"],
  ["attention", "Atenção"],
  ["critical", "Manutenção vencida"],
  ["workshop", "Em oficina"],
  ["unknown", "Dados a completar"],
];
const date = (v: string) =>
  v
    ? new Date(v.length === 10 ? v + "T12:00:00" : v).toLocaleDateString(
        "pt-BR",
        { timeZone: "America/Sao_Paulo" },
      )
    : "A definir";
const finalized = (o: any) => ["reviewed", "completed"].includes(o.status);
export default function CustomerFleet() {
  const [clients, setClients] = useState<any[]>([]),
    [selectedClients, setSelectedClients] = useState<string[]>([]),
    [clientQuery, setClientQuery] = useState(""),
    [clientOpen, setClientOpen] = useState(false),
    [data, setData] = useState<any>(null),
    [error, setError] = useState(""),
    [loading, setLoading] = useState(true),
    [refresh, setRefresh] = useState(0),
    [filter, setFilter] = useState("all"),
    [query, setQuery] = useState(""),
    [expanded, setExpanded] = useState("");
  const [addingEquipment,setAddingEquipment]=useState<{customer?:{id:string;name:string};options:any[]}|null>(null),
    [openingEquipment,setOpeningEquipment]=useState(false),[message,setMessage]=useState("");
  async function openEquipment(customer?:{id:string;name:string}){
    setOpeningEquipment(true);setError("");setMessage("");
    try{
      const response=await apiFetch("/api/equipment-management?all=1"),body=await response.json();
      if(!response.ok)throw Error(body.error||"Não foi possível consultar os equipamentos.");
      setAddingEquipment({customer,options:(body.rows||[]).map((e:any)=>({id:String(e.id),name:e.name,detail:[e.model,e.serial,...(e.clients||[]).map((c:any)=>c.name)].filter(Boolean).join(" · ")}))});
    }catch(e){setError((e as Error).message);}finally{setOpeningEquipment(false);}
  }
  const client = selectedClients.join(",");
  useEffect(() => {
    const c = new AbortController();
    fetch("/api/customer-fleet", { signal: c.signal })
      .then(async (r) => {
        const b = await r.json();
        if (!r.ok) throw Error(b.error);
        setClients(b.clients);
        if (b.clients.length) setSelectedClients(previous=>previous.length?previous:[b.clients[0].id]);
        else setLoading(false);
      })
      .catch((e) => {
        if (e.name !== "AbortError") {
          setError(e.message);
          setLoading(false);
        }
      });
    return () => c.abort();
  }, [refresh]);
  useEffect(() => {
    if (!client) { setData(null); setLoading(false); return; }
    const c = new AbortController();
    setData(null);
    setLoading(true);
    setError("");
    setFilter("all");
    setExpanded("");
    fetch("/api/customer-fleet?customer=" + client, {
      signal: c.signal,
      cache: "no-store",
    })
      .then(async (r) => {
        const b = await r.json();
        if (!r.ok) throw Error(b.error);
        setData(b);
      })
      .catch((e) => {
        if (e.name !== "AbortError") setError(e.message);
      })
      .finally(() => {
        if (!c.signal.aborted) setLoading(false);
      });
    return () => c.abort();
  }, [client, refresh]);
  const machines: any[] = data?.machines || [],
    shown = machines.filter(
      (e) =>
        (filter === "all" || e.signal.key === filter) &&
        matchesSearch([e.name, e.serial, e.model, e.id]
          .join(" ")
          .toLocaleLowerCase("pt-BR"), query.toLocaleLowerCase("pt-BR")),
    );
  const events = machines
    .flatMap((m) =>
      m.operations
        .filter((o: any) => !finalized(o) && o.date)
        .map((o: any) => ({ ...o, machine: m.name })),
    )
    .sort((a, b) =>
      (a.date + (a.time || "")).localeCompare(b.date + (b.time || "")),
    );
  const attention = machines.filter((e) =>
    ["attention", "critical"].includes(e.signal.key),
  ).length;
  return (
    <div className="fleet-shell">
      <SiteHeader active="equipmentClients" moduleId="equipamentos" />
      {addingEquipment&&<EquipmentCreateDialog source="workshop" customer={addingEquipment.customer} equipmentOptions={addingEquipment.options} onClose={()=>setAddingEquipment(null)} onCreated={equipment=>{
        setAddingEquipment(null);setMessage(equipment.integrationPending?"Equipamento incluído. O vínculo com o cliente aguarda confirmação no M8.":"Equipamento incluído e vinculado ao cliente.");
        if(/^m8:[1-9]\d*$/.test(equipment.customerKey||""))setSelectedClients([equipment.customerKey.slice(3)]);
        setRefresh(value=>value+1);
      }}/>}
      <main className="fleet-page">
        <header className="fleet-heading">
          <div>
            <span className="fleet-eyebrow">CLIENTE / EQUIPAMENTO</span>
            <h1>Seu parque de máquinas, em um olhar.</h1>
            <p>
              Acompanhe a manutenção, planeje os próximos cuidados e consulte os
              serviços realizados.
            </p>
          </div>
          <div className="fleet-toolbar">
            <button type="button" disabled={openingEquipment} onClick={()=>void openEquipment()}><Plus size={17}/>{openingEquipment?"Consultando equipamentos…":"Cadastrar / incluir equipamento"}</button>
            <ModuleHeaderActions><button
              disabled={loading || !client}
              aria-label="Atualizar painel"
              title="Atualizar painel"
              onClick={() => setRefresh((x) => x + 1)}
            >
              <RefreshCw size={18} />
            </button></ModuleHeaderActions>
            <button disabled={loading || !data} onClick={() => window.print()}>
              <Printer size={17} />
              Imprimir painel
            </button>
          </div>
        </header>
        <div className="fleet-client-picker">
          <div className="fleet-client-multi" onBlur={e => {
            if (!e.currentTarget.contains(e.relatedTarget)) setClientOpen(false);
          }}>
            <label htmlFor="fleet-client-query">Clientes</label>
            <div className="fleet-client-field">
              {selectedClients.map(id => <span className="fleet-client-chip" key={id}>
                {clients.find(c => c.id === id)?.name || id}
                <button type="button" aria-label={"Remover cliente " + (clients.find(c => c.id === id)?.name || id)}
                  onClick={() => setSelectedClients(ids => ids.filter(value => value !== id))}>×</button>
              </span>)}
              <input id="fleet-client-query" role="combobox" aria-expanded={clientOpen} aria-controls="fleet-client-options"
                aria-autocomplete="list" placeholder="Digite o nome ou código do cliente"
                value={clientQuery} onFocus={() => setClientOpen(true)}
                onChange={e => {setClientQuery(e.target.value); setClientOpen(true);}}
                onKeyDown={e => {
                  if (e.key === "Escape") {setClientOpen(false); e.stopPropagation();}
                  if (e.key === "ArrowDown") {e.preventDefault(); setClientOpen(true); requestAnimationFrame(() => document.querySelector<HTMLButtonElement>("#fleet-client-options button")?.focus());}
                }}/>
              <button type="button" aria-label="Mostrar clientes" onClick={() => setClientOpen(!clientOpen)}><ChevronDown size={18}/></button>
            </div>
            {clientOpen && <div className="fleet-client-options" id="fleet-client-options" role="listbox" aria-label="Clientes disponíveis" aria-multiselectable="true">
              {clients.filter(c => matchesSearch(c.id + " " + c.name, clientQuery)).map(c =>
                <button type="button" role="option" aria-selected={selectedClients.includes(c.id)} key={c.id}
                  onClick={() => {setSelectedClients(ids => ids.includes(c.id) ? ids.filter(id => id !== c.id) : [...ids, c.id]); setQuery("");}}
                  onKeyDown={e => {
                    if (e.key === "Escape") {document.getElementById("fleet-client-query")?.focus(); setClientOpen(false); e.stopPropagation();}
                    if (e.key === "ArrowDown" || e.key === "ArrowUp") {e.preventDefault(); const target = e.key === "ArrowDown" ? e.currentTarget.nextElementSibling : e.currentTarget.previousElementSibling; (target as HTMLElement)?.focus();}
                  }}>
                  <span aria-hidden="true">{selectedClients.includes(c.id) ? "☑" : "☐"}</span>
                  {c.id} - {c.name} ({c.machines})
                </button>)}
              {!clients.some(c => matchesSearch(c.id + " " + c.name, clientQuery)) && <p>Nenhum cliente encontrado.</p>}
            </div>}
          </div>
          {selectedClients.length===1&&clients.some(c=>c.id===selectedClients[0])&&<button type="button" className="fleet-add-equipment" disabled={openingEquipment} onClick={()=>void openEquipment({id:"m8:"+selectedClients[0],name:clients.find(c=>c.id===selectedClients[0])!.name})}><Plus size={17}/>Incluir equipamento neste cliente</button>}
          <span>
            <ShieldCheck size={17} />
            Visão gerencial de manutenção
          </span>
        </div>
        {error && (
          <ActionNotice type="error" onClose={()=>setError('')}>{error}</ActionNotice>
        )}
        {message&&<ActionNotice type="success" onClose={()=>setMessage('')}>{message}</ActionNotice>}
        {loading && <p role="status">Carregando o parque de máquinas…</p>}
        {!loading && !client && <p className="fleet-empty">Selecione um ou mais clientes para consultar as máquinas.</p>}
        {data && (
          <>
            <section className="fleet-hero">
              <div>
                <span className="fleet-eyebrow">PANORAMA DOS CLIENTES</span>
                <h2>{clients.filter(c => selectedClients.includes(c.id)).map(c => c.name).join(" · ") || data.customer.name}</h2>
                <p>
                  {attention
                    ? `${attention} ${attention === 1 ? "máquina precisa" : "máquinas precisam"} de atenção no planejamento de manutenção.`
                    : "Nenhuma pendência preventiva identificada nos dados disponíveis."}
                </p>
                <small>
                  Atualizado em{" "}
                  {new Date(data.updatedAt).toLocaleString("pt-BR", {
                    timeZone: "America/Sao_Paulo",
                  })}
                </small>
              </div>
              <div className="fleet-total">
                <Factory size={30} />
                <strong>{machines.length}</strong>
                <span>máquinas acompanhadas</span>
              </div>
            </section>
            <nav className="fleet-signals" aria-label="Situação das máquinas">
              {signals.map(([key, label]) => (
                <button
                  key={key}
                  className={"fleet-count " + key}
                  aria-pressed={filter === key}
                  onClick={() => setFilter(key)}
                >
                  <span>
                    <i />
                    {label}
                  </span>
                  <strong>
                    {key === "all"
                      ? machines.length
                      : machines.filter((m) => m.signal.key === key).length}
                  </strong>
                  <small>
                    Ver máquinas <ArrowUpRight size={13} />
                  </small>
                </button>
              ))}
            </nav>
            <div className="fleet-body">
              <section>
                <div className="fleet-section-heading">
                  <div>
                    <h2>Máquinas e cuidados</h2>
                    <p>
                      O farol reflete os registros de manutenção, não a operação
                      em tempo real.
                    </p>
                  </div>
                  <label className="fleet-search">
                    <Search size={17} />
                    <input
                      aria-label="Buscar máquina"
                      placeholder="Máquina, modelo ou série"
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                    />
                  </label>
                </div>
                <div className="fleet-machines">
                  {shown.map((m) => (
                    <article
                      className={"fleet-machine " + m.signal.key}
                      key={m.id}
                    >
                      <div className="fleet-machine-top">
                        <span className={"fleet-badge " + m.signal.key}>
                          <i />
                          {m.signal.label}
                        </span>
                        <small>Equipamento {m.id}</small>
                      </div>
                      <h3>{m.name}</h3><EquipmentEditButton id={String(m.id)} onSaved={()=>setRefresh(value=>value+1)}/>
                      <p className="fleet-identity">
                        {m.brand || "Marca não informada"} ·{" "}
                        {m.model || "Modelo não informado"}
                        <br />
                        Série: {m.serial || "Não informada"}
                      </p>
                      <p className="fleet-reason">{m.signal.reason}</p>
                      <div className="fleet-machine-facts">
                        <div>
                          <CalendarDays size={16} />
                          <span>
                            Próxima preventiva
                            <strong>
                              {m.nextDue
                                ? date(m.nextDue)
                                : "Previsão não disponível"}
                            </strong>
                          </span>
                        </div>
                        <div>
                          <FileText size={16} />
                          <span>
                            OSs em aberto
                            <strong>
                              {m.openOrders.length
                                ? m.openOrders
                                    .map((o: any) => "OS " + o.number)
                                    .join(" · ")
                                : "Nenhuma OS pendente"}
                            </strong>
                          </span>
                        </div>
                        {m.workshop && (
                          <div>
                            <Wrench size={16} />
                            <span>
                              Oficina<strong>{m.workshop.label}</strong>
                              <small>
                                Entrega prevista: {date(m.workshop.expectedAt)}
                              </small>
                            </span>
                          </div>
                        )}
                      </div>
                      <button
                        className="fleet-expand"
                        aria-expanded={expanded === m.id}
                        onClick={() =>
                          setExpanded(expanded === m.id ? "" : m.id)
                        }
                      >
                        Programações e manutenções <ChevronDown size={17} />
                      </button>
                      <div
                        className={
                          "fleet-machine-detail " +
                          (expanded === m.id ? "is-open" : "")
                        }
                      >
                        <h4>Programações</h4>
                        {m.operations
                          .filter((o: any) => !finalized(o))
                          .map((o: any) => (
                            <div className="fleet-history-row" key={o.id}>
                              <CalendarDays size={16} />
                              <div>
                                <strong>
                                  {o.description || "Atendimento programado"}
                                </strong>
                                <p>
                                  {date(o.date)} {o.time || ""} · OS{" "}
                                  {o.order_number}
                                </p>
                                <small>
                                  {o.status === "executing"
                                    ? "Em execução"
                                    : o.status === "awaiting_review"
                                      ? "Executado · aguardando revisão"
                                      : "Em programação"}
                                </small>
                              </div>
                            </div>
                          ))}
                        {!m.operations.some((o: any) => !finalized(o)) && (
                          <p>Nenhuma programação registrada.</p>
                        )}
                        <h4>Manutenções executadas</h4>
                        {m.operations.filter(finalized).map((o: any) => (
                          <div className="fleet-history-row" key={o.id}>
                            <CheckCircle2 size={16} />
                            <div>
                              <strong>
                                {o.description || "Manutenção realizada"}
                              </strong>
                              <p>
                                {date(o.ends_at || o.date)} · OS{" "}
                                {o.order_number}
                              </p>
                              {o.report ? (
                                <a
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  href={
                                    "/api/service-scheduling/checklist-pdf?mode=summary&operationId=" +
                                    o.id
                                  }
                                >
                                  <Printer size={15} />
                                  Relatório de manutenção (PDF)
                                </a>
                              ) : (
                                <small>Relatório técnico não disponível.</small>
                              )}
                            </div>
                          </div>
                        ))}
                        {!m.operations.some(finalized) && (
                          <p>Nenhuma manutenção revisada registrada.</p>
                        )}
                      </div>
                    </article>
                  ))}
                </div>
                {!shown.length && (
                  <div className="fleet-empty">
                    <Factory size={30} />
                    <h3>Nenhuma máquina nesta seleção</h3>
                    <p>
                      Altere o farol ou a busca para consultar outros
                      equipamentos.
                    </p>
                  </div>
                )}
              </section>
              <aside className="fleet-agenda">
                <span className="fleet-eyebrow">PLANEJE-SE</span>
                <h2>
                  <CalendarDays size={21} />
                  Próximos cuidados
                </h2>
                <p>Programações e preventivas do parque completo.</p>
                {events.slice(0, 6).map((o) => (
                  <div className="fleet-agenda-item" key={o.id}>
                    <span className="fleet-agenda-date">
                      {date(o.date)} {o.time || ""}
                    </span>
                    <strong>{o.machine}</strong>
                    <p>
                      {o.description || "Atendimento"} · OS {o.order_number}
                    </p>
                  </div>
                ))}
                {!events.length && (
                  <p className="fleet-empty-note">
                    Nenhum atendimento com data programada.
                  </p>
                )}
                <h3>Preventivas previstas</h3>
                {machines
                  .filter((m) => m.nextDue)
                  .sort((a, b) => a.nextDue.localeCompare(b.nextDue))
                  .slice(0, 6)
                  .map((m) => (
                    <button
                      className="fleet-agenda-preventive"
                      key={m.id}
                      onClick={() => {
                        setQuery(m.id);
                        setFilter("all");
                        setExpanded(m.id);
                      }}
                    >
                      <span>{date(m.nextDue)}</span>
                      <strong>{m.name}</strong>
                      <ArrowUpRight size={16} />
                    </button>
                  ))}
                {!machines.some((m) => m.nextDue) && (
                  <p className="fleet-empty-note">
                    Previsões ainda não disponíveis.
                  </p>
                )}
                <div className="fleet-note">
                  <Activity size={19} />
                  <p>
                    Dados incompletos aparecem em cinza. “Em dia” indica
                    ausência de pendências nos registros disponíveis.
                  </p>
                </div>
              </aside>
            </div>
          </>
        )}
        {!loading && !data && !error && (
          <p>Nenhum cliente com máquinas vinculadas disponível.</p>
        )}
      <ReportBrandFooter title="Equipamentos do cliente · Gestão Integrada"/></main>
    </div>
  );
}
