"use client";
import {createPortal} from "react-dom";
import {EquipmentEditDialog} from "./equipment-edit-button";
import ActionNotice from "./action-notice";
import { useEffect, useRef, useState } from "react";
import { MoreVertical, ClipboardPlus, Ban, RotateCcw, Link2, Pencil, X, FilePlus2, CircleMinus } from "lucide-react";
import { apiFetch } from "@/lib/client-api-cache";
import {crmApi} from "./crm-api";
import {useSessionAccess} from "./session-access";
import {canOpenPath} from "@/lib/user-modules";
import {activeCompanyIds} from "@/lib/company-names";
import Link from "next/link";
import {processedOrder} from "@/lib/service-orders/edit-status";
import LinkOrder from "./link-order";
import ScheduleOrderButton from "./schedule-order-button";
import { TaskDrawer } from "./tasks-dashboard";
import "./create-linked-task.css";
type LinkContext = {
  orderStatus?: string | null;
  orderId?: string;
  orderCompany?: number | string;
  equipmentId?: string;
  number?: string;
  onEquipmentActivityChange?:()=>void;
  onEquipmentSaved?:()=>void;
  allowEquipmentEdit?:boolean;
  equipmentInactive?:boolean;
  equipmentActivityBusy?:boolean;
};
export default function CreateLinkedTask(props: LinkContext) {
  const {modules} = useSessionAccess();
  const canUseClosings = !modules || canOpenPath(modules,"/crm");
  const canCreateClosing = activeCompanyIds.includes(String(props.orderCompany));
  const trigger = useRef<HTMLButtonElement>(null);
  const [portalHost,setPortalHost]=useState<HTMLElement|null>(null);
  useEffect(()=>setPortalHost(trigger.current?.closest("dialog")||document.body),[]);
  const [editingEquipment,setEditingEquipment]=useState(false);
  const [creating, setCreating] = useState(false),
    [created, setCreated] = useState<string | null>(null);
  const menu = useRef<HTMLDivElement>(null);
  const [linking, setLinking] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const linkDialog = useRef<HTMLDialogElement>(null);
  const removeDialog = useRef<HTMLDialogElement>(null);
  const closingRequest = useRef(crypto.randomUUID());
  const [closing,setClosing] = useState<{id:string;version:number}|null>(null);
  const [closingLoaded,setClosingLoaded] = useState(false);
  const [closingBusy,setClosingBusy] = useState(false);
  const [closingError,setClosingError] = useState("");
  const [removingClosing,setRemovingClosing] = useState(false);
  const [removeReason,setRemoveReason] = useState("");
  useEffect(() => { if (linking) linkDialog.current?.showModal(); }, [linking]);
  useEffect(() => { if (removingClosing) removeDialog.current?.showModal(); }, [removingClosing]);
  useEffect(() => {
    if (!menuOpen || !canUseClosings || !props.orderId || !props.orderCompany) return;
    const controller = new AbortController();
    setClosingLoaded(false);
    setClosingError("");
    void crmApi(`?closingForOrder=1&company=${encodeURIComponent(String(props.orderCompany))}&orderId=${encodeURIComponent(props.orderId)}`,undefined,controller.signal)
      .then(data => {setClosing(data.closing);setClosingLoaded(true);})
      .catch(error => {if (!controller.signal.aborted) {setClosingError((error as Error).message);setClosingLoaded(true);}});
    return () => controller.abort();
  }, [menuOpen,canUseClosings,props.orderId,props.orderCompany]);
  async function generateClosing(){
    if (!props.orderId || !props.orderCompany || closingBusy) return;
    setClosingBusy(true);setClosingError("");
    try {
      const result=await crmApi("",{action:"create-closing",id:closingRequest.current,company:props.orderCompany,orderId:props.orderId,origin:"OS Existente"});
      window.location.assign(`/crm/fechamentos/${result.id}`);
    } catch(error) {setClosingError((error as Error).message);setClosingBusy(false);}
  }
  async function removeClosing(event:React.FormEvent){
    event.preventDefault();
    if (!closing || !removeReason.trim() || closingBusy) return;
    setClosingBusy(true);setClosingError("");
    try {
      await crmApi("",{action:"cancel-closing",id:closing.id,version:closing.version,reason:removeReason});
      setClosing(null);setRemovingClosing(false);setRemoveReason("");
      closingRequest.current=crypto.randomUUID();
    } catch(error) {setClosingError((error as Error).message);}
    finally {setClosingBusy(false);}
  }
  return (
    <span className="linked-task-actions" onClick={(e) => e.stopPropagation()}>
      <button
        ref={trigger}
        type="button"
        className="linked-task-menu-trigger"
        onClick={(e) => {
          const box = e.currentTarget.getBoundingClientRect();
          const menuHeight=(props.orderId?250:props.onEquipmentActivityChange?108:60)+(props.allowEquipmentEdit?48:0);
          if (menu.current) {
            menu.current.style.left =
              Math.max(8, Math.min(box.right - 184, window.innerWidth - 200)) +
              "px";
            menu.current.style.top =
              (box.bottom + menuHeight > window.innerHeight
                ? Math.max(8, box.top - (menuHeight-4))
                : box.bottom + 4) + "px";
            menu.current.togglePopover();
          }
        }}

        aria-label={
          props.orderId
            ? `Ações da OS ${props.number || props.orderId}`
            : "Ações do equipamento"
        }
        title="Mais ações"
      >
        <MoreVertical size={17} />
      </button>
      {portalHost && createPortal(<>
      <div ref={menu} onToggle={(e) => setMenuOpen(e.newState === "open")} popover="auto" className="linked-task-menu">
        <button
          type="button"
          onClick={() => {
            menu.current?.hidePopover();
            setCreating(true);
          }}
        >
          <ClipboardPlus size={17} aria-hidden="true"/> Criar tarefa
        </button>
        {props.allowEquipmentEdit&&props.equipmentId&&<button type="button" disabled={props.equipmentActivityBusy} onClick={()=>{menu.current?.hidePopover();setEditingEquipment(true);}}><Pencil size={17} aria-hidden="true"/>Editar equipamento</button>}
        {props.onEquipmentActivityChange&&<button type="button" className="equipment-activity-menu-action" disabled={props.equipmentActivityBusy} onClick={()=>{menu.current?.hidePopover();props.onEquipmentActivityChange?.();}}>{props.equipmentInactive?<RotateCcw size={17} aria-hidden="true"/>:<Ban size={17} aria-hidden="true"/>}{props.equipmentActivityBusy?'Salvando…':props.equipmentInactive?'Reativar equipamento':'Inativar equipamento'}</button>}
        {menuOpen && props.orderId && props.orderCompany && <>
          {props.orderStatus != null && !processedOrder(props.orderStatus) && <Link className="edit-order-menu-link" href={`/OrdemServico/editar?empresa=${props.orderCompany}&id=${props.orderId}`} onClick={()=>menu.current?.hidePopover()}><Pencil size={17}/> Editar OS</Link>}
          <ScheduleOrderButton company={Number(props.orderCompany)} orderId={props.orderId}/>
          <button type="button" onClick={() => { menu.current?.hidePopover(); setLinking(true); }}><Link2 size={17} aria-hidden="true"/> Vincular OS</button>
          {canUseClosings && (!closingLoaded ? <button type="button" disabled>Consultando fechamento…</button> : closing ? <>
            <Link className="edit-order-menu-link" href={`/crm/fechamentos/${closing.id}`} onClick={()=>menu.current?.hidePopover()}><FilePlus2 size={17}/> Abrir fechamento</Link>
            <button type="button" disabled={closingBusy} onClick={() => {menu.current?.hidePopover();setClosingError("");setRemovingClosing(true);}}><CircleMinus size={17} aria-hidden="true"/> Remover do fechamento</button>
          </> : !closingError && canCreateClosing && <button type="button" disabled={closingBusy} onClick={() => void generateClosing()}><FilePlus2 size={17} aria-hidden="true"/> {closingBusy ? "Gerando fechamento…" : "Gerar fechamento"}</button>)}
        </>}
        {closingError && <p className="linked-task-menu-error" role="alert">{closingError}</p>}
      </div>
      {editingEquipment&&props.equipmentId&&<EquipmentEditDialog id={props.equipmentId} onClose={()=>setEditingEquipment(false)} onSaved={()=>{setEditingEquipment(false);props.onEquipmentSaved?.();}}/>}
      {linking && props.orderId && props.orderCompany && <dialog ref={linkDialog} className="linked-task-dialog order-link-dialog" aria-label="Vincular OS" onCancel={() => setLinking(false)}>
        <header className="order-link-dialog-heading"><span className="order-link-heading-icon"><Link2 size={22}/></span><div><h2>Vincular OS</h2><p>Relacione outra ordem de serviço a esta OS.</p></div><button type="button" aria-label="Fechar vínculo de OS" onClick={() => { linkDialog.current?.close(); setLinking(false); }}><X size={20}/></button></header>
        <LinkOrder company={props.orderCompany} id={props.orderId} initiallyOpen/>
      </dialog>}
      {removingClosing && <dialog ref={removeDialog} className="linked-task-dialog order-closing-remove-dialog" aria-label="Remover do fechamento" onCancel={() => {if(!closingBusy)setRemovingClosing(false);}}>
        <form onSubmit={event => void removeClosing(event)}>
          <header><h2>Remover OS do fechamento</h2><button type="button" aria-label="Fechar" disabled={closingBusy} onClick={() => setRemovingClosing(false)}><X size={18}/></button></header>
          <p>Informe o motivo. A OS continuará no ERP e sairá da lista de fechamentos do CRM.</p>
          <label>Justificativa *<textarea required maxLength={4000} rows={4} value={removeReason} onChange={event => setRemoveReason(event.target.value)} autoFocus/></label>
          {closingError && <p role="alert" className="linked-task-menu-error">{closingError}</p>}
          <footer><button type="button" disabled={closingBusy} onClick={() => setRemovingClosing(false)}>Voltar</button><button type="submit" disabled={closingBusy || !removeReason.trim()}>{closingBusy ? "Removendo…" : "Remover do fechamento"}</button></footer>
        </form>
      </dialog>}
      {creating && (
        <LinkedTaskForm
          context={props}
          onClose={() => setCreating(false)}
          onCreated={(id) => {
            setCreating(false);
            setCreated(id);
          }}
        />
      )}
      {created && (
        <TaskDrawer
          id={created}
          onClose={() => setCreated(null)}
          onChanged={() => {}}
        />
      )}
      </>, portalHost)}
    </span>
  );
}
function LinkedTaskForm({
  context,
  onClose,
  onCreated,
}: {
  context: LinkContext;
  onClose: () => void;
  onCreated: (id: string) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null),
    [data, setData] = useState<any>(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    dialog.current?.showModal();
    let alive = true;
    const q = new URLSearchParams();
    for (const k of ["orderId", "orderCompany", "equipmentId"] as const)
      if (context[k]) q.set(k, String(context[k]));
    void apiFetch("/api/tasks/context?" + q)
      .then(async (r) => {
        const b = await r.json();
        if (!r.ok) throw Error(b.error);
        if (alive) setData(b);
      })
      .catch((e) => {
        if (alive) setError(e.message);
      });
    return () => {
      alive = false;
    };
  }, [context]);
  return (
    <dialog
      className="linked-task-dialog"
      ref={dialog}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) onClose();
      }}
      aria-label="Criar tarefa vinculada"
    >
      <header>
        <h2>Criar tarefa</h2>
        <button
          type="button"
          disabled={busy}
          onClick={onClose}
          aria-label="Fechar criação de tarefa"
        >
          ×
        </button>
      </header>
      {error && <ActionNotice type="error" onClose={()=>setError('')}>{error}</ActionNotice>}
      {!data ? (
        <p>Carregando dados do vínculo…</p>
      ) : (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            e.stopPropagation();
            setBusy(true);
            setError("");
            try {
              const fields = Object.fromEntries(new FormData(e.currentTarget));
              const r = await apiFetch("/api/tasks", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  ...fields,
                  restricted: fields.restricted === "on",
                  action: "create",
                  orderId: context.orderId,
                  orderCompany: context.orderCompany,
                }),
              });
              const b = await r.json();
              if (!r.ok) throw Error(b.error);
              if (b.task.redacted) onClose();
              else onCreated(String(b.task.id));
            } catch (e) {
              setError((e as Error).message);
            } finally {
              setBusy(false);
            }
          }}
        >
          {data.order && (
            <p>
              <strong>OS {data.order.number}</strong> · Empresa{" "}
              {data.order.company_id}
            </p>
          )}
          <p>{data.customer || "Sem cliente informado"}</p>
          <label>
            Título
            <input
              name="title"
              required
              maxLength={160}
              defaultValue={
                data.order
                  ? `Acompanhar OS ${data.order.number}`
                  : `Acompanhar ${data.equipmentName}`
              }
            />
          </label>
          <label>
            Equipamento
            <select name="equipmentId" defaultValue={data.equipment?.id || ""}>
              {!context.equipmentId && (
                <option value="">Vincular somente à OS</option>
              )}
              {data.equipments.map((e: any) => (
                <option key={e.id} value={e.id}>
                  {e.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Descrição
            <textarea name="description" maxLength={12000} />
          </label>
          <label>
            Responsável
            <select name="assignedTo" defaultValue="">
              <option value="">Não atribuído</option>
              {data.users.map((u: any) => (
                <option key={u.email} value={u.email}>
                  {u.display_name || "Funcionário sem nome"}
                </option>
              ))}
            </select>
          </label>
          <label>
            Prioridade
            <select name="priority" defaultValue="normal">
              <option value="normal">Normal</option>
              <option value="high">Alta</option>
              <option value="urgent">Urgente</option>
            </select>
          </label>
          <div className="task-due-restriction">
          <label>
            Vencimento
            <input type="date" name="dueDate" />
          </label>
          <div className="task-restriction-field"><label className="task-restriction-check"><input type="checkbox" name="restricted" /> Tarefa restrita</label><small>Oculta os detalhes da tarefa, mantendo sua existência e status visíveis.</small></div>
          </div>
          <footer>
            <button disabled={busy} type="submit">
              {busy ? "Criando…" : "Criar tarefa"}
            </button>
            <button disabled={busy} type="button" onClick={onClose}>
              Cancelar
            </button>
          </footer>
        </form>
      )}
    </dialog>
  );
}
