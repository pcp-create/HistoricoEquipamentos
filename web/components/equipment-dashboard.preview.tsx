"use client";
import EquipmentEditButton from "./equipment-edit-button";
import ActionNotice from "./action-notice";
import {equipmentForActivity, type EquipmentActivity} from "@/lib/equipment-management/activity-filter";
import {rentalExportRows} from "@/lib/equipment-management/rental-export";
import "./equipment-activity.css";
import "./equipment-operation.css";
import {EquipmentOccurrenceHistory} from "./equipment-occurrences";
import "./rental-equipment.css";
import RentalRatingFilter from "./rental-rating-filter";
import { matchesSearch } from "@/lib/filters";

import { orderPreventivePlans, nextPreventivePlanId } from "@/lib/equipment-management/plan-order";
import { rentalEquipmentType, rentalSpecifications, rentalSpecificationRanges, rentalPcmRanges, matchesRentalSpecification, type RentalSpecification } from "@/lib/equipment-management/rental-specifications";
import CopyPreventivePlan from "./copy-preventive-plan";
import { operationNumber } from "@/lib/service-scheduling/operation-number";
import SaveActionIcon from "./save-action-icon";
import EquipmentDetailsDrawer from "./equipment-details-drawer";
import OrderDetailLink from "./order-detail-link";
import CreateLinkedTask from "./create-linked-task";
import { apiFetch, cachedEquipmentList } from "@/lib/client-api-cache";
import { fold } from "@/lib/filters";
import { Fragment, useEffect, useRef, useState } from "react";
import {
  Settings2,
  Wind,
  Gauge,
  Plus,
  Pencil,
  Archive,
  Wrench,
  ArrowLeft,
  Eye,
  ChevronDown,
  Download,
} from "lucide-react";
import PreventivePlanItems from "./preventive-plan-items";
import PreventivePlanOpportunity from "./preventive-plan-opportunity";
import { OrderDetails } from "./dashboard";
import MaterialPhoto from "./material-photo";
import { EquipmentTaskProvider, EquipmentTaskLinks } from "./tasks-dashboard";
import SiteHeader from "./site-header";
import {equipmentSections, type EquipmentSection} from "@/lib/equipment-sections";
import {
  emptyOperating,
  estimateCurrentMeter,
  parsePlan,
  parseOperating,
  predict,
  brazilToday,
} from "@/lib/equipment-management/planning";
import { companyName } from "@/lib/company-names";
const api = async (url: string, options?: RequestInit) => {
  const r = await apiFetch("/api/equipment-management" + url, options);
  if (r.status === 401) {
    window.location.assign(
      "/login?next=" +
        encodeURIComponent(window.location.pathname + window.location.search),
    );
    throw Error("Sessão expirada.");
  }
  const b = await r.json();
  if (!r.ok) throw Error(b.error || "Falha na operação.");
  return b;
};
const date = (v: string | null) =>
  !v
    ? "—"
    : v.length === 10
      ? v.split("-").reverse().join("/")
      : new Date(v).toLocaleDateString("pt-BR", {
          timeZone: "America/Sao_Paulo",
        });
const qty = (n: number | null) =>
  n == null ? "—" : n.toLocaleString("pt-BR", { maximumFractionDigits: 1 });
const statuses: Record<string, string> = {
  overdue: "Vencida (estimativa)",
  due: "Limite atingido",
  soon: "Próximos 30 dias",
  incomplete: "Dados incompletos",
  scheduled: "Programada",
  none: "Sem plano",
};
const emptyPlan = {
  m8Identifier: "",
  name: "",
  hours: "",
  months: "",
  lastDate: "",
  lastMeter: "",
  lastOrder: "",
  notes: "",
};
function Forecast({ value }: { value: any }) {
  if (value?.coveredBy) return <><span className="equipment-status">Incluída em {value.coveredBy.name}</span><small>Tratativa única pela revisão maior. O histórico deste plano é preservado.</small></>;
  return !value ? (
    <span className="muted">Sem plano</span>
  ) : (
    <>
      <span className={`equipment-status equipment-${value.status}`}>
        {value.neverPerformed && value.incomplete && value.hoursDate ? "Previsão por horas" : statuses[value.status]}
      </span>
      <small>
        {value.due ? date(value.due) : "Preencha os dados do plano"}
      </small>
      {value.projectedAfter && <small>Próxima revisão própria após {value.projectedAfter.name}, prevista para {date(value.projectedAfter.date)}. Será recalculada na realização.</small>}
      {value.days != null && (
        <small>
          {value.days < 0
            ? `${Math.abs(value.days)} dias após a previsão`
            : value.days === 0
              ? "Hoje"
              : `Em ${value.days} dias`}
        </small>
      )}
      {value.neverPerformed && value.missingMonthReference && <small>Prazo por meses sem referência: informe a data de início de operação.</small>}
      {value.incomplete && value.due && !value.neverPerformed && (
        <small>Previsão parcial: falta calcular outro limite</small>
      )}
    </>
  );
}
function EquipmentPhoto({ id, name, allowAddPhotos }: { id: string; name: string; allowAddPhotos: boolean }) {
  const container = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { rootMargin: "100px" },
    );
    if (container.current) observer.observe(container.current);
    return () => observer.disconnect();
  }, []);
  return (
    <div ref={container} className="equipment-photo-slot">
      {visible && (
        <MaterialPhoto id={id} name={name} companies={[1, 2, 27404, 29164, 29165]} compact allowAddPhotos={allowAddPhotos} />
      )}
    </div>
  );
}
function RentalBadge({ status, compact = false }: { status: any; compact?: boolean }) {
  if (!status) return null;
  return (
    <span className="equipment-rental-context">
      <span
        className={`equipment-rental-state rental-${status.key}`}
        title={
          status.order
            ? `OS ${status.order} · ${companyName(status.company)} · Situação conforme última sincronização`
            : "Sem empenho ativo identificado na base sincronizada"
        }
      >
        {status.label}
      </span>
      {status.stockNote && (
        <span className="equipment-stock-note">· {status.stockNote}</span>
      )}
      {!compact && status.order && status.key !== "available" && (
        <span
          className="equipment-rental-customer"
          title={`Cliente da OS ${status.order}`}
        >
          · {status.customer || "Cliente não informado na OS"}
        </span>
      )}
      {status.contract && (
        <span className="equipment-contract">
          <span>
            Início: <b>{date(status.contract.start)}</b> · Fim:{" "}
            <b>{date(status.contract.end)}</b>
            {status.contract.duration != null &&
              ` · Vigência: ${status.contract.duration} dias`}
          </span>
          <span>
            <span
              className={`equipment-contract-status contract-${status.contract.key}`}
            >
              {status.contract.label}
            </span>
            {status.contract.remaining != null && (
              <span
                className={
                  status.contract.remaining >= 0 &&
                  status.contract.remaining <= 5
                    ? "equipment-contract-urgent"
                    : undefined
                }
              >
                {" "}
                ·{" "}
                {status.contract.remaining < 0
                  ? `Vencido há ${Math.abs(status.contract.remaining)} dias`
                  : status.contract.remaining === 0
                    ? "Vence hoje"
                    : `Faltam ${status.contract.remaining} dias`}
              </span>
            )}
          </span>
        </span>
      )}
    </span>
  );
}
function OrderLink({id,company,equipment}:{id:string;company?:number;equipment?:string}){
  return <OrderDetailLink id={String(id)} company={company} equipment={equipment}/>;
}
export default function EquipmentDashboard({section}:{section?:EquipmentSection}) {
  const sectionInfo = section ? equipmentSections[section] : null;
  const [previewEquipment, setPreviewEquipment] = useState("");
  const [equipmentView, setEquipmentView] = useState(section === "clientes" ? "clients" : "list");
  const [expandedClients, setExpandedClients] = useState<Set<string>>(new Set());
  const [loaded, setResult] = useState<any>(null),
    [error, setError] = useState(""),
    [saveError, setSaveError] = useState(""),
    [message, setMessage] = useState("");
  const [activityBusy,setActivityBusy]=useState('');
  const [exporting,setExporting]=useState(false);
  const [equipmentActivity,setEquipmentActivity]=useState("active");
  const [internalId, setInternalId] = useState("");
  const [query, setQuery] = useState(""),
    [ownership, setOwnership] = useState(""),
    [equipmentTab, setEquipmentTab] = useState(section === "locacao" ? "rental" : "all"),
    [rentalStatus, setRentalStatus] = useState<string[]>([]),
    [contractStatus, setContractStatus] = useState(""),
    [contractType, setContractType] = useState("all"),
    [state, setState] = useState(""),
    [page, setPage] = useState(1),
    [refresh, setRefresh] = useState(0),
    [loading, setLoading] = useState(false);
  useEffect(()=>{const refreshList=()=>setRefresh(value=>value+1);window.addEventListener('equipment-created',refreshList);return ()=>window.removeEventListener('equipment-created',refreshList);},[]);
  const [orderSelection, setOrderSelection] = useState<{
    company_id: number;
    id: string;
    number: string;
  } | null>(null);
  const [quotePlan, setQuotePlan] = useState<any>(null);
  const initialPlan = useRef("");
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (/^[1-9]\d{0,17}$/.test(params.get("equipment") || "")) {
      initialPlan.current = params.get("plan") || "";
      setSelected(params.get("equipment")!);
    }
  }, []);
  const [selected, setSelected] = useState(""),
    [detail, setDetail] = useState<any>(null),
    [detailLoading, setDetailLoading] = useState(false),
    [saving, setSaving] = useState(false);
  const [operating, setOperating] = useState<any>(emptyOperating),
    [plan, setPlan] = useState<any>(null),
    [planEdit, setPlanEdit] = useState<any>(null),
    [maintenance, setMaintenance] = useState<any>(null);
  let currentMeter: number | null = null;
  try {
    currentMeter = estimateCurrentMeter(
      parseOperating(operating),
      undefined,
      detail?.equipment?.usage,
    );
  } catch {}
  const [equipmentType,setEquipmentType] = useState("");
  const [specFilters, setSpecFilters] = useState({hp:"",pcm:"",pressure:""});
  const specificationFields: [RentalSpecification,string][] = [["hp","Potência (HP)"],["pcm","Vazão (PCM)"],["pressure","Pressão"]];
  const specificationRows = (loaded?.rows || []).filter((e:any) => e.rental && (equipmentTab !== "status" || ["rented","loaned"].includes(e.rentalStatus?.key)));
  const specificationOptions = (key:RentalSpecification): string[] => [...new Set<string>(specificationRows.map((e:any)=>rentalSpecifications(e.name)[key]).filter(Boolean))].sort((a,b)=>parseFloat(a)-parseFloat(b)||a.localeCompare(b));
  const equipmentTypeOptions: string[] = [...new Set<string>((loaded?.rows || []).filter((e:any)=>equipmentTab === "all" || e.rental).map((e:any)=>rentalEquipmentType(e.name)))].sort((a,b)=>a.localeCompare(b,"pt-BR"));
  const rentalOnly = equipmentTab !== "all";
  const baseRows = (loaded?.rows || []).map((e: any) => equipmentForActivity(e, equipmentActivity as EquipmentActivity)).filter(
    (e: any) =>
      !!e &&
      (equipmentTab === "all" || specificationFields.every(([key]) => matchesRentalSpecification(rentalSpecifications(e.name)[key], specFilters[key], key))) &&
      (!internalId.trim() || String(e.internal_code ?? "").trim() === internalId.trim()) &&
      (!equipmentType || rentalEquipmentType(e.name) === equipmentType) &&
      (!ownership || e.ownership === ownership) &&
      (!state ||
        (state === "none" ? !e.plans : e.forecast?.status === state)) &&
      (!query.trim() ||
        matchesSearch(fold(
          [
            e.id,
            e.rental ? e.internal_code : "",
            e.name,
            e.model,
            e.serial,
            e.brand,
            e.rentalStatus?.customer,
            e.rentalStatus?.label,
            e.rentalStatus?.contract?.label,
            e.rentalStatus?.stockNote,
            ...(e.clients || []).map((c: any) => c.name || c.id),
          ].join(" "),
        ), fold(query.trim()))),
  );
  const rentalRows = baseRows.filter((e: any) => e.rental);
  const rentalOptions = [
    ["", "Todos"],
    ["available", "Disponível"],
    ["unavailable", "Indisponível"],
    ["in_review", "Em Revisão"],
    ["in_workshop", "Em Oficina"],
    ["rented", "Locado"],
    ["loaned", "Emprestado"],
    ["reserved", "Reservado"],
    ["sold", "Vendido"],
  ].map(([key, label]) => ({
    key,
    label,
    count: rentalRows.filter((e: any) => key ? e.rentalStatus?.key === key : e.rentalStatus?.key !== "sold")
      .length,
  }));
  const contractFilterVisible = equipmentTab === "status";
  const contractRows = rentalRows.filter((e: any) =>
    ["rented", "loaned"].includes(e.rentalStatus?.key),
  );
  const contractTypeOptions = [
    ["all", "Todos"],
    ["rented", "Locados"],
    ["loaned", "Emprestados"],
  ].map(([key, label]) => ({
    key,
    label,
    count: contractRows.filter(
      (e: any) => key === "all" || e.rentalStatus.key === key,
    ).length,
  }));
  const typedContractRows = contractRows.filter(
    (e: any) => contractType === "all" || e.rentalStatus.key === contractType,
  );
  const contractOptions = [
    ["all", "Todos"],
    ["current", "Dentro do prazo"],
    ["soon", "Próximo do vencimento"],
    ["overdue", "Vencido"],
    ["incomplete", "Conferir datas"],
  ].map(([key, label]) => ({
    key,
    label,
    count: typedContractRows.filter(
      (e: any) =>
        key === "all" || (e.rentalStatus.contract?.key || "incomplete") === key,
    ).length,
  }));
  const [planTab, setPlanTab] = useState("plan");
  const filteredRows = baseRows.filter((e: any) => {
    if (equipmentTab === "all") return true;
    if (!e.rental) return false;
    if (equipmentTab === "rental")
      return !rentalStatus.length || rentalStatus.includes(e.rentalStatus?.key);
    return (
      ["rented", "loaned"].includes(e.rentalStatus?.key) &&
      (contractType === "all" || e.rentalStatus.key === contractType) &&
      (!contractStatus ||
        contractStatus === "all" ||
        (e.rentalStatus.contract?.key || "incomplete") === contractStatus)
    );
  });
  if (rentalOnly) {
    filteredRows.sort((a: any, b: any) => {
      const aDays = a.rentalStatus?.contract?.remaining;
      const bDays = b.rentalStatus?.contract?.remaining;
      if (aDays == null) return bDays == null ? 0 : 1;
      if (bDays == null) return -1;
      return aDays - bDays;
    });
  }
  async function exportRentalExcel(){
    if(!filteredRows.length||exporting)return;
    setExporting(true);setError('');
    try{
      const XLSX=await import('xlsx'),book=XLSX.utils.book_new(),sheet=XLSX.utils.json_to_sheet(rentalExportRows(filteredRows));
      sheet['!cols']=[12,14,50,18,20,18,18,35,24,18,18,16,22,16,24,24,20,16,18,28,18,32].map(wch=>({wch}));
      XLSX.utils.book_append_sheet(book,sheet,'Equipamentos');
      XLSX.writeFile(book,'equipamentos-locacao.xlsx',{compression:true});
    }catch{setError('Não foi possível exportar os equipamentos para Excel. Tente novamente.');}
    finally{setExporting(false);}
  }
  const groups = new Map<string, {id: string; name: string; city?: string; state?: string; document?: string; equipment: any[]}>();
  for (const equipment of filteredRows) {
    const clients = equipment.clients?.length ? equipment.clients : [{id: "unassigned", name: "Sem cliente vinculado"}];
    for (const client of clients) {
      const key = String(client.id);
      if (!groups.has(key)) groups.set(key, {id: key, name: client.name || `Cliente ${key}`, city: client.city, state: client.state, document: client.document, equipment: []});
      const group = groups.get(key)!;
      if (!group.equipment.some(item => item.id === equipment.id)) group.equipment.push(equipment);
    }
  }
  const clientGroups = [...groups.values()].sort((a,b) => a.name.localeCompare(b.name, "pt-BR"));
  const pages = Math.max(1, Math.ceil((equipmentView === "clients" ? clientGroups.length : filteredRows.length) / 30));
  const currentPage = Math.min(page, pages);
  const displayRows = equipmentView === "clients"
    ? clientGroups.slice((currentPage - 1) * 30, currentPage * 30).flatMap(group => [
        {group, key: `client:${group.id}`},
        ...(expandedClients.has(group.id) ? group.equipment.map(e => ({...e, key: `${group.id}:${e.id}`})) : []),
      ])
    : filteredRows.slice((currentPage - 1) * 30, currentPage * 30);
  const result = loaded
    ? {
        ...loaded,
        rows: filteredRows.slice((currentPage - 1) * 30, currentPage * 30),
        page: currentPage,
        pages,
        total: filteredRows.length,
        counts: {
          equipment: filteredRows.length,
          overdue: filteredRows.filter((e: any) =>
            ["overdue", "due"].includes(e.forecast?.status),
          ).length,
          soon: filteredRows.filter((e: any) => e.forecast?.status === "soon")
            .length,
          unplanned: filteredRows.filter((e: any) => !e.plans).length,
        },
      }
    : null;
  const applyDetail = (d: any) => {
    setDetail(d);
    setOperating({ ...emptyOperating, ...d.settings.document });
    if (initialPlan.current) {
      const p = d.plans.find((p: any) => p.id === initialPlan.current);
      if (p) {
        setPlan({ ...p.document });
        setPlanEdit(p); setPlanTab("plan");
      }
      initialPlan.current = "";
    }
  };
  useEffect(() => {
    const cached = cachedEquipmentList();
    if (cached) {
      setResult(cached);
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    setLoading(true);
    const timer = setTimeout(() => {
      api(
        "?" +
          new URLSearchParams({
            all: "1",
          }),
        { signal: controller.signal },
      )
        .then(setResult)
        .catch((e) => {
          if (!controller.signal.aborted) setError(e.message);
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoading(false);
        });
    }, 300);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [refresh]);
  useEffect(() => setPage(1), [query, ownership, state]);
  useEffect(() => {
    if (!selected) {
      setDetail(null);
      return;
    }
    const controller = new AbortController();
    setDetailLoading(true);
    setDetail(null);
    setSaveError("");
    setPlan(null);
    setMaintenance(null);
    setError("");
    api("?id=" + selected, { signal: controller.signal })
      .then((d) => {
        if (!controller.signal.aborted) applyDetail(d);
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(e.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setDetailLoading(false);
      });
    return () => controller.abort();
  }, [selected]);
  async function changeEquipmentActivity(row:any){
    if(activityBusy)return;
    const inactive=!!row.inactivation;
    let reason='';
    if(inactive){if(!window.confirm(`Reativar o equipamento ${row.name}?`))return;}
    else{const value=window.prompt(`Informe o motivo da inativação de ${row.name}. O status e o motivo serão enviados aos vínculos no ERP M8.`);if(value===null)return;reason=value.trim();if(!reason){setError('Informe o motivo da inativação.');return;}}
    setActivityBusy(String(row.id));setError('');setMessage('');
    try{
      const current=await api('?id='+row.id,{cache:'reload'});
      await api('',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({equipment:String(row.id),action:inactive?'reactivate':'inactivate',version:current.settings.version,document:{reason}})});
      setRefresh(value=>value+1);setMessage(inactive?'Solicitação de reativação registrada. Confira a confirmação de integração no detalhe.':'Inativação registrada. Confira a confirmação de integração no detalhe.');
    }catch(e){setError((e as Error).message);}finally{setActivityBusy('');}
  }
  async function save(action: string, document: any, existing?: any) {
    setSaving(true);
    setSaveError("");
    setError("");
    setMessage("");
    try {
      await api("", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          equipment: selected,
          action,
          document,
          id: existing?.id || null,
          version:
            ["settings","inactivate","reactivate","meter_correction"].includes(action)
              ? detail.settings.version
              : (existing?.version ?? null),
        }),
      });
      const d = await api("?id=" + selected);
      applyDetail(d);
      setPlan(null);
      setMaintenance(null);
      setRefresh((n) => n + 1);
      setMessage(
        action === "maintenance"
          ? "Manutenção registrada. Previsão do plano atualizada."
          : "Informações salvas.",
      );
    } catch (e) {
      setSaveError((e as Error).message);
    } finally {
      setSaving(false);
    }
  }
  let preview: any = null;
  if (plan) {
    try {
      preview = predict(
        parsePlan(plan),
        parseOperating(operating),
        undefined,
        detail?.equipment?.usage,
      );
    } catch {}
  }
  const planEditor = plan ? (<form
                      className="equipment-editor"
                      onSubmit={(e) => {
                        e.preventDefault();
                        save("plan", plan, planEdit);
                      }}
                    >
                      <fieldset disabled={saving}>
                        <legend>
                          {planEdit
                            ? "Editar plano"
                            : "Novo plano de preventiva"}
                        </legend>
                        <nav className="preventive-editor-tabs" aria-label="Edição do plano">
                          {[["plan","Plano"],["material","Produtos"],["service","Serviços"]].map(([key,label]) => <button type="button" key={key} aria-current={planTab === key ? "page" : undefined} onClick={() => setPlanTab(key)}>{label}</button>)}
                        </nav>
                        <div className="equipment-form-grid" hidden={planTab !== "plan"}>
                          <label className="equipment-wide">
                            Serviço / nome do plano
                            <input
                              required
                              maxLength={160}
                              value={plan.name}
                              placeholder="Ex.: Preventiva 4.000 horas"
                              onChange={(e) =>
                                setPlan({ ...plan, name: e.target.value })
                              }
                            />
                          </label>
                          <label className="equipment-wide">Identificador M8 / tipo de atendimento
                            <select value={plan.m8Identifier||""} onChange={e=>setPlan({...plan,m8Identifier:e.target.value})}>
                              <option value="">Não vinculado</option>
                              {plan.m8Identifier&&!(detail.attendanceTypes||[]).includes(plan.m8Identifier)&&<option value={plan.m8Identifier}>{plan.m8Identifier}</option>}
                              {(detail.attendanceTypes||[]).map((name:string)=><option key={name} value={name}>{name}</option>)}
                            </select>
                          </label>
                          <label>
                            Intervalo em horas
                            <input
                              type="number"
                              min="0.001"
                              max="1000000"
                              step="0.001"
                              value={plan.hours ?? ""}
                              onChange={(e) =>
                                setPlan({ ...plan, hours: e.target.value })
                              }
                            />
                          </label>
                          <label>
                            Intervalo em meses
                            <input
                              type="number"
                              min="1"
                              max="1200"
                              value={plan.months ?? ""}
                              onChange={(e) =>
                                setPlan({ ...plan, months: e.target.value })
                              }
                            />
                          </label>
                          <label>
                            Data da última intervenção
                            <input
                              type="date"
                              max={brazilToday()}
                              value={plan.lastDate}
                              onChange={(e) =>
                                setPlan({ ...plan, lastDate: e.target.value })
                              }
                            />
                          </label>
                          <label>
                            Horímetro na última intervenção (0 sem data = nunca realizada)
                            <input
                              type="number"
                              min="0"
                              max="100000000"
                              step="0.001"
                              value={plan.lastMeter ?? ""}
                              onChange={(e) =>
                                setPlan({ ...plan, lastMeter: e.target.value })
                              }
                            />
                          </label>
                          <label>
                            Última OS vinculada (opcional)
                            <input
                              inputMode="numeric"
                              maxLength={18}
                              value={plan.lastOrder}
                              onChange={(e) =>
                                setPlan({ ...plan, lastOrder: e.target.value })
                              }
                            />
                          </label>
                          <label className="equipment-wide">
                            Peças, serviços e condições do plano
                            <textarea
                              rows={3}
                              maxLength={3000}
                              value={plan.notes}
                              onChange={(e) =>
                                setPlan({ ...plan, notes: e.target.value })
                              }
                            />
                          </label>
                        </div>
                        <div hidden={planTab === "plan"}>
                        <PreventivePlanItems
                          viewKind={planTab === "service" ? "service" : "material"}
                          equipment={detail.equipment}
                          clients={detail.quoteClients || detail.clients}
                          items={plan.items || []}
                          disabled={saving}
                          onChange={(items) => setPlan({ ...plan, items })}
                        />
                        </div>
                        <p className="muted" hidden={planTab !== "plan"}>
                          Intervalos são contados desde a última intervenção
                          deste plano. Pode salvar sem a data ou leitura
                          inicial, mas a previsão ficará incompleta. Se este for
                          o primeiro serviço, informe a data e leitura de início
                          de operação como referência.
                        </p>
                        {planTab === "plan" && preview && (
                          <div className="equipment-preview">
                            <b>Prévia com os dados preenchidos</b>
                            <Forecast value={preview} />
                            <small>
                              Salve a operação acima para usar esse regime no
                              cálculo definitivo.
                            </small>
                          </div>
                        )}
                        <div className="catalog-editor-actions">
                          <button className="catalog-save-button" aria-label="Salvar plano" title="Salvar plano"><SaveActionIcon /> Salvar plano</button>
                          <button
                            type="button"
                            className="catalog-cancel-button"
                            onClick={() => setPlan(null)}
                          >
                            Cancelar
                          </button>
                        </div>
                      </fieldset>
                    </form>) : null;
  const maintenanceEditor = maintenance ? (<form
                      className="equipment-editor"
                      onSubmit={(e) => {
                        e.preventDefault();
                        save(
                          "maintenance",
                          {
                            date: maintenance.date,
                            meter: maintenance.meter,
                            order: maintenance.order,
                            notes: maintenance.notes,
                          },
                          maintenance.plan,
                        );
                      }}
                    >
                      <fieldset disabled={saving}>
                        <legend>
                          Manutenção realizada ·{" "}
                          {maintenance.plan.document.name}
                        </legend>
                        <div className="equipment-form-grid">
                          <label>
                            Data da intervenção
                            <input
                              required
                              type="date"
                              max={brazilToday()}
                              value={maintenance.date}
                              onChange={(e) =>
                                setMaintenance({
                                  ...maintenance,
                                  date: e.target.value,
                                })
                              }
                            />
                          </label>
                          <label>
                            Horímetro da intervenção
                            <input
                              required={!!maintenance.plan.document.hours}
                              type="number"
                              min="0"
                              step="0.001"
                              max="100000000"
                              value={maintenance.meter}
                              onChange={(e) =>
                                setMaintenance({
                                  ...maintenance,
                                  meter: e.target.value,
                                })
                              }
                            />
                          </label>
                          <label>
                            OS vinculada (opcional)
                            <input
                              inputMode="numeric"
                              value={maintenance.order}
                              maxLength={18}
                              onChange={(e) =>
                                setMaintenance({
                                  ...maintenance,
                                  order: e.target.value,
                                })
                              }
                            />
                          </label>
                          <label className="equipment-wide">
                            Observações
                            <textarea
                              rows={3}
                              maxLength={3000}
                              value={maintenance.notes}
                              onChange={(e) =>
                                setMaintenance({
                                  ...maintenance,
                                  notes: e.target.value,
                                })
                              }
                            />
                          </label>
                        </div>
                        <p className="muted">
                          Reinicia somente este plano a partir da data e leitura
                          informadas. Os demais planos permanecem com suas
                          próprias intervenções.
                        </p>
                        <div className="catalog-editor-actions">
                          <button className="catalog-save-button">
                            <Wrench size={15} /> Registrar manutenção
                          </button>
                          <button
                            type="button"
                            className="catalog-cancel-button"
                            onClick={() => setMaintenance(null)}
                          >
                            Cancelar
                          </button>
                        </div>
                      </fieldset>
                    </form>) : null;
  return (
    <EquipmentTaskProvider>
      <SiteHeader active={section === "preventivas" ? "equipmentPreventives" : section === "locacao" ? "equipmentRental" : section === "clientes" ? "equipmentClients" : "equipment"} email={result?.email} />
      <main className={`equipment-page catalog-settings${rentalOnly ? " rental-fleet-page" : ""}`}>
        <section className="manual-card">
          <h1>{sectionInfo?.title || "Equipamentos"}</h1>
          {(!section||section==="preventivas")&&<nav className="catalog-editor-actions" aria-label="Controles"><a href="/equipamentos/preventivas" aria-current="page">Controle de Manutenções</a><a href="/equipamentos/inspecoes">Controle de Inspeções</a></nav>}

          <p>
            {sectionInfo?.description || "Clientes, histórico de OS e planejamento de preventivas dos equipamentos cadastrados."}
          </p>
          {section === "clientes" && <p className="equipment-group-hint">Expanda um cliente para consultar suas máquinas. Os vínculos são agrupados pelo ID do cliente; equipamentos compartilhados aparecem em cada vínculo.</p>}
          <div className={`equipment-counters${section === "preventivas" ? " equipment-preventive-counters" : ""}`}>
            {(section === "locacao" ? [
              ["Frota de locação", loaded ? rentalRows.length : null],
              ["Disponíveis", loaded ? rentalRows.filter((e:any)=>e.rentalStatus?.key === "available").length : null],
              ["Locados / emprestados", loaded ? rentalRows.filter((e:any)=>["rented","loaned"].includes(e.rentalStatus?.key)).length : null],
              ["Em revisão", loaded ? rentalRows.filter((e:any)=>e.rentalStatus?.key === "in_review").length : null],
            ] : [
              ["Equipamentos", result?.counts.equipment],
              ["Vencidas / limite atingido", result?.counts.overdue],
              ["Próximos 30 dias", result?.counts.soon],
              ["Sem plano", result?.counts.unplanned],
            ]).map(([label, value],index) => (
              <div key={label} className={section === "preventivas" ? `equipment-preventive-counter equipment-preventive-counter-${["total","overdue","soon","unplanned"][index]}` : undefined}>
                <small>{label}</small>
                <strong>{value ?? "—"}</strong>
              </div>
            ))}
          </div>
        </section>
        {error && (
          <ActionNotice type="error" onClose={()=>setError('')}>{error}</ActionNotice>
        )}
        {saveError && (
          <ActionNotice type="error" onClose={()=>setSaveError('')}>{saveError}</ActionNotice>
        )}
        {message && <ActionNotice type="success" onClose={()=>setMessage('')}>{message}</ActionNotice>}
        {!selected ? (
          <section className="manual-card rental-fleet-panel">
            {(!section || section === "locacao") && <nav
              className="equipment-view-tabs app-section-tabs"
              aria-label="Visão dos equipamentos"
            >
              {[
                ["all", "Todos"],
                ["rental", "Máquinas de Locação"],
                ["status", "Locados e Emprestados"],
              ].filter(([key]) => !section || key !== "all").map(([key, label]) => (
                <button
                  type="button"
                  key={key}
                  aria-pressed={equipmentTab === key}
                  onClick={() => {
                    setEquipmentTab(key);
                    setEquipmentType(""); setSpecFilters({hp:"",pcm:"",pressure:""});
                    setContractType("all");
                    setRentalStatus([]);
                    setContractStatus("");
                    setPage(1);
                  }}
                >
                  {label} (
                  {loaded
                    ? key === "all"
                      ? loaded.rows.length
                      : key === "rental"
                        ? rentalRows.length
                        : contractRows.length
                    : "—"}
                  )
                </button>
              ))}
            </nav>}
            {equipmentTab === "rental" && (
              <div
                className="equipment-rental-status-filters equipment-rental-status-cards"
                role="group"
                aria-label="Status das máquinas de locação"
              >
                <h3>Situação das máquinas de locação</h3>
                {rentalOptions.map(({ key, label, count }) => (
                  <button
                    key={key}
                    className={`rental-filter-${key || "all"}`}
                    type="button"
                    aria-pressed={key ? rentalStatus.includes(key) : !rentalStatus.length}
                    onClick={() => {
                      setRentalStatus(current => !key ? [] : current.includes(key) ? current.filter(status => status !== key) : [...current, key]);
                      setContractStatus("");
                      setPage(1);
                    }}
                  >
                    <span>{label}</span> <strong>{count}</strong>
                    {!key && <span className="equipment-sold-note">Exceto vendidos</span>}
                    {key === "sold" && <span className="equipment-sold-note" title="Vendidos não são incluídos na contagem de Todos.">Fora de “Todos”</span>}
                  </button>
                ))}
                <small>Quantidades conforme os demais filtros da lista.</small>
              </div>
            )}
            {contractFilterVisible && (
              <div className="equipment-contract-filter-row">
                <div
                  className="equipment-rental-status-filters equipment-contract-filter-group equipment-rental-status-cards equipment-contract-type-cards"
                  role="group"
                  aria-label="Tipo de contrato"
                >
                  <h3>Situação dos equipamentos</h3>
                  {contractTypeOptions.map(({ key, label, count }) => (
                    <button
                      type="button"
                      key={key}
                      className={`rental-filter-${key}`}
                      aria-pressed={contractType === key}
                      onClick={() => {
                        setContractType(key);
                        setPage(1);
                      }}
                    >
                      <span>{label}</span> <strong>{count}</strong>
                    </button>
                  ))}
                </div>
                <div
                  className="equipment-rental-status-filters equipment-contract-filters equipment-contract-filter-group equipment-rental-status-cards equipment-contract-deadline-cards"
                  role="group"
                  aria-label="Situação do contrato de locação ou empréstimo"
                >
                  <h3>Prazo do contrato</h3>
                  {contractOptions.map(({ key, label, count }) => (
                    <button
                      type="button"
                      key={key}
                      className={`contract-filter-${key}`}
                      aria-pressed={
                        contractStatus === key ||
                        (!contractStatus && key === "all")
                      }
                      onClick={() => {
                        setContractStatus(key);
                        setPage(1);
                      }}
                    >
                      <span>{label}</span> <strong>{count}</strong>
                    </button>
                  ))}
                </div>
              </div>
            )}
            <div className="equipment-clear-filters">
              <button type="button" onClick={() => {
                setQuery(""); setInternalId(""); setOwnership(""); setState(""); setRentalStatus([]); setEquipmentActivity("active");
                setContractStatus(""); setContractType("all");
                setEquipmentType(""); setSpecFilters({hp:"",pcm:"",pressure:""}); setPage(1);
              }}>Limpar filtros</button>
            </div>
            <details className="equipment-search-filter-panel">
              <summary><Settings2 size={18} aria-hidden="true" /><span>Filtros de pesquisa</span><ChevronDown size={18} className="equipment-filter-chevron" aria-hidden="true" /></summary>
              <div className="equipment-search-filter-content">
            <div className="equipment-filters equipment-filters-with-type equipment-filters-with-status">
              <label>Status Equipamento<select value={equipmentActivity} onChange={e=>{setEquipmentActivity(e.target.value);setPage(1);}}><option value="active">Ativo</option><option value="inactive">Inativo</option><option value="all">Todos</option></select></label>
              <label>
                Pesquisar equipamento ou cliente
                <input
                  value={query}
                  placeholder="Nome, modelo, série, cliente ou código"
                  onChange={(e) => {
                    setQuery(e.target.value);
                    setPage(1);
                  }}
                />
              </label>
              <label>
                ID Interno
                <input value={internalId} placeholder="ID interno do equipamento" onChange={event=>{setInternalId(event.target.value);setPage(1);}} />
              </label>
              <label>
                Tipo de Equipamento
                <select value={equipmentType} onChange={event=>{setEquipmentType(event.target.value);setPage(1);}}>
                  <option value="">Todos os tipos</option>
                  {equipmentTypeOptions.map(type=><option key={type} value={type}>{type}</option>)}
                </select>
              </label>
              <label>
                Classificação
                <select
                  value={ownership}
                  onChange={(e) => {
                    setOwnership(e.target.value);
                    setPage(1);
                  }}
                >
                  <option value="">Todas</option>
                  <option value="own">Equipamentos próprios</option>
                  <option value="customer">Equipamentos de clientes</option>
                  <option value="unknown">Não classificado</option>
                </select>
              </label>
              <label>
                Preventivas
                <select
                  value={state}
                  onChange={(e) => {
                    setState(e.target.value);
                    setPage(1);
                  }}
                >
                  <option value="">Todas as situações</option>
                  {Object.entries(statuses).map(([key, label]) => (
                    <option key={key} value={key}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            {rentalOnly && <div className="equipment-rental-spec-filters">
              {specificationFields.map(([key,label]) => key === "pressure" ? <label key={key} className="equipment-spec-card"><span className="equipment-spec-heading"><Gauge size={18} aria-hidden="true" />{label}</span>
                <select value={specFilters[key]} onChange={event=>{setSpecFilters(previous=>({...previous,[key]:event.target.value}));setPage(1);}}>
                  <option value="">Todos</option>
                  {specificationOptions(key).map(value=><option key={value} value={value}>{value.replace('.',',')}</option>)}
                  <option value="missing">Não informado no nome</option>
                </select>
              </label> : <div key={key} className={`equipment-spec-range equipment-spec-card equipment-spec-${key}`} role="group" aria-label={label}><div className="equipment-spec-title-row"><div className="equipment-spec-heading">{key === "hp" ? <Settings2 size={18} aria-hidden="true" /> : <Wind size={18} aria-hidden="true" />}{label}</div><RentalRatingFilter unit={key.toUpperCase()} options={specificationOptions(key)} value={specFilters[key]} onChange={value=>{setSpecFilters(previous=>({...previous,[key]:value}));setPage(1);}}/></div>
                <div className="equipment-spec-range-buttons">
                  {[{id:"",label:"Todos"},...(key === "pcm" ? rentalPcmRanges : rentalSpecificationRanges).map(range=>({id:range.id,label:`${range.label} ${key.toUpperCase()}`})),{id:"missing",label:"Não informado"}].map(option=><button type="button" key={option.id} aria-pressed={specFilters[key] === option.id} onClick={()=>{setSpecFilters(previous=>({...previous,[key]:previous[key] === option.id ? "" : option.id}));setPage(1);}}>{option.label}</button>)}
                </div>
              </div>)}
            </div>}
              </div>
            </details>
            <nav className="app-section-tabs equipment-view-tabs" aria-label="Visualização dos equipamentos">
              <button type="button" aria-pressed={equipmentView === "list"} onClick={() => {setEquipmentView("list"); setPage(1);}}>Lista</button>
              <button type="button" aria-pressed={equipmentView === "clients"} onClick={() => {setEquipmentView("clients"); setPage(1);}}>Agrupado por Cliente</button>
            </nav>
            {equipmentView === "clients" && <p className="equipment-group-hint">{clientGroups.length} grupos · Equipamentos com mais de um vínculo aparecem em cada cliente. Quantidades conforme os filtros selecionados.</p>}
            {loading && <p role="status">Consultando equipamentos…</p>}
            {rentalOnly && <div className="fleet-list-heading"><div><h2>Equipamentos da frota</h2><p>Consulte a localização, os contratos e a manutenção de cada máquina.</p></div><div className="fleet-list-actions"><span>{result?.total || 0} equipamentos encontrados</span><button type="button" disabled={loading||exporting||!filteredRows.length} onClick={()=>void exportRentalExcel()}><Download size={16}/>{exporting?"Exportando…":"Exportar Excel"}</button></div></div>}
            <div className={`equipment-table${rentalOnly ? " fleet-table" : ""}`}>
              <table>
                <thead>
                  <tr>
                    <th>Equipamento / modelo</th>
                    {!rentalOnly && <th>Número de série</th>}
                    <th>{rentalOnly ? "Cliente / localização" : "Cliente atribuído"}</th>
                    {!rentalOnly && <th>Última OS vinculada</th>}
                    <th>{rentalOnly ? "Manutenção" : "Preventiva prioritária"}</th>
                    <th>Situação</th>
                    <th>Ações</th>
                  </tr>
                </thead>
                <tbody>
                  {displayRows.map((e: any) => e.group ? (
                    <tr key={e.key} className="equipment-client-group">
                      <td colSpan={rentalOnly ? 5 : 7}>
                        <button type="button" aria-expanded={expandedClients.has(e.group.id)} onClick={() => setExpandedClients(previous => {
                          const next = new Set(previous);
                          if (next.has(e.group.id)) next.delete(e.group.id); else next.add(e.group.id);
                          return next;
                        })}>
                          <ChevronDown size={18} className={expandedClients.has(e.group.id) ? "" : "collapsed"} aria-hidden="true" />
                          <span className="equipment-client-identity">
                            <span className="equipment-client-names"><strong>{e.group.name}</strong>{(e.group.city || e.group.state) && <span className="equipment-client-location">{[e.group.city, e.group.state].filter(Boolean).join(" / ")}</span>}</span>
                            {e.group.id !== "unassigned" && <small>{e.group.document ? e.group.document.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5") : "CNPJ não informado"}</small>}
                          </span>
                          <b>{e.group.equipment.length} {e.group.equipment.length === 1 ? "equipamento" : "equipamentos"}</b>
                        </button>
                      </td>
                    </tr>
                  ) : (
                    <tr key={e.key || e.id} className="fleet-equipment-row">
                      <td data-label="Equipamento">
                        <div className="equipment-identity">
                          <EquipmentPhoto id={e.id} name={e.name} allowAddPhotos={!rentalOnly || !!e.rental} />
                          <div>
                            <strong>{e.name}</strong>{e.inactivation&&<><small className="equipment-inactive-tag" title={e.inactivation.reason}>INATIVO</small><small>{e.inactivation.reason}</small></>}{e.workshop&&<small style={{display:"block",fontSize:11,color:"#16756b",fontWeight:600}}>{e.rental ? "Em Revisão" : "Em Oficina"} · {e.workshop.workshop}</small>}{!e.workshop && e.rentalStatus?.key === "available" && <small style={{display:"block",fontSize:11,color:"#16756b",fontWeight:600}}>Disponível · {e.location || (e.rental ? "RJ Compressores" : "Localização não informada")}</small>}
                            {rentalOnly && <span className="fleet-serial">Série <b>{e.serial || "Não informada"}</b></span>}
                            <small>
                              {e.brand || "Marca não informada"} ·{" "}
                              {e.model || "Modelo não informado"} · Cód. {e.id}
                              {e.rental && e.internal_code && (
                                <span> · ID interno: {e.internal_code}</span>
                              )}
                            </small>
                            <small
                              className={
                                e.rental ? "equipment-rental-tag" : undefined
                              }
                            >
                              {e.rental
                                ? "Máquina própria de locação"
                                : e.ownership === "own"
                                  ? "Equipamento próprio"
                                  : e.ownership === "customer"
                                    ? "Equipamento de cliente"
                                    : "Classificação pendente"}
                            </small>
                          </div>
                        </div>
                      </td>
                      {!rentalOnly && <td>{e.serial || "Não informada"}</td>}
                      <td data-label="Cliente / localização">
                        {e.rental && e.rentalStatus?.key === "in_review" ? <span>Em revisão · {e.rentalStatus.workshop || "Oficina"}</span> : rentalOnly && e.rentalStatus?.customer ? <strong className="fleet-customer">{e.rentalStatus.customer}</strong> : e.clients.length
                          ? e.clients.map((c: any) => (
                              <small key={c.id}>
                                {c.name || `Cliente ${c.id}`}{c.inactivation&&<span className="equipment-inactive-tag"> · INATIVO · {c.inactivation.reason}</span>}
                              </small>
                            ))
                          : <span className="fleet-empty">{rentalOnly ? "Sem cliente atribuído" : "Sem vínculo no cadastro"}</span>}
                        {rentalOnly && !e.workshop && e.rentalStatus?.key !== "available" && <small className="fleet-location">{e.workshop?.workshop || e.location || "RJ Compressores"}</small>}
                      </td>
                      {!rentalOnly && <td>
                        {e.latest ? (
                          <>
                            <OrderLink
                              id={e.latest.order_id}
                              company={e.latest.company_id}
                            />
                            <small>{date(e.latest.date)}</small>
                            <small>{e.latest.tipo_nome}</small>
                            <small>{e.latest.status}</small>
                          </>
                        ) : (
                          "Sem OS vinculada"
                        )}
                      </td>}
                      <td data-label="Manutenção">
                        <Forecast value={e.forecast} />
                        {rentalOnly && <details className="fleet-order-details"><summary>Última OS</summary>{e.latest ? <div><OrderLink id={e.latest.order_id} company={e.latest.company_id}/><small>{date(e.latest.date)} · {e.latest.status}</small><small>{e.latest.tipo_nome}</small></div> : <small>Sem OS vinculada</small>}</details>}
                      </td>
                      <td className="equipment-situation-cell" data-label="Situação / contrato">
                        {e.rental ? (
                          <>
                            <RentalBadge status={e.rentalStatus} compact={rentalOnly} />
                            <EquipmentTaskLinks equipment={String(e.id)} />
                          </>
                        ) : (
                          "—"
                        )}
                      </td>
                      <td data-label="Ações">
                        <div className="order-row-actions equipment-row-actions">
                        <button
                          type="button"
                          className="equipment-view-button"
                          aria-label={`Visualizar equipamento ${e.name}`}
                          title="Visualizar equipamento"
                          onClick={() => {
                            setPreviewEquipment(String(e.id));
                            setMessage("");
                          }}
                        >
                          <Eye size={17} aria-hidden="true" />
                        </button>
                        <button
                          className="catalog-edit-button"
                          onClick={() => {
                            setSelected(e.id);
                            setMessage("");
                          }}
                        >
                          <Wrench size={14} /> Gerenciar
                        </button>
                        <CreateLinkedTask allowEquipmentEdit onEquipmentSaved={()=>setRefresh(value=>value+1)} equipmentId={String(e.id)} equipmentInactive={!!e.inactivation} equipmentActivityBusy={!!activityBusy} onEquipmentActivityChange={()=>void changeEquipmentActivity(e)}/>
                        </div>
                        {rentalOnly && <details className="fleet-plan-audit"><summary>Atualização dos planos</summary><small>{e.plansUpdatedAt ? new Date(e.plansUpdatedAt).toLocaleString("pt-BR", {timeZone:"America/Sao_Paulo"}) : "Sem alteração registrada"}</small>{e.plansUpdatedAt && <small>{e.lastModifiedPlanName || "Plano preventivo"} · {e.plansUpdatedBy || "Não informado"}</small>}</details>}
                        {!rentalOnly && <small className="equipment-plan-updated" title="Última alteração entre os planos preventivos ativos deste equipamento">
                          {e.plansUpdatedAt ? `Planos atualizados: ${new Date(e.plansUpdatedAt).toLocaleString("pt-BR", {timeZone:"America/Sao_Paulo",dateStyle:"short",timeStyle:"short"})}` : "Planos: sem alteração registrada"}
                          {e.plansUpdatedAt && <><br />{e.lastModifiedPlanName || "Plano preventivo"}<br />Por: {e.plansUpdatedBy || "Não informado"}</>}
                        </small>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {!loading && result?.total === 0 && (
              <p>Nenhum equipamento encontrado.</p>
            )}
            <div className="equipment-pager">
              <button
                disabled={loading || !result || result.page <= 1}
                onClick={() => setPage(result.page - 1)}
              >
                Anterior
              </button>
              <span>
                Página {result?.page || 1} de {result?.pages || 1} ·{" "}
                {result?.total || 0} equipamentos
              </span>
              <button
                disabled={loading || !result || result.page >= result.pages}
                onClick={() => setPage(result.page + 1)}
              >
                Próxima
              </button>
            </div>
          </section>
        ) : (
          <>
            <button
              className="equipment-back"
              disabled={saving}
              onClick={() => setSelected("")}
            >
              <ArrowLeft size={16} /> Voltar aos equipamentos
            </button>
            {detailLoading && <p role="status">Carregando equipamento…</p>}
            {detail && (
              <>
                <section className="manual-card">
                  <h2>{detail.equipment.name}</h2><EquipmentEditButton id={String(detail.equipment.id)} disabled={saving} onSaved={()=>setRefresh(value=>value+1)}/>{detail.equipment.workshop&&<a href="/oficina" style={{color:"#16756b",fontWeight:600}}>{detail.equipment.rental ? "Em Revisão" : "Em Oficina"} · {detail.equipment.workshop.workshop}</a>}{!detail.equipment.workshop && detail.equipment.rentalStatus?.key === "available" && <small style={{display:"block",fontSize:11,color:"#16756b",fontWeight:600}}>Disponível · {detail.equipment.location || (detail.equipment.rental ? "RJ Compressores" : "Localização não informada")}</small>}
                  {detail.equipment.rental && (
                    <span className="equipment-rental-badge">
                      Máquina de locação · Família 3 no M8
                    </span>
                  )}
                  {detail.equipment.rental && (
                    <>
                      <RentalBadge status={detail.equipment.rentalStatus} />
                      <EquipmentTaskLinks equipment={String(selected)} />
                    </>
                  )}
                  <p>
                    {detail.equipment.brand || "Marca não informada"} · Modelo:{" "}
                    {detail.equipment.model || "Não informado"} · Série:{" "}
                    {detail.equipment.serial || "Não informada"}
                  </p>
                  <p>
                    <b>{detail.equipment.rentalStatus?.key === "in_review" ? "Vínculo cadastral no M8 (não representa locação ativa):" : "Cliente atribuído:"}</b>{" "}
                    {detail.clients
                      .map((c: any) => c.name || c.id)
                      .join(" · ") || "Sem vínculo no cadastro M8"}
                  </p>
                  <small className="muted">
                    Cadastro coletado em {date(detail.equipment.collected_at)}.
                    Vínculos de clientes são mantidos pelo M8; a classificação
                    abaixo é interna.
                  </small>
                  <p>
                    <a
                      className="quote-order-link"
                      href={
                        "/fabricante?" +
                        new URLSearchParams({
                          model: detail.equipment.model || "",
                          serial: detail.equipment.serial || "",
                        })
                      }
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      Consultar catálogo do fabricante
                    </a>
                  </p>
                  <div className="equipment-activity-actions">
                    {detail.settings.document?.erpActivity?.erpStatus==='pending'&&<p role="status">Alteração de status pendente de confirmação no ERP M8. {detail.settings.document.erpActivity.error}</p>}
                    {detail.settings.document?.inactivation?<><p className="equipment-inactive-message"><b>Equipamento INATIVO</b><br/>{detail.settings.document.inactivation.reason}<br/><small>{detail.settings.document.inactivation.source==='m8'?'Situação informada pelo ERP M8.':<>Registrado em {date(detail.settings.document.inactivation.at)} · {detail.settings.document.inactivation.by}. {detail.settings.document.inactivation.erpStatus==='confirmed'?'Status confirmado no ERP M8.':'Sincronização com o ERP M8 pendente.'}</>}</small></p><button type="button" disabled={saving} onClick={()=>{if(window.confirm('Reativar este equipamento no controle de preventivas?'))void save('reactivate',{});}}>Reativar equipamento</button></>:<button type="button" disabled={saving} onClick={()=>{const reason=window.prompt('Informe o motivo da inativação. O status e o motivo serão enviados aos vínculos deste equipamento no ERP M8.');if(reason!==null){if(!reason.trim()){setSaveError('Informe o motivo da inativação.');return;}void save('inactivate',{reason});}}}>Inativar equipamento</button>}
                  </div>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      save("settings", operating);
                    }}
                  >
                    <fieldset disabled={saving}>
                      <legend>Operação e leitura do equipamento</legend>
                      <div className="equipment-operation-mode">
                        <button type="button" role="switch" aria-checked={operating.operationMode === 'automatic'}
                          disabled={!detail.settings.document.automaticOperation && operating.operationMode !== 'automatic'}
                          onClick={() => {
                            const automatic = operating.operationMode !== 'automatic';
                            const calculation = detail.settings.document.automaticOperation;
                            setOperating({ ...operating, operationMode: automatic ? 'automatic' : 'manual',
                              ...(automatic ? { manualHoursDay: operating.hoursDay, manualDaysYear: operating.daysYear, hoursDay: calculation.hoursDay, daysYear: 365 }
                                : { hoursDay: operating.manualHoursDay ?? operating.hoursDay, daysYear: operating.manualDaysYear ?? operating.daysYear }) });
                          }}>
                          <span className="equipment-operation-track" aria-hidden="true" />
                          Cálculo automático de horas por dia
                        </button>
                        <small>{operating.operationMode === 'automatic' && detail.settings.document.automaticOperation
                          ? `Automático: (${detail.settings.document.automaticOperation.end} − ${detail.settings.document.automaticOperation.start}) h ÷ ${detail.settings.document.automaticOperation.days} dias. Leituras de ${date(detail.settings.document.automaticOperation.from)} e ${date(detail.settings.document.automaticOperation.to)}. ${detail.equipment.rental ? 'Considera os dias em locação ou empréstimo.' : 'Média por dia corrido; base anual de 365 dias.'}`
                          : detail.settings.document.automaticOperation ? 'Modo manual: informe o regime de operação do equipamento.' : 'Modo manual: são necessárias duas leituras de manutenção em datas distintas, sem divergências e com média de até 24 h/dia.'}</small>
                      </div>
                      <div className="equipment-form-grid">
                        <label>
                          Classificação
                          <select
                            className={operating.ownership === "unknown" ? "equipment-classification-pending" : undefined}
                            value={operating.ownership}
                            disabled={saving}
                            onChange={(e) =>
                              setOperating({
                                ...operating,
                                ownership: e.target.value,
                              })
                            }
                          >
                            <option value="unknown">Não classificado</option>
                            <option value="customer">
                              Equipamento de cliente
                            </option>
                            <option value="own">Frota própria</option>
                          </select>
                        </label>
                        <label>
                          Horas de operação por dia
                          <input
                            type="number"
                            min={operating.operationMode === "automatic" ? "0" : "0.001"}
                            max="24"
                            step="0.001"
                            readOnly={operating.operationMode === "automatic"}
                            value={operating.operationMode === "automatic" && operating.hoursDay != null ? Number(operating.hoursDay.toFixed(3)) : operating.hoursDay ?? ""}
                            onChange={(e) =>
                              setOperating({
                                ...operating,
                                hoursDay: e.target.value,
                              })
                            }
                            placeholder="Ex.: 24"
                          />
                        </label>
                        <label>
                          Dias de operação por ano
                          <input
                            type="number"
                            min="1"
                            max="365"
                            readOnly={operating.operationMode === "automatic"}
                            value={operating.daysYear ?? ""}
                            onChange={(e) =>
                              setOperating({
                                ...operating,
                                daysYear: e.target.value,
                              })
                            }
                            placeholder="Ex.: 365"
                          />
                        </label>
                        <label>
                          Última leitura real do horímetro
                          <input
                            type="number"
                            min="0"
                            step="0.001"
                            max="100000000"
                            value={operating.meter ?? ""}
                            onChange={(e) =>
                              setOperating({
                                ...operating,
                                meter: e.target.value,
                              })
                            }
                          />
                        </label>
                        <label>
                          Data da leitura
                          <input
                            type="date"
                            max={brazilToday()}
                            value={operating.meterDate}
                            onChange={(e) =>
                              setOperating({
                                ...operating,
                                meterDate: e.target.value,
                              })
                            }
                          />
                        </label>
                        <label className="equipment-wide">
                          Observações da operação
                          <textarea
                            rows={2}
                            maxLength={3000}
                            value={operating.notes}
                            onChange={(e) =>
                              setOperating({
                                ...operating,
                                notes: e.target.value,
                              })
                            }
                          />
                        </label>
                      </div>
                      <div
                        className="equipment-meter-estimate"
                        aria-live="polite"
                      >
                        <span>Horímetro atual estimado</span>
                        <strong>
                          {currentMeter == null
                            ? "—"
                            : `${currentMeter.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} h`}
                        </strong>
                        <small>
                          {currentMeter == null
                            ? "Informe uma leitura válida, sua data e a rotina de operação para calcular."
                            : `Estimativa para ${date(brazilToday())}, com base nos campos acima. Não substitui uma leitura real.`}
                        </small>
                      </div>
                      {detail.equipment.rental && (
                        <p className="muted">
                          Conta somente períodos de locação ou empréstimo: da
                          abertura da OS até a entrega prevista quando
                          processada com o equipamento não aprovado. Intervalos
                          parados não acrescentam horas.{" "}
                          {detail.equipment.usage?.incomplete &&
                            "Há períodos sem datas válidas; confira as OSs para calcular a estimativa."}
                        </p>
                      )}
                      <p className="muted">
                        A previsão distribui as horas anuais ao longo de 365
                        dias. Não considera feriados, paradas ou escalas
                        específicas. Sem regime informado, o vencimento por
                        horas exige uma leitura que já tenha atingido o limite.
                      </p>
                      <div className="catalog-editor-actions">
                        <button className="catalog-save-button" aria-label="Salvar operação" title="Salvar operação"><SaveActionIcon /></button>
                      </div>
                    </fieldset>
                  </form>
                  {detail.settings.document.meter!=null&&<details className="equipment-meter-correction" key={detail.settings.version}>
                    <summary>Corrigir leitura de horímetro incorreta</summary>
                    <p>Use quando a leitura cadastrada estiver errada. A correção também ajusta as últimas intervenções dos planos com o mesmo valor anterior e registra o motivo no histórico.</p>
                    <form onSubmit={e=>{e.preventDefault();const form=new FormData(e.currentTarget);void save('meter_correction',{previousMeter:detail.settings.document.meter,meter:Number(form.get('meter')),meterDate:String(form.get('meterDate')),reason:String(form.get('reason'))});}}>
                      <p>Leitura cadastrada: <strong>{Number(detail.settings.document.meter).toLocaleString('pt-BR')} h</strong> em {date(detail.settings.document.meterDate)}</p>
                      <div className="equipment-form-grid"><label>Leitura correta (h)<input name="meter" type="number" min="0" max="100000000" step="0.001" required defaultValue={detail.settings.document.meter}/></label><label>Data da leitura correta<input name="meterDate" type="date" max={brazilToday()} required defaultValue={detail.settings.document.meterDate}/></label><label className="equipment-wide">Motivo da correção<textarea name="reason" minLength={5} maxLength={2000} required rows={2} placeholder="Explique a origem do erro e a leitura confirmada"/></label></div>
                      <button type="submit" disabled={saving}>Salvar correção do horímetro</button>
                    </form>
                  </details>}
                </section>
                <section className="manual-card">
                  <div className="equipment-heading">
                    <h2>Plano de preventivas</h2>
                    <div className="preventive-plan-actions">
                    <button
                      disabled={saving}
                      className="catalog-edit-button"
                      onClick={() => {
                        setPlan({ ...emptyPlan });
                        setPlanEdit(null); setPlanTab("plan");
                        setMaintenance(null);
                      }}
                    >
                      <Plus size={15} /> Criar plano
                    </button>
                    <CopyPreventivePlan disabled={saving} onCopy={copy => {setPlan({...emptyPlan,...copy});setPlanEdit(null);setPlanTab("plan");setMaintenance(null);}}/>
                    </div>
                  </div>
                  {plan && !planEdit && planEditor}
                  <p className="muted">
                    Com horas e meses preenchidos, vale o limite que chegar
                    primeiro. Ao registrar uma manutenção, os planos com
                    intervalos menores também são atualizados, preservando
                    intervenções mais recentes.
                  </p>
                  <div className="equipment-table">
                    <table className="equipment-preventive-plans-table">
                      <thead>
                        <tr>
                          <th>Serviço</th>
                          <th>Intervalos</th>
                          <th>Última intervenção</th>
                          <th>Horímetro alvo</th>
                          <th>Próxima preventiva</th>
                          <th>Ações</th>
                        </tr>
                      </thead>
                      <tbody>
                        {orderPreventivePlans(detail.plans).map((p: any) => (
                          <Fragment key={p.id}><tr>
                            <td>
                              <strong>{p.document.name}</strong>
                              {p.id === nextPreventivePlanId(detail.plans) && <span className="equipment-next-preventive">Próxima Preventiva</span>}
                              <small>{p.document.notes}</small>
                              <small>
                                {p.document.items?.length || 0} materiais e
                                serviços cadastrados
                              </small>
                              {!!p.document.items?.length && (
                                <details>
                                  <summary>Ver itens do plano</summary>
                                  <ul>
                                    {p.document.items.map((i: any) => (
                                      <li key={`${i.kind}:${i.code}`}>
                                        {i.quantity} {i.unit} · {i.name} · Cód.{" "}
                                        {i.code}
                                      </li>
                                    ))}
                                  </ul>
                                </details>
                              )}
                              <EquipmentTaskLinks
                                equipment={String(selected)}
                                plan={p.id}
                                hourly={!!p.document.hours}
                              />
                            </td>
                            <td>
                              {p.document.hours
                                ? `${qty(p.document.hours)} h`
                                : "—"}
                              <small>
                                {p.document.months
                                  ? `${p.document.months} meses`
                                  : "Sem prazo em meses"}
                              </small>
                            </td>
                            <td>
                              {p.document.lastMeter === 0 && !p.document.lastDate ? "Nunca realizada" : date(p.document.lastDate)}
                              <small>
                                Horímetro: {qty(p.document.lastMeter)} h
                              </small>
                              {p.document.lastOrder && (
                                <OrderLink id={p.document.lastOrder} equipment={String(selected)} />
                              )}
                            </td>
                            <td>
                              {qty(p.forecast.target)} h
                              <small>
                                Estimado hoje: {qty(p.forecast.estimatedMeter)}{" "}
                                h
                              </small>
                            </td>
                            <td>
                              <Forecast value={p.forecast} />
                              {p.forecast.monthDate && (
                                <small>
                                  Por meses: {date(p.forecast.monthDate)}
                                </small>
                              )}
                              {p.forecast.hoursDate && (
                                <small>
                                  Por horas: {date(p.forecast.hoursDate)}
                                </small>
                              )}
                            </td>
                            <td>
                              <div className="equipment-actions">
                                <button
                                  disabled={saving}
                                  title={plan && planEdit?.id === p.id ? "Fechar edição do plano" : "Editar plano"}
                                  aria-expanded={!!plan && planEdit?.id === p.id}
                                  aria-label={`Editar ${p.document.name}`}
                                  onClick={() => {
                                    if (plan && planEdit?.id === p.id) {
                                      setPlan(null);
                                      setPlanEdit(null);
                                      return;
                                    }
                                    setPlan({ ...p.document });
                                    setPlanEdit(p); setPlanTab("plan");
                                    setMaintenance(null);
                                  }}
                                >
                                  <Pencil size={15} />
                                </button>
                                <button
                                  disabled={saving}
                                  title={maintenance?.plan.id === p.id ? "Fechar registro de manutenção" : "Registrar manutenção realizada"}
                                  aria-expanded={maintenance?.plan.id === p.id}
                                  aria-label={`Registrar manutenção de ${p.document.name}`}
                                  onClick={() => {
                                    if (maintenance?.plan.id === p.id) {
                                      setMaintenance(null);
                                      return;
                                    }
                                    setMaintenance({
                                      plan: p,
                                      date: brazilToday(),
                                      meter: "",
                                      order: "",
                                      notes: "",
                                    });
                                    setPlan(null);
                                  }}
                                >
                                  <Wrench size={15} />
                                </button>
                                <button
                                  disabled={saving}
                                  title="Gerar oportunidade no CRM mantendo a tarefa da preventiva"
                                  onClick={() => setQuotePlan(p)}
                                >
                                  Gerar Oportunidade
                                </button>
                                <button
                                  disabled={saving}
                                  title="Arquivar plano"
                                  aria-label={`Arquivar ${p.document.name}`}
                                  onClick={() => {if(window.confirm(`Arquivar o plano "${p.document.name}"? Ele deixará de ser considerado nas preventivas. Você poderá reverter o arquivamento nos registros.`)) void save("archive", {}, p);}}
                                >
                                  <Archive size={15} />
                                </button>
                              </div>
                            </td>
                          </tr>
                          {plan && planEdit?.id === p.id && <tr><td colSpan={6}>{planEditor}</td></tr>}
                          {maintenance?.plan.id === p.id && <tr><td colSpan={6}>{maintenanceEditor}</td></tr>}
                          </Fragment>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {!detail.plans.length && (
                    <p>
                      Nenhum plano cadastrado. Crie o primeiro plano para
                      calcular a próxima preventiva.
                    </p>
                  )}

                </section>
                <EquipmentOccurrenceHistory equipmentId={String(detail.equipment.id)}/>
                <section className="manual-card">
                  <h2>Últimas OS do equipamento</h2>
                  <p className="muted">
                    Até 30 OS das empresas do grupo. Vínculos por observações são
                    identificados; associações pendentes de revisão não entram
                    nesta lista.
                  </p>
                  <div className="equipment-table">
                    <table>
                      <thead>
                        <tr>
                          <th>OS</th>
                          <th>Data</th>
                          <th>Cliente</th>
                          <th>Tipo / atendimento</th>
                          <th>Origem do vínculo</th>
                          <th>Ações</th>
                        </tr>
                      </thead>
                      <tbody>
                        {detail.history.map((o: any) => (
                          <tr key={`${o.company_id}:${o.id}`}>
                            <td>
                              <OrderLink id={o.id} company={o.company_id} />
                              <small>{companyName(o.company_id)}</small>
                            </td>
                            <td>{date(o.date)}</td>
                            <td>{o.cliente_nome || "—"}</td>
                            <td>
                              {o.tipo_nome || "Não informado"}
                              <small>{o.tipo_atendimento_nome || "Não informado"}</small>
                            </td>
                            <td>
                              {o.method === "observation"
                                ? "Identificado nas observações"
                                : o.method === "serial"
                                  ? "Número de série"
                                  : "Equipamento atribuído na OS"}
                            </td>
                            <td>
                              <div className="order-row-actions">
                              <button
                                type="button"
                                className="icon-button"
                                title="Visualizar OS"
                                aria-label={`Visualizar OS ${o.id}`}
                                onClick={() =>
                                  setOrderSelection({
                                    company_id: Number(o.company_id),
                                    id: String(o.id),
                                    number: String(o.id),
                                  })
                                }
                              >
                                <Eye size={17} />
                              </button>
                              <CreateLinkedTask orderId={String(o.id)} orderCompany={o.company_id} equipmentId={String(selected)}/>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {!detail.history.length && (
                    <p>Nenhuma OS vinculada encontrada.</p>
                  )}
                </section>
                <section className="manual-card">
                  <h2>Registros de preventiva</h2>
                  <p className="muted">
                    Últimos 50 registros e alterações, com identificação de quem
                    preencheu.
                  </p>
                  {!!detail.archivedPlans?.length && <div className="equipment-archived-plans">
                    <h3>Planos arquivados</h3>
                    {detail.archivedPlans.map((p:any)=><div key={p.id} className="equipment-archived-plan"><span>{p.document.name}</span><button type="button" disabled={saving} onClick={()=>{if(window.confirm(`Reverter o arquivamento do plano "${p.document.name}"? Ele voltará a ser considerado nas preventivas.`)) void save("restore",{},p);}}>Reverter arquivamento</button></div>)}
                  </div>}
                  {detail.events.length ? (
                    <div className="equipment-table">
                      <table>
                        <thead>
                          <tr>
                            <th>Registro</th>
                            <th>Informações</th>
                            <th>Responsável</th>
                          </tr>
                        </thead>
                        <tbody>
                          {detail.events.map((e: any) => (
                            <tr key={e.id}>
                              <td>
                                {e.document.action === "equipment_customer_transfer" ? "Mudança de cliente" : e.kind === "settings" && e.document.source === "checklist_review"
                                  ? "Horímetro atualizado após revisão"
                                  : e.document.action === "restore"
                                  ? "Arquivamento revertido"
                                  : e.document.action === "quote"
                                  ? "Orçamento criado"
                                  : {
                                      visit: "Visita realizada",
                                      settings: "Operação atualizada",
                                      plan: "Plano salvo",
                                      maintenance: "Manutenção realizada",
                                      archive: "Plano arquivado",
                                    }[e.kind as string] || e.kind}
                                <small>{date(e.created_at)}</small>
                              </td>
                              <td>
                                {e.document.action === "equipment_customer_transfer" ? <>{e.document.fromName} → {e.document.toName}<small>Motivo: {e.document.reason}</small><small>{e.document.status === "completed" ? "Confirmada no M8" : "Aguardando confirmação no M8"}</small></> : e.document.source === "checklist_review" ? <>
                                  Revisão da OS {e.source_order_number || e.document.orderNumber || e.document.orderId}/{operationNumber(e.source_operation_position || e.document.operationPosition) || "—"}
                                  {e.kind === "settings" && <small>Horímetro: {e.document.before?.meter == null ? "—" : Number(e.document.before.meter).toLocaleString("pt-BR")} → {Number(e.document.after?.meter).toLocaleString("pt-BR")} h</small>}
                                  {e.kind !== "settings" && <small>{e.document.after?.name || e.document.planName}</small>}
                                </> : e.kind === "visit" ? "Registro da visita" : e.document.planName || e.document.after?.name || "Configuração do equipamento"}
                                {e.kind === "visit" && <div><small>Data da visita: {date(e.document.visitDate)}</small><p style={{whiteSpace:'pre-wrap'}}>{e.document.note}</p>{e.document.meter!=null&&<small>Horímetro: {Number(e.document.meter).toLocaleString("pt-BR")} h · Coleta: {date(e.document.meterDate)}</small>}{e.document.photos?.map((id:string,i:number)=><a key={id} href={`/api/visits/photos/${id}`} target="_blank" rel="noreferrer">Foto {i+1} </a>)}</div>}
                                {e.document.quoteId && (
                                  <small>
                                    {e.quote_deleted_at ? (
                                      <span>
                                        ORÇ-
                                        {String(
                                          e.document.quoteNumber,
                                        ).padStart(5, "0")}{" "}
                                        · Rascunho excluído em{" "}
                                        {date(e.quote_deleted_at)}
                                      </span>
                                    ) : (
                                      <a
                                        href={`/orcamentos/novo?id=${encodeURIComponent(e.document.quoteId)}`}
                                      >
                                        Abrir ORÇ-
                                        {String(
                                          e.document.quoteNumber,
                                        ).padStart(5, "0")}
                                      </a>
                                    )}{" "}
                                    · {e.document.client || "Cliente a definir"}
                                  </small>
                                )}
                                {e.document.intervention && (
                                  <>
                                    <small>
                                      Intervenção:{" "}
                                      {date(e.document.intervention.date)} ·{" "}
                                      {qty(e.document.intervention.meter)} h
                                    </small>
                                    <small>
                                      {e.document.intervention.notes}
                                    </small>
                                  </>
                                )}
                              </td>
                              <td>
                                {e.display_name}
                                <small>{e.created_by}</small>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <p>Nenhum registro manual ainda.</p>
                  )}
                </section>
              </>
            )}
          </>
        )}
      </main>
      {previewEquipment && <EquipmentDetailsDrawer key={previewEquipment} id={previewEquipment} onClose={() => setPreviewEquipment("")} />}
      {quotePlan && detail && (
        <PreventivePlanOpportunity
          equipment={selected}
          plan={quotePlan}
          clients={detail.quoteClients || detail.clients}
          onClose={() => setQuotePlan(null)}
        />
      )}
      {orderSelection && (
        <OrderDetails
          selection={orderSelection}
          onClose={() => setOrderSelection(null)}
        />
      )}
    </EquipmentTaskProvider>
  );
}
