"use client";
import {closingText} from "@/lib/crm/closing-model";
import {equipmentDisplayName} from "@/lib/equipment-display-name";
import ModuleHeaderActions from "./module-header-actions";
import AutoResizeTextarea from "./auto-resize-textarea";
import ActionNotice from "./action-notice";
import CrmProductCosts from "./crm-product-costs";
import {validProposalDate,missingProposalFields,proposalFieldNames} from '@/lib/crm/proposal-required';
import {proposalFlowStatusName} from '@/lib/crm/proposal-flow-status';
import { proposalFinancials } from "@/lib/crm/financials";
import { DEFAULT_BACKUP_TERMS } from "@/lib/crm/backup";
import {applyAverageCosts} from "@/lib/crm/product-cost-model";
import CrmProposalSummary from "./crm-proposal-summary";
import CrmProposalItems from "./crm-proposal-items";
import CrmProposalAttachments from "./crm-proposal-attachments";
import EquipmentWarrantyAlert from "./equipment-warranty-alert";
import EquipmentCreateDialog from "./equipment-create-dialog";
import OrderAttachments,{sendOrderAttachments} from "./order-attachments";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Save, Trash2, RefreshCw, Plus, ClipboardList, Package, Wrench, ChartNoAxesCombined,Paperclip } from "lucide-react";
import SiteHeader from "./site-header";
import OrderSearchSelect from "./order-search-select";
import {crmApi} from './crm-api';
import OrderDeliveryHistory from "./order-delivery-history";
import CurrencyInput from "./currency-input";
import QuoteCatalogPicker from "./quote-catalog-picker";
import type { QuoteItem } from "@/lib/quotes/types";

import { type OrderDraft, parseOrder, equipmentOptionalForOrderType } from "@/lib/service-orders/model";
import { companyName } from "@/lib/company-names";
import "./new-service-order.css";
import { extraFields } from "@/lib/service-orders/extra-fields";
const blank = (): OrderDraft => ({
  company: "",
  type: "",
  customer: "",
  equipment: "",
  serviceType: "",
  origin: "",
  seller: "",
  technician: "",
  payment: "",
  expected: "",
  delivery: "",
  situation: "",
  flowStatus: "",
  freight: "",
  notes: "",
  internalNotes: "",
  items: [],
});
const stateNames: Record<string, string> = {
  ready: "Pronto para continuar",
  sending: "Aguardando confirmação",
  partial: "Envio pendente",
  uncertain: "Conferência no M8 necessária",
  complete: "OS criada",
  rejected: "Cadastro recusado pelo M8",
};
async function api(body?: unknown, query = "") {
  const r = await fetch("/api/service-orders" + query, {
    cache: "no-store",
    ...(body
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }
      : {}),
  });
  const d = await r.json();
  if (!r.ok) throw Error(d.error);
  return d;
}
export default function NewServiceOrder({
  editing, returnTo, proposal, closingIntent,
}: { returnTo?: string; editing?: { company: string; id: string }; closingIntent?:{id:string;company:string;customer:string;equipment:string;customerName:string;equipmentName:string}; proposal?: {
 customerDetails?:{trade_name?:string|null;city?:string|null;state?:string|null}|null;closing?:boolean;id:string;leadId?:string|null;equipmentRequired?:boolean;title:string;name?:string;createdAt?:string;typeName?:string;draft:OrderDraft;names:{customer:string;equipment:string};orderTypes:string[];locked?:boolean;
 opportunityLink?:React.ReactNode;overviewActions?:React.ReactNode;headerBottomActions?:React.ReactNode;stageActions?:React.ReactNode;productsFocus?:number;itemPriceApprovals?:any[];canApproveItemPrice?:boolean;onApproveItem?:(draft:OrderDraft,names:{customer:string;equipment:string},code:string)=>Promise<void>;activityTools?:React.ReactNode;headerActions?:React.ReactNode;footerActions?:React.ReactNode;saveLabel?:string;canCompleteReview?:boolean;typeControl?:React.ReactNode;orderType?:string;tools?:(validityControl:React.ReactNode)=>React.ReactNode;summaryTools?:React.ReactNode;onDirty?:(dirty:boolean)=>void;onSave:(draft:OrderDraft,names:{customer:string;equipment:string},completeReview?:boolean)=>Promise<void>;
} } = {}) {
  const [addingEquipment,setAddingEquipment]=useState(false);
  const [attachmentCount,setAttachmentCount]=useState(0);
  const [equipmentPending,setEquipmentPending]=useState(false);
  const [attachmentFiles,setAttachmentFiles]=useState<File[]>([]);
  const [attachmentBusy,setAttachmentBusy]=useState(false);
  const [noteEditor, setNoteEditor] = useState<{index:number; field:"notes"|"internalNotes"; text:string}|null>(null);
  const [catalogKind, setCatalogKind] = useState<QuoteItem["kind"] | null>(null);
  const [editData, setEditData] = useState<any>(null);
  const router = useRouter();
  const [form, setForm] = useState<OrderDraft>(() => proposal?.draft ?? (closingIntent?{...blank(),company:closingIntent.company,customer:closingIntent.customer,equipment:closingIntent.equipment}:blank())),
    [meta, setMeta] = useState<any>(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [tab, setTab] = useState("header"),
    [names, setNames] = useState(proposal?.names ?? (closingIntent?{customer:closingIntent.customerName,equipment:closingIntent.equipmentName}:{ customer: "", equipment: "" })),
    [sellers, setSellers] = useState<any[]>([]),
    [sellerBusy, setSellerBusy] = useState(false),
    [sellerError, setSellerError] = useState(""),
    [recent, setRecent] = useState<any[]>([]),
    [current, setCurrent] = useState<any>(null),
    [openedAt, setOpenedAt] = useState("");
  const openingRequestTime=useRef("");
  const sending = useRef(false),
    requestId = useRef<string | null>(null),
    active = Boolean(
      current && !["rejected", "complete"].includes(current.state),
    );
  const submissionKey=closingIntent?'closing-order-submission-'+closingIntent.id:'new-service-order-submission';
  useEffect(()=>{if(proposal?.productsFocus)setTab("material");},[proposal?.productsFocus]);
  const disabled = busy || attachmentBusy || active || Boolean(editing && !editData);
  const set = (key: keyof OrderDraft, value: string) => {
    setError("");
    setForm((f) => ({ ...f, [key]: value }));
  };
  async function load() {
    setError("");
    try {
      if (proposal) {
        const m=await api(undefined,"?lookup=metadata");
        setMeta(m);
        setForm(proposal.draft);setNames(proposal.names);return;
      }
      if (editing) {
        const [m, d] = await Promise.all([
          api(undefined, "?lookup=metadata"),
          api(
            undefined,
            "?edit=1&company=" + editing.company + "&order=" + editing.id,
          ),
        ]);
        setMeta(m);
        setEditData(d);
        setForm(d.draft);
        setNames(d.names);
        setError("");
        const pending = sessionStorage.getItem(
          "edit-service-order-" + editing.company + "-" + editing.id,
        );
        if (pending) {
          requestId.current = pending;
          try {
            const status = await api(undefined, "?editStatus=" + pending);
            if (status.state === "complete") {
              sessionStorage.removeItem(
                "edit-service-order-" + editing.company + "-" + editing.id,
              );
              requestId.current = null;
            } else {
              setCurrent(status);
              if (status.draft) setForm(status.draft);
            }
          } catch {
            sessionStorage.removeItem(
              "edit-service-order-" + editing.company + "-" + editing.id,
            );
            requestId.current = null;
          }
        }
        return;
      }
      const [m, r] = await Promise.all([
        api(undefined, "?lookup=metadata"),
        api(),
      ]);
      setMeta(m);
      if(closingIntent){
        const mca=m.types.filter((item:any)=>/^MCA(?:\s|\b)/i.test(item.name));
        if(mca.length===1)setForm(current=>({...current,type:String(mca[0].id)}));
      }
      setRecent(r.rows);
      const saved = sessionStorage.getItem(submissionKey);
      if (saved) {
        requestId.current = saved;
        const found = r.rows.find((r: any) => r.id === saved);
        if (found) setCurrent(found);
        else {
          const response = await api(
            undefined,
            "?id=" + encodeURIComponent(saved),
          );
          if (response.rows[0]) setCurrent(response.rows[0]);
        }
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Não foi possível carregar.");
    }
  }
  useEffect(() => { void load(); }, []);
  useEffect(() => {
    if (!proposal || !meta || !form.seller || form.commercial?.sellerEmail?.trim()) return;
    const matches = (meta.users || []).filter((user: any) =>
      user.m8_employee_id != null && String(user.m8_employee_id) === String(form.seller));
    if (matches.length === 1) setForm(current =>
      current.seller !== form.seller || current.commercial?.sellerEmail?.trim() ? current :
      {...current, commercial: {...current.commercial, sellerEmail: matches[0].email}});
  }, [!!proposal, meta, form.seller, form.commercial?.sellerEmail]);
  useEffect(()=>{if(proposal&&meta&&proposal.orderType!==undefined)setForm(current=>current.type===proposal.orderType?current:{...current,type:proposal.orderType!});},[proposal?.orderType,meta]);
  useEffect(()=>{if(proposal&&meta)proposal.onDirty?.(JSON.stringify(form)!==JSON.stringify(proposal.draft)||JSON.stringify(names)!==JSON.stringify(proposal.names));},[form,names,meta]);
  const openingTimestamp=proposal?proposal.createdAt:openedAt;
  const openingDate=editing?editData?.openingDate||'':openingTimestamp?new Date(openingTimestamp).toLocaleDateString('pt-BR',{timeZone:'America/Sao_Paulo'}):'';
  const openingTime=editing?editData?.openingTime||'':openingTimestamp?new Date(openingTimestamp).toLocaleTimeString('pt-BR',{timeZone:'America/Sao_Paulo',hour12:false}):'';
  useEffect(()=>{if(!editing&&current?.openedAt)setOpenedAt(current.openedAt);},[current?.openedAt]);
  useEffect(() => {
    const c = new AbortController();
    setSellers([]);
    setSellerError("");
    if ((!form.customer&&!proposal?.leadId) || !form.company) {
      setSellerBusy(false);
      return;
    }
    setSellerBusy(true);
    fetch(
      "/api/service-orders?" +
        new URLSearchParams({
          lookup: form.customer?"sellers":"proposal-sellers",
          customer: form.customer,
          company: form.company,
        }),
      { signal: c.signal },
    )
      .then(async (r) => {
        const d = await r.json();
        if (!r.ok) throw Error(d.error);
        return d;
      })
      .then((d) => {
        if(c.signal.aborted)return;
        setSellers(d.rows);
        const defaults = d.rows.filter((r: any) => r.default);
        const chosen = Object.hasOwn(d,"defaultSellerId")
          ? d.rows.find((r:any)=>r.id===d.defaultSellerId)
          : defaults.length === 1
            ? defaults[0]
            : d.rows.length === 1
              ? d.rows[0]
              : null;
        setForm((f) => {
          const keepSeller=(proposal && !!f.seller) || (editing && f.customer === editData?.draft.customer);
          const seller=keepSeller ? f.seller : chosen?.id || "";
          const phone=d.rows.find((r:any)=>String(r.id)===String(seller))?.phone;
          if (proposal && phone && !f.commercial?.sellerPhone?.trim())
            return {...f,seller,commercial:{...f.commercial,sellerPhone:phone}};
          return keepSeller ? f : {...f,seller};
        });
        if(!d.rows.some((r:any)=>!r.disabled))setSellerError("Nenhum vendedor habilitado disponível no M8.");
        else if(d.warning)setSellerError(d.warning);
      })
      .catch((e) => {
        if (!c.signal.aborted) setSellerError(e.message);
      })
      .finally(() => {
        if (!c.signal.aborted) setSellerBusy(false);
      });
    return () => c.abort();
  }, [form.company, form.customer, proposal?.leadId]);
  const registry = (kind: string) =>
    (meta?.registries || []).filter((r: any) => r.kind === kind);
  const service = registry("service-types").find(
      (r: any) => r.id === form.serviceType,
    ),
    type = meta?.types.find((r: any) => r.id === form.type);
  async function advance(id: string, files = attachmentFiles) {
    let r;
    do {
      r = await api({ action: editing ? "edit-advance" : "advance", id });
      setCurrent(r);
    } while (r.state === "ready");
    if (r.state === "complete") {
      try{await sendOrderAttachments(String(r.company||form.company),String(editing?.id||r.m8Id),files,file=>setAttachmentFiles(files=>files.filter(f=>f!==file)));}
      catch(e){throw Error('A OS foi salva no ERP, mas há anexos pendentes. Não crie a OS novamente. '+(e as Error).message);}
      if(closingIntent){
        try{
          const closing=await crmApi('',{action:'create-closing',id:closingIntent.id,company:r.company,orderId:r.m8Id,origin:'Atendimento Emergencial',notes:form.notes});
          sessionStorage.removeItem(submissionKey);
          router.replace('/crm/fechamentos/'+closing.id);
        }catch(e){throw Error('A OS foi criada, mas o fechamento ainda não foi vinculado. Use “Vincular OS ao fechamento” para tentar novamente. '+(e as Error).message);}
        return r;
      }
      if (editing) {
        sessionStorage.removeItem(
          "edit-service-order-" + editing.company + "-" + editing.id,
        );
        requestId.current = null;
      }
      router.replace(
        returnTo ? returnTo + (r.localSynced === false ? "&sync=pending" : "") : `/historico?createdCompany=${r.company}&createdOrder=${r.m8Id}`,
      );
    }
    if (r.state !== "complete")
      setError(
        r.message || "O envio está pendente. Confira o andamento abaixo.",
      );
    return r;
  }
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (sending.current||attachmentBusy) return;
    setError("");
    if(proposal){
      if(proposal.locked)return;
      const completeReview=(e.nativeEvent as SubmitEvent).submitter?.getAttribute('data-complete-review')==='true';
      if(completeReview){
        const missing=missingProposalFields(form,proposal.equipmentRequired !== false,!!proposal.leadId);
        if(missing.length){setTab('header');setError('Preencha os campos obrigatórios: '+missing.map(key=>proposalFieldNames[key]).join(', ')+'.');return;}
      }
      sending.current=true;setBusy(true);
      try{await proposal.onSave({...form,commercial:{...form.commercial,sellerName:sellers.find((r:any)=>String(r.id)===form.seller)?.name||form.commercial?.sellerName||'',paymentName:registry('payment-terms').find((r:any)=>String(r.id)===form.payment)?.name||'',freightName:registry('freight').find((r:any)=>String(r.id)===form.freight)?.name||''}},names,completeReview);}catch(e){setError((e as Error).message);}finally{sending.current=false;setBusy(false);}
      return;
    }
    try {
      parseOrder(form, Boolean(editing),!equipmentOptionalForOrderType(form.type,type?.equipment_required));
      if (editing && editData && form.expected !== editData.draft.expected && !form.deliveryChangeReason?.trim())
        throw new Error("Informe a justificativa da alteração da entrega prevista.");
    } catch (e) {
      setTab("header");
      setError(e instanceof Error ? e.message : "Confira os campos.");
      return;
    }
    if(!editing&&!openingRequestTime.current){openingRequestTime.current=new Date().toISOString();setOpenedAt(openingRequestTime.current);}
    sending.current = true;
    setBusy(true);
    try {
      const id = requestId.current || crypto.randomUUID();
      requestId.current = id;
      sessionStorage.setItem(editing?"edit-service-order-" + editing.company + "-" + editing.id:submissionKey,id);
      const prepared = await api(
        editing
          ? {
              action: "edit-prepare",
              id,
              company: editing.company,
              order: editing.id,
              version: editData.version,
              draft: form,
            }
          : { action: "prepare", id, draft: form, openedAt: openingRequestTime.current },
      );
      setCurrent(prepared);
      await advance(id);
      if (!editing) setRecent((await api()).rows);
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : "Falha no envio. Consulte os envios recentes.",
      );
      try {
        if (requestId.current) {
          const r = await api(
            undefined,
            editing
              ? "?editStatus=" + requestId.current
              : "?id=" + requestId.current,
          );
          if (editing) setCurrent(r);
          else if (r.rows[0]) setCurrent(r.rows[0]);
        }
      } catch {}
    } finally {
      setBusy(false);
      sending.current = false;
    }
  }
  async function retry(submission: any) {
    if (sending.current || attachmentBusy) return;
    const message = submission.m8Id
      ? `Confira a OS ${submission.m8Id} no M8. Confirma que a etapa pendente não foi gravada? Somente essa etapa e as seguintes serão reenviadas, usando os dados salvos. Uma etapa já gravada poderá ser duplicada.`
      : "Confirma que conferiu no M8 e esta OS não foi criada? O sistema tentará criar novamente usando todos os dados salvos. Se a OS já existir, poderá ser duplicada.";
    if (!window.confirm(message)) return;
    sending.current = true;
    setBusy(true);
    setError("");
    try {
      const files = requestId.current === submission.id ? attachmentFiles : [];
      const prepared = await api({ action: "retry", id: submission.id, updatedAt: submission.updatedAt, confirmed: true });
      setCurrent(prepared);
      if (requestId.current !== submission.id) setAttachmentFiles([]);
      requestId.current = submission.id;
      sessionStorage.setItem("new-service-order-submission", submission.id);
      await advance(submission.id, files);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Não foi possível reprocessar o envio.");
    } finally {
      try { setRecent((await api()).rows); } catch {}
      setBusy(false);
      sending.current = false;
    }
  }
  async function resume(id: string) {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    setError("");
    requestId.current = id;
    sessionStorage.setItem(
      editing
        ? "edit-service-order-" + editing.company + "-" + editing.id
        : "new-service-order-submission",
      id,
    );
    try {
      await advance(id);
      if (!editing) setRecent((await api()).rows);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Não foi possível continuar.");
    } finally {
      setBusy(false);
      sending.current = false;
    }
  }
  function reset() {
    if(!editing){setOpenedAt("");openingRequestTime.current="";}
    requestId.current = null;
    sessionStorage.removeItem(editing?"edit-service-order-" + editing.company + "-" + editing.id:submissionKey);
    setCurrent(null);
    setError("");
  }
  function choose(field: "type" | "customer" | "company", value: string) {
    setError("");
    setForm((f) => ({
      ...f,
      [field]: value,
      ...(field === "company"
        ? { customer: "", seller: "", equipment: "" }
        : field === "customer"
          ? { seller: "", equipment: "" }
          : { equipment: "" }),
    }));
    setNames((n) => ({
      ...n,
      ...(field === "company"
        ? { customer: "", equipment: "" }
        : { equipment: "" }),
    }));
  }
  const select = (
    key: keyof OrderDraft,
    label: string,
    options: any[],
    extra?: string,
  ) => (
    <label data-proposal-required-empty={proposal && key!=="technician" && (!String(form[key] ?? "").trim() || (key === "serviceType" && !options.some(r => String(r.id) === String(form[key])))) ? "true" : undefined}>
      <span className="os-field-title">
        {label}{" "}
        {key !== "technician" && (key !== "origin" || !!proposal) &&
          (!editing ||
            ["type", "customer", "payment", "seller"].includes(key)) && (
            <b>*</b>
          )}
      </span>
      <OrderSearchSelect
        label={label}
        value={String(form[key])}
        disabled={key==="seller"&&(sellerBusy||(!form.customer&&!proposal?.leadId))}
        options={(editing &&
        form[key] &&
        !options.some((r) => String(r.id) === String(form[key]))
          ? [
              ...options,
              {
                id: String(form[key]),
                name: editData?.labels?.[key] || "Valor atual no M8",
              },
            ]
          : options
        )
          .sort((a, b) => Number(a.id) - Number(b.id))
          .map((r) => ({
            ...r,
            detail: key === "technician" ? "" : key === "seller" ? r.detail || `ID ${r.id}` : `ID ${r.id}`,
          }))}
        onChange={(r) => {
          if(key === "type") choose("type",r.id);
          else if(key === "seller" && proposal) setForm(f=>({...f,seller:r.id,commercial:{...f.commercial,sellerEmail:f.seller===r.id?f.commercial?.sellerEmail||"":"",sellerPhone:options.find(option=>String(option.id)===String(r.id))?.phone||""}}));
          else set(key,r.id);
        }}
      />
      {extra && <small>{extra}</small>}
    </label>
  );
  const companyField=(<div className="os-company">
              <label data-proposal-required-empty={proposal && !form.company ? "true" : undefined}>
                <span className="os-field-title">
                  Empresa <b>*</b>
                </span>
                {form.company === "27404" && (editing || proposal) ? <strong>{companyName(form.company)} · estabelecimento histórico (27404)</strong> : <OrderSearchSelect
                  label="Empresa"
                  disabled={Boolean(editing||proposal)}
                  value={form.company}
                  placeholder="Selecione a empresa para cadastrar"
                  options={["1", "2", "29164", "29165"].map((id) => ({
                    id,
                    name: companyName(id),
                  }))}
                  onChange={(r) => choose("company", r.id)}
                />}
              </label>
              <span>
                {proposal ? "Empresa definida na oportunidade." : editing
                  ? "Empresa da OS existente."
                  : "A OS será criada na empresa selecionada."}
              </span>
            </div>);
  return (
    <>
      <SiteHeader active={proposal?"crm":"history"} />
      <main className={proposal?"new-os crm-proposal-page":"new-os"}>
        {proposal ? (
          <ModuleHeaderActions>
            <Link href={proposal?.closing?"/crm?tab=closings":"/crm?tab=proposals"} className="module-back-action" title={closingText("Voltar às propostas",!!proposal?.closing)} aria-label={closingText("Voltar às propostas",!!proposal?.closing)}>
              <ArrowLeft size={18} /><span>{closingText("Voltar às propostas",!!proposal?.closing)}</span>
            </Link>
          </ModuleHeaderActions>
        ) : (
          <Link href={closingIntent?'/crm?tab=closings':returnTo || "/historico"} className="os-back">
            <ArrowLeft size={16} /> {closingIntent?'Voltar aos fechamentos':returnTo ? "Voltar às vendas" : "Ordens de Serviço"}
          </Link>
        )}
        <header>
          <div>
            <div className={proposal?"crm-proposal-title-row":undefined}><h1>
              {proposal ? proposal.title : editing
                ? "Editar OS " + (editData?.number || "")
                : "Nova Ordem de Serviço"}
            </h1>{proposal?.headerActions}</div>
            {proposal?.opportunityLink&&<div className="crm-proposal-origin">{proposal.opportunityLink}</div>}
            {proposal?.stageActions}
            {!proposal && <p>
              {editing
                ? "Revise os dados e salve as alterações na ordem existente."
                : "Cadastre a ordem no M8 com seus produtos e serviços."}
            </p>}
            {proposal && (
              <div className="crm-proposal-overview-card">
              <dl className="crm-proposal-overview" aria-label={closingText("Informações da proposta",!!proposal?.closing)}>
                <div><dt>Cliente</dt><dd>{names.customer || proposal.names.customer || "Não informado"}{proposal.customerDetails?.trade_name&&<small className="crm-customer-comment crm-customer-trade-name">{proposal.customerDetails.trade_name}</small>}{(proposal.customerDetails?.city||proposal.customerDetails?.state)&&<small className="crm-customer-comment">{[proposal.customerDetails.city,proposal.customerDetails.state].filter(Boolean).join(" / ")}</small>}</dd></div>
                <div><dt>Equipamento</dt><dd>{equipmentDisplayName(names.equipment) || "Não informado"}</dd></div>
                <div><dt>{closingText("Tipo da proposta",!!proposal?.closing)}</dt><dd>{proposal.typeName || "Não informado"}</dd></div>
                <div><dt>{closingText("Valor da proposta",!!proposal?.closing)}</dt><dd>{(proposalFinancials(form.items).sale / 100).toLocaleString("pt-BR", {style:"currency",currency:"BRL"})}</dd></div>
                <div className="crm-proposal-validity">{!proposal.closing&&<dt>Validade da proposta</dt>}<dd>{!proposal.closing&&<span>{form.commercial?.validity ?? "15 dias úteis"}</span>}{proposal.overviewActions && <div className="crm-proposal-overview-actions">{proposal.overviewActions}</div>}</dd></div>
              </dl>
              </div>
            )}
          </div>
          {!proposal && <div>
            <Link href="/configuracoes/cadastros">Cadastros auxiliares</Link>
            {editing && (
              <button
                type="button"
                disabled={busy || active}
                onClick={() => {
                  requestId.current = null;
                  setCurrent(null);
                  sessionStorage.removeItem(
                    "edit-service-order-" + editing.company + "-" + editing.id,
                  );
                  void load();
                }}
              >
                Recarregar OS
              </button>
            )}
          </div>}
        </header>

        {closingIntent&&<p className="os-edit-notice">Nova OS para fechamento. Revise cliente e equipamento, preencha os dados obrigatórios e crie a OS. O fechamento será aberto automaticamente após a confirmação do M8.</p>}

        {!meta && (!proposal || error) && (
          <p role="status">
            {error ? "Não foi possível carregar os cadastros. " : "Carregando cadastros…"}
            {error && <button type="button" onClick={() => void load()}>
              Tentar novamente
            </button>}
          </p>
        )}
        {editing && editData?.missing?.length > 0 && (
          <p className="os-edit-notice">
            Alguns campos, como origem, frete, garantia e observações internas,
            não são retornados pelo M8. Eles ficam em branco e só são enviados
            se você os preencher.
          </p>
        )}
        {error && (
          <ActionNotice type="error" onClose={()=>setError('')}>{error}</ActionNotice>
        )}
        {!proposal&&<OrderAttachments company={String(editing?.company||current?.company||form.company)} order={editing?.id||(current?.state==='complete'?String(current.m8Id):undefined)} files={attachmentFiles} onFilesChange={setAttachmentFiles} disabled={busy||active} onBusy={setAttachmentBusy}/>}
        {current?.state==='complete'&&<Link href={`/historico?createdCompany=${current.company}&createdOrder=${editing?.id||current.m8Id}`}>Ver OS salva</Link>}
        {closingIntent&&current?.state==='complete'&&<button type="button" disabled={busy} onClick={()=>{if(requestId.current)void advance(requestId.current);}}>Vincular OS ao fechamento</button>}
        {current && (
          <section className="os-result" aria-live="polite">
            <strong>
              {editing && current.state === "complete"
                ? "OS atualizada"
                : stateNames[current.state]}
            </strong>
            <p>
              Empresa {companyName(String(current.company))}
              {current.m8Id ? ` · ID M8 da OS: ${current.m8Id}` : ""} ·{" "}
              {current.nextItem}/{current.itemCount} etapas confirmadas
            </p>
            {current.message && <p>{current.message}</p>}
            {!editing && ["uncertain", "rejected"].includes(current.state) && (
              <button type="button" disabled={busy || attachmentBusy} onClick={() => void retry(current)}>
                <RefreshCw size={15} /> Tentar novamente
              </button>
            )}
            {current.state === "complete" && (
              <p>
                {current.localSynced===false?"A OS foi criada no ERP. A preparação local será retomada ao abrir a programação.":"A ordem foi gravada no ERP e já pode ser programada. O integrador complementará os dados automaticamente."}
              </p>
            )}
            {["sending", "uncertain"].includes(current.state) && (
              <p>
                A resposta não está confirmada. Confira a OS no ERP antes de
                realizar um novo envio.
              </p>
            )}
            {["ready", "partial"].includes(current.state) && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void resume(current.id)}
              >
                Concluir envio da OS
              </button>
            )}
            {["rejected", "complete"].includes(current.state) && !(closingIntent&&current.state==='complete') && (
              <button
                type="button"
                disabled={busy||attachmentBusy||(current.state==='complete'&&attachmentFiles.length>0)}
                onClick={() => {
                  reset();
                  if (current.state === "complete" && !editing) {
                    setForm(blank());
                    setNames({ customer: "", equipment: "" });
                  }
                }}
              >
                {current.state === "complete"
                  ? "Cadastrar outra OS"
                  : "Corrigir os dados"}
              </button>
            )}
          </section>
        )}
        {proposal&&meta&&<CrmProductCosts company={form.company} items={form.items} onCosts={(company,costs)=>setForm(current=>{
          if(current.company!==company)return current;const items=applyAverageCosts(current.items,costs);
          return JSON.stringify(items)===JSON.stringify(current.items)?current:{...current,items};
        })}/>}
        {proposal?.activityTools}
        <div className={proposal ? "crm-proposal-panel" : "os-form-panel"}>
        {proposal&&<nav className="os-tabs crm-proposal-tabs" aria-label={closingText("Dados da proposta",!!proposal?.closing)}>{[['header','Cabeçalho'],['material','Produtos'],['service','Serviços'],['attachments','Anexos'],['summary','Resumo geral']].map(([key,label])=><button type="button" key={key} aria-pressed={tab===key} className={tab===key?'active':''} onClick={()=>setTab(key)}>{key==='header'?<ClipboardList size={18} aria-hidden="true"/>:key==='material'?<Package size={18} aria-hidden="true"/>:key==='service'?<Wrench size={18} aria-hidden="true"/>:key==='attachments'?<Paperclip size={18} aria-hidden="true"/>:<ChartNoAxesCombined size={18} aria-hidden="true"/>}<span>{label}{['material','service'].includes(key)&&` (${form.items.filter(i=>i.kind===key).length})`}{key==='attachments'&&` (${attachmentCount})`}</span></button>)}</nav>}
        {proposal&&<div hidden={tab!=='attachments'}><CrmProposalAttachments proposalId={proposal.id} onCountChange={setAttachmentCount}/></div>}
        {proposal&&<div hidden={tab!=='summary'}>{proposal.summaryTools}</div>}
        <form className={proposal && tab === "summary" ? "crm-summary-form" : proposal && ["material", "service"].includes(tab) ? "crm-items-form" : undefined} onSubmit={submit} onKeyDown={event=>{if(proposal && event.key==='Enter' && event.target instanceof HTMLInputElement && !event.nativeEvent.isComposing)event.preventDefault();}} noValidate>
          <fieldset
            disabled={
              disabled ||
              !meta ||
              current?.state === "complete" ||
              current?.state === "rejected"
            }
            className="os-form-fields"
          >
            {!proposal&&companyField}
            {!proposal&&<nav className="os-tabs" aria-label="Dados da nova OS">
              {[
                ["header", "Cabeçalho"],
                ["material", "Produtos"],
                ["service", "Serviços"],
              ].map(([key, label]) => (
                <button
                  type="button"
                  key={key}
                  aria-pressed={tab === key}
                  className={tab === key ? "active" : ""}
                  onClick={() => setTab(key)}
                >
                  {label}
                  {["material","service"].includes(key) &&
                    ` (${form.items.filter((i) => i.kind === key).length})`}
                </button>
              ))}
            </nav>}
            <fieldset disabled={!form.company || Boolean(proposal?.locked)} className="os-form-fields">
              <div className={proposal?"crm-proposal-header":undefined} hidden={tab !== "header"}>
                {proposal?.tools?.(proposal.closing?null:<label>{closingText("Validade da proposta",!!proposal?.closing)}<input maxLength={500} value={form.commercial?.validity ?? "15 dias úteis"} onChange={e=>setForm(f=>({...f,commercial:{...f.commercial,validity:e.target.value}}))}/></label>)}
                <div className={proposal ? "crm-proposal-data" : "os-header-data"}>
                {proposal&&<div className="crm-proposal-section-heading"><h3>{closingText("Dados da proposta",!!proposal?.closing)}</h3><p>Cliente, equipamento e informações para o pedido.</p></div>}
                <div className="os-grid">
                  {proposal&&companyField}
                  {!proposal&&select("type", "Tipo Ordem de Serviço", meta?.types || [])}
                  <label data-proposal-required-empty={proposal && !form.customer && !proposal.leadId ? "true" : undefined}>
                    <span className="os-field-title">
                      Cliente <b>*</b>
                    </span>
                    <OrderSearchSelect
                      label="Cliente"
                      value={form.customer}
                      selectedLabel={names.customer}
                      disabled={Boolean(proposal)}
                      endpoint="/api/service-orders?lookup=customers"
                      customerIdentity
                      placeholder="Selecione o cliente"
                      onChange={(r) => {
                        choose("customer", r.id);setEquipmentPending(false);
                        setNames({ customer: r.name, equipment: "" });
                      }}
                    />
                  </label>
                  <label className={proposal ? "crm-proposal-equipment" : undefined} data-proposal-required-empty={proposal && !(proposal ? proposal.equipmentRequired === false : equipmentOptionalForOrderType(form.type,type?.equipment_required)) && !form.equipment ? "true" : undefined}>
                    <span className="os-field-title">
                      Equipamento {!(proposal ? proposal.equipmentRequired === false : equipmentOptionalForOrderType(form.type,type?.equipment_required)) && <b>*</b>}
                    </span>
                    <div className="os-equipment-create-row">
                    <div className="os-equipment-select">
                    <OrderSearchSelect
                      label="Equipamento"
                      editEquipment
                      value={form.equipment}
                      selectedLabel={equipmentDisplayName(names.equipment)}
                      disabled={!!proposal?.closing || (!form.customer&&!proposal?.leadId) || (!proposal && !form.type)}
                      endpoint={
                        "/api/service-orders?" +
                        new URLSearchParams({
                          lookup: proposal ? "proposal-equipment" : "equipment",
                          customer: form.customer,
                          type: form.type,
                          ...(proposal?{proposal:proposal.id}:{}),
                        })
                      }
                      placeholder={(proposal ? proposal.equipmentRequired === false : equipmentOptionalForOrderType(form.type,type?.equipment_required)) ? "Equipamento opcional" : "Selecione o equipamento"}
                      onChange={(r) => {
                        set("equipment", r.id);setEquipmentPending(!!r.data?.integrationPending);
                        setNames((n) => ({ ...n, equipment: r.name }));
                      }}
                    />
                    <div className="os-equipment-warranty"><EquipmentWarrantyAlert equipmentId={form.equipment} company={editing?.company} orderId={editing?.id} compact autoOpen={!editing}/></div>
                    </div>
                    {(proposal ? proposal.equipmentRequired === false : equipmentOptionalForOrderType(form.type,type?.equipment_required))&&form.equipment&&<button type="button" disabled={disabled} onClick={()=>{set('equipment','');setNames(names=>({...names,equipment:''}));setEquipmentPending(false);}}>Sem equipamento</button>}
                    <button type="button" className="os-add-equipment" aria-label="Cadastrar equipamento" title="Cadastrar equipamento" disabled={disabled || (proposal ? Boolean(proposal.locked || (!form.customer && !proposal.leadId)) : !form.customer || !form.type)} onClick={()=>setAddingEquipment(true)}><Plus size={18}/></button></div>
                    {!proposal && equipmentOptionalForOrderType(form.type,type?.equipment_required) && <small>Equipamento opcional conforme a configuração do tipo de OS.</small>}
                    {equipmentPending&&<small className="ws-integration-pending">Vínculo com cliente pendente de integração. Confirme o vínculo antes de gerar a OS.</small>}
                    <small>
                      {proposal && !form.type ? "Somente equipamentos do cliente" : type?.customer_equipment_only === true
                        ? "Somente equipamentos do cliente"
                        : type?.customer_equipment_only === false
                          ? "Todos os equipamentos cadastrados"
                          : "Selecione um tipo de OS atualizado"}
                    </small>
                  </label>
                  {proposal&&proposal.typeControl}
                  {select(
                    "serviceType",
                    "Tipo Atendimento",
                    registry("service-types"),
                  )}
                  {select(
                    "origin",
                    "Origem Atendimento",
                    registry("service-origins"),
                  )}
                  <div className={proposal ? "crm-proposal-seller" : "os-header-data"}>
                  {select(
                    "seller",
                    "Vendedor",
                    sellers,
                    sellerBusy
                      ? "Consultando vendedor do cliente…"
                      : sellerError ||
                          (proposal ? "" : "Preenchido pelo padrão do cliente, quando disponível. Clique para selecionar ou trocar o vendedor."),
                  )}
                  </div>
                  {proposal&&<label data-proposal-required-empty={!(meta?.users||[]).some((u:any)=>u.email===form.commercial?.sellerEmail) ? "true" : undefined}>
                    <span className="os-field-title">Vendedor responsável no portal <b>*</b></span>
                    <OrderSearchSelect label="Vendedor responsável no portal" hideId searchPlaceholder="Pesquisar pelo nome do vendedor" placeholder="Selecione o usuário do vendedor" value={form.commercial?.sellerEmail||""} options={(meta?.users||[]).map((u:any)=>({id:u.email,name:u.name||u.email}))} onChange={u=>setForm(f=>({...f,commercial:{...f.commercial,sellerEmail:u.id}}))}/>
                    <small>Vinculado automaticamente pelo ID M8 quando houver um único usuário ativo correspondente. Receberá a tarefa e o WhatsApp após a revisão.</small>
                  </label>}
                  {select(
                    "payment",
                    "Condição de Pagamento",
                    registry("payment-terms"),
                  )}
                  <label>
                    <span className="os-field-title">
                      Data Abertura <b>*</b>
                    </span>
                    <input readOnly aria-readonly="true" value={openingDate} placeholder={proposal||editing?"Não informada":"Definida ao criar a OS"} />
                  </label>
                  <label>
                    <span className="os-field-title">
                      Hora Abertura <b>*</b>
                    </span>
                    <input readOnly aria-readonly="true" value={openingTime} placeholder={proposal||editing?"Não informada":"Definida ao criar a OS"} />
                    {!proposal && <small>Horário de Brasília. A data e a hora de abertura são fixas após a criação.</small>}
                  </label>
                  <label>
                    <span className="os-field-title">
                      Data Entrega Prevista <b>*</b>
                    </span>
                    <input data-proposal-required-empty={proposal && !validProposalDate(form.expected) ? "true" : undefined}
                      required
                      type="date"
                      value={form.expected}
                      onChange={(e) => set("expected", e.target.value)}
                    />
                  </label>
                  {editing && editData && form.expected !== editData.draft.expected && <label>Justificativa da alteração da entrega prevista <b>*</b><textarea required maxLength={2000} value={form.deliveryChangeReason || ""} onChange={e => set("deliveryChangeReason", e.target.value)}/></label>}
                  {editing && <OrderDeliveryHistory company={editing.company} order={editing.id}/>}
                  <label>
                    <span className="os-field-title">
                      Data Entrega <b>*</b>
                    </span>
                    <input data-proposal-required-empty={proposal && !validProposalDate(form.delivery) ? "true" : undefined}
                      required
                      type="date"
                      value={form.delivery}
                      onChange={(e) => set("delivery", e.target.value)}
                    />
                  </label>
                  {select(
                    "situation",
                    "Situação Ordem Serviço",
                    registry("order-statuses"),
                  )}
                  {!proposal && select(
                    "flowStatus",
                    "Status Fluxo",
                    registry("flow-statuses"),
                    "Aplicado após a criação da OS e a inclusão do equipamento, produtos e serviços.",
                  )}
                  {select("freight", "Frete", registry("freight"))}
                  {proposal && <section className="crm-proposal-backup" aria-label="Equipamento backup">
                    <div className="crm-proposal-backup-fields">
                      <label><span>Equipamento Backup?</span><select value={form.commercial?.backupEnabled || 'no'} onChange={e => setForm(f => ({...f, commercial:{...f.commercial, backupEnabled:e.target.value, ...(e.target.value === 'yes' && !f.commercial?.backupTerms?.trim() ? {backupTerms:DEFAULT_BACKUP_TERMS} : {})}}))}><option value="no">Não</option><option value="yes">Sim</option></select></label>
                      {form.commercial?.backupEnabled === 'yes' && <>
                        <label><span>Prazo de utilização (dias)</span><input type="number" min="1" max="9999" step="1" value={form.commercial?.backupDays || ''} onChange={e => setForm(f => ({...f,commercial:{...f.commercial,backupDays:e.target.value}}))}/></label>
                        <label><span>Locação embutida?</span><select value={form.commercial?.backupRentalIncluded || 'no'} onChange={e => setForm(f => ({...f,commercial:{...f.commercial,backupRentalIncluded:e.target.value}}))}><option value="no">Não</option><option value="yes">Sim</option></select></label>
                        {form.commercial?.backupRentalIncluded === 'yes' && <label data-proposal-required-empty={!form.commercial?.backupRentalValue?.trim() ? 'true' : undefined}><span>Valor da locação embutida (uso interno) <b>*</b></span><CurrencyInput required label="Valor da locação embutida" value={form.commercial?.backupRentalValue || ''} onChange={value => setForm(f => ({...f,commercial:{...f.commercial,backupRentalValue:value}}))}/><small>{closingText("Não aparece no PDF da proposta.",!!proposal?.closing)}</small></label>}
                      </>}
                    </div>
                    {form.commercial?.backupEnabled === 'yes' && <label className="crm-proposal-backup-terms"><span>{closingText("Condições de empréstimo na proposta",!!proposal?.closing)}</span><textarea rows={4} maxLength={4000} value={form.commercial?.backupTerms ?? DEFAULT_BACKUP_TERMS} onChange={e => setForm(f => ({...f,commercial:{...f.commercial,backupTerms:e.target.value}}))}/><small>Este texto e o prazo de utilização serão apresentados no PDF.</small></label>}
                  </section>}
                  {!proposal && <label>
                    <span className="os-field-title">
                      Prazo Garantia (opcional)
                    </span>
                    <input
                      readOnly
                      value={service?.warranty_description || ""}
                      placeholder="Definido pelo tipo de atendimento"
                    />
                  </label>}
                  <label className={proposal ? "os-wide crm-proposal-notes" : "os-wide"} data-proposal-required-empty={proposal && !form.notes.trim() ? "true" : undefined}>
                    <span className="os-field-title">
                      Observações {!editing && <b>*</b>}
                    </span>
                    <AutoResizeTextarea
                      manualResize
                      required={!editing}
                      maxLength={20000}
                      rows={4}
                      value={form.notes}
                      onChange={(e) => set("notes", e.target.value)}
                    />
                  </label>
                  <label className={proposal ? "os-wide crm-proposal-internal-notes" : "os-wide"}>
                    <span className="os-field-title">
                      Observações Internas
                    </span>
                    <AutoResizeTextarea
                      manualResize
                      maxLength={20000}
                      rows={4}
                      value={form.internalNotes}
                      onChange={(e) => set("internalNotes", e.target.value)}
                    />
                  </label>
                </div>
                </div>
              </div>

              <details className="os-extra" hidden={tab !== "header"}>
                <summary>Outras informações (opcionais)</summary>
                <p>
                  Preencha somente quando aplicável. Campos de ID devem
                  corresponder aos cadastros do M8.
                </p>
                <div className="os-grid">
                  {proposal && <label><span className="os-field-title">Status Fluxo</span><input readOnly value={proposalFlowStatusName} /><small>Aplicado automaticamente ao gerar a OS.</small></label>}
                  {proposal && <label><span className="os-field-title">Prazo Garantia</span><input readOnly value={service?.warranty_description || ""} placeholder="Definido pelo tipo de atendimento" /></label>}
                  {select(
                    "technician",
                    "Técnico",
                    [
                      { id: "", name: "Não atribuído" },
                      ...(editing &&
                      form.technician.startsWith("m8:") &&
                      editData?.technicianOption
                        ? [editData.technicianOption]
                        : []),
                      ...(meta?.users || []).map((u: any) => ({
                        id: u.email,
                        displayId: u.m8_employee_id
                          ? String(u.m8_employee_id)
                          : "",
                        name:
                          (u.name && u.name !== u.email
                            ? u.name
                            : "Técnico sem nome cadastrado") +
                          (u.m8_employee_id ? "" : " — ID M8 não configurado"),
                        disabled: !u.m8_employee_id,
                      })),
                    ],
                    "Configure o ID M8 do técnico na Administração > Funcionários.",
                  )}
                  {extraFields.map((field) => (
                    <label key={field.key}>
                      <span className="os-field-title">{field.label}</span>
                      {field.type === "select" ? (
                        <OrderSearchSelect
                          label={field.label}
                          value={form.extra?.[field.key] || ""}
                          placeholder="Padrão do M8"
                          options={[
                            { id: "", name: "Padrão do M8" },
                            ...(field.options || [])
                              .filter(
                                (id) =>
                                  !editing ||
                                  field.key !== "status" ||
                                  id !== "Processado",
                              )
                              .map((id) => ({
                                id,
                                name: id,
                              })),
                          ]}
                          onChange={(r) =>
                            setForm((f) => ({
                              ...f,
                              extra: { ...f.extra, [field.key]: r.id },
                            }))
                          }
                        />
                      ) : (
                        <input
                          type={field.type}
                          min={field.type === "number" ? 0 : undefined}
                          max={field.type === "number" ? 2147483647 : undefined}
                          maxLength={2000}
                          value={form.extra?.[field.key] || ""}
                          onChange={(e) =>
                            setForm((f) => ({
                              ...f,
                              extra: {
                                ...f.extra,
                                [field.key]: e.target.value,
                              },
                            }))
                          }
                        />
                      )}
                    </label>
                  ))}
                </div>
              </details>
            </fieldset>
              {proposal&&tab==='header'&&proposal.headerBottomActions&&<div className="crm-proposal-header-bottom-actions">{proposal.headerBottomActions}</div>}
              {proposal&&<CrmProposalItems leadId={proposal.leadId||''} approvals={proposal.itemPriceApprovals} canApprove={!!proposal.canApproveItemPrice&&!disabled} onApprove={async code=>{try{await proposal.onApproveItem?.(form,names,code);}catch(e){setError((e as Error).message);}}} draft={form} active={tab==="material"||tab==="service"} kind={tab==="service"?"service":"material"} customer={form.customer} equipment={form.equipment} company={form.company} items={form.items} disabled={disabled||!!proposal.locked} onChange={items=>setForm(f=>({...f,items}))}/>}
            <fieldset disabled={!form.company || Boolean(proposal?.locked)} className="os-form-fields">
              {proposal&&tab==="summary"&&<CrmProposalSummary leadId={proposal.leadId||''} approvals={proposal.itemPriceApprovals} canApprove={!!proposal.canApproveItemPrice&&!disabled} onApprove={async code=>{try{await proposal.onApproveItem?.(form,names,code);}catch(e){setError((e as Error).message);}}} draft={form} disabled={disabled||!!proposal.locked} onChange={items=>setForm(current=>({...current,items}))}/>}
              {!proposal&&["material", "service"].map((kind) => (
                <div key={kind} hidden={tab !== kind}>
                  <div className="os-item-heading">
                    <h2>
                      {kind === "material" ? "Produtos" : "Serviços"} da OS
                    </h2>
                  </div>
                  {editing&&<>
                    <p>Itens existentes são somente para consulta. Somente inclusões e exclusões serão enviadas ao M8.</p>
                    <p>A aprovação é consultada no M8. A API ainda não permite alterar essa aprovação e não informa o campo para serviços. Faça a alteração no ERP e reabra a edição para consultar o resultado.</p>
                  </>}
                  <div className="os-items">
                    <table>
                      <thead>
                        <tr>
                          <th>Código / descrição</th>
                          {editing && <th>Aprovação</th>}
                          <th>Quantidade</th>
                          <th>Valor unitário</th>
                          <th>Total</th>
                          {kind === "service" && <><th>Observação</th><th>Observação interna</th></>}
                          <th>Ações</th>
                        </tr>
                      </thead>
                      <tbody>
                        {form.items.map(
                          (item, index) =>
                            item.kind === kind && (
                              <tr key={kind + (item.id || item.code)}>
                                <td>
                                  {item.code} · {item.name}

                                </td>
                                {editing && <td>
                                  <span className={`os-item-approval os-item-approval-${item.approval || "unknown"}`}>
                                    {!item.id ? "Novo item" : item.approval === "approved" ? "Aprovado" : item.approval === "rejected" ? "Reprovado" : "Não informado"}
                                  </span>
                                </td>}
                                {(["quantity", "price"] as const).map(
                                  (field) => (
                                    <td key={field}>
                                      {editing&&item.id?<input aria-label={field==='quantity'?'Quantidade':'Valor unitário'} readOnly value={field==='price'?Number(item.price).toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:2}):item.quantity} title="Item existente: remova e inclua novamente para alterar."/>:field === "price" ? <CurrencyInput label="Valor unitário" value={item.price} onChange={price=>setForm(f=>({...f,items:f.items.map((v,i)=>i===index?{...v,price}:v)}))}/> : <input
                                        aria-label={
                                          field === "quantity"
                                            ? "Quantidade"
                                            : "Valor unitário"
                                        }
                                        inputMode="decimal"
                                        value={item[field]}
                                        onChange={(e) =>
                                          setForm((f) => ({
                                            ...f,
                                            items: f.items.map((v, i) =>
                                              i === index
                                                ? {
                                                    ...v,
                                                    [field]:
                                                      e.target.value.replace(
                                                        ",",
                                                        ".",
                                                      ),
                                                  }
                                                : v,
                                            ),
                                          }))
                                        }
                                      />}
                                    </td>
                                  ),
                                )}
                                <td>
                                  {(
                                    Number(item.price) *
                                      Number(item.quantity) || 0
                                  ).toLocaleString("pt-BR", {
                                    style: "currency",
                                    currency: "BRL",
                                  })}
                                </td>
                                {kind === "service" && (["notes", "internalNotes"] as const).map(field => (
                                  <td key={field}>
                                    <button type="button" className="os-note-preview"
                                      aria-label={`${field === "notes" ? "Observação" : "Observação interna"}: ${item.name}`}
                                      onClick={() => setNoteEditor({index, field, text:item[field] ?? ""})}>
                                      {item[field] || "+ Adicionar"}
                                    </button>
                                  </td>
                                ))}
                                <td>
                                  <button
                                    type="button"
                                    aria-label={"Remover " + item.name}
                                    onClick={() =>
                                      setForm((f) => ({
                                        ...f,
                                        items: f.items.filter(
                                          (_, i) => i !== index,
                                        ),
                                      }))
                                    }
                                  >
                                    <Trash2 size={17} />
                                  </button>
                                </td>
                              </tr>
                            ),
                        )}
                      </tbody>
                    </table>
                  </div>
                  {!form.items.some((i) => i.kind === kind) && (
                    <p>
                      Nenhum {kind === "material" ? "produto" : "serviço"}{" "}
                      incluído.
                    </p>
                  )}
                  <button type="button" className="secondary-button os-add-item" disabled={disabled} onClick={()=>setCatalogKind(kind as QuoteItem["kind"])}>
                    <Plus size={16} /> {kind === "material" ? "Adicionar Produto" : "Adicionar Serviço"}
                  </button>
                </div>
              ))}
            </fieldset>
          </fieldset>
          <footer className={proposal ? "os-submit crm-proposal-savebar" : "os-submit"}>
            <p>
              {proposal?closingText("A proposta pode ser salva e enviada para revisão incompleta. Preencha os campos obrigatórios para concluir a revisão.",!!proposal?.closing):"Os campos marcados com * são obrigatórios. Produtos e serviços podem ser incluídos conforme a necessidade."}
            </p>
            <div className="crm-proposal-save-actions">
            {proposal && tab !== "summary" && <button type="button" disabled={disabled} onClick={() => setTab(tab === "header" ? "material" : tab === "material" ? "service" : "summary")}>
              Continuar para {tab === "header" ? "Produtos" : tab === "material" ? "Serviços" : "Resumo geral"}
            </button>}
            <button
              className="primary"
              disabled={
                disabled ||
                Boolean(proposal?.locked) ||
                !meta ||
                sellerBusy ||
                !form.company ||
                Boolean(current)
              }
            >
              <Save size={18} />
              {proposal ? busy?closingText("Salvando proposta…",!!proposal?.closing):proposal.saveLabel||closingText("Salvar proposta",!!proposal?.closing) : busy
                ? editing
                  ? "Salvando no M8…"
                  : "Criando no M8…"
                : editing
                  ? "Salvar alterações"
                  : "Criar OS no M8"}
            </button>
            {proposal?.canCompleteReview&&<button type="submit" className="primary" data-complete-review="true" disabled={disabled||Boolean(proposal.locked)||!meta||sellerBusy||!form.company||Boolean(current)}>Concluir revisão</button>}
            {proposal?.footerActions}
            </div>
          </footer>
        </form>
        </div>
        <details className="os-recent" hidden={Boolean(editing||proposal)}>
          <summary>Meus envios recentes</summary>
          <button type="button" disabled={busy} onClick={() => void load()}>
            <RefreshCw size={15} /> Atualizar andamento
          </button>
          {recent.map((r) => (
            <div key={r.id}>
              <span>
                {new Date(r.createdAt).toLocaleString("pt-BR", {
                  timeZone: "America/Sao_Paulo",
                })}{" "}
                · {companyName(String(r.company))} · {stateNames[r.state]}
                {r.m8Id ? ` · ID M8 ${r.m8Id}` : ""} · {r.nextItem}/
                {r.itemCount} itens
              </span>
              {["uncertain", "rejected"].includes(r.state) && (
                <button type="button" disabled={busy || attachmentBusy} onClick={() => void retry(r)}>
                  <RefreshCw size={15} /> Tentar novamente
                </button>
              )}
              {["ready", "partial"].includes(r.state) && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void resume(r.id)}
                >
                  Continuar envio
                </button>
              )}
            </div>
          ))}
        </details>
        {noteEditor && <ServiceNoteDialog
          title={noteEditor.field === "notes" ? "Observação" : "Observação interna"}
          service={form.items[noteEditor.index].name}
          value={noteEditor.text}
          readOnly={Boolean(editing&&form.items[noteEditor.index].id)}
          onClose={() => setNoteEditor(null)}
          onSave={text => {
            setForm(f => ({...f, items:f.items.map((item,index) => index === noteEditor.index ? {...item,[noteEditor.field]:text} : item)}));
            setNoteEditor(null);
          }}
        />}
        {catalogKind && <QuoteCatalogPicker
          kind={catalogKind}
          historyContext={catalogKind === "material" ? {customer:form.customer,equipment:form.equipment} : undefined}
          existing={new Set(form.items.map(item=>`${item.kind}:${item.code.trim()}`))}
          onClose={()=>setCatalogKind(null)}
          onAdd={item=>setForm(previous=>previous.items.some(existing=>existing.kind===item.kind && existing.code===item.code) ? previous : {
            ...previous,
            items:[...previous.items,{kind:item.kind,code:item.code,name:item.name,quantity:item.quantity || "1",price:item.price || item.referencePrice || "0"}],
          })}
        />}
      </main>
      {addingEquipment&&<EquipmentCreateDialog source={proposal ? "visits" : "service-order"} proposalId={proposal?.id} customer={{id:proposal?.leadId ? "lead:"+proposal.leadId : "m8:"+form.customer,name:names.customer}} onClose={()=>setAddingEquipment(false)} onCreated={equipment=>{set("equipment",String(equipment.id));setNames(n=>({...n,equipment:equipment.name}));setEquipmentPending(!!equipment.integrationPending);setAddingEquipment(false);}}/>}
    </>
  );
}

function ServiceNoteDialog({title,service,value,onClose,onSave,readOnly=false}:{title:string;service:string;value:string;onClose:()=>void;onSave:(text:string)=>void;readOnly?:boolean}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [text,setText] = useState(value);
  useEffect(() => { dialog.current?.showModal(); }, []);
  return <dialog ref={dialog} className="os-note-dialog" aria-labelledby="os-note-title" onCancel={onClose}>
    <header><h2 id="os-note-title">{title}</h2><button type="button" onClick={onClose}>Fechar</button></header>
    <p>{service}</p>
    <label><span>{title}</span><textarea readOnly={readOnly} autoFocus rows={10} maxLength={20000} value={text} onChange={event=>setText(event.target.value)} /></label>
    <footer><button type="button" onClick={onClose}>Cancelar</button>{!readOnly&&<button type="button" className="primary" onClick={()=>onSave(text)}>Salvar observação</button>}</footer>
  </dialog>;
}
