"use client";
import {createPortal} from "react-dom";
import {EquipmentEditDialog} from "./equipment-edit-button";
import ActionNotice from "./action-notice";
import { useEffect, useRef, useState } from "react";
import { MoreVertical, ClipboardPlus, Ban, RotateCcw, Link2, Pencil, X } from "lucide-react";
import { apiFetch } from "@/lib/client-api-cache";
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
  const [mounted,setMounted]=useState(false);
  useEffect(()=>setMounted(true),[]);
  const [editingEquipment,setEditingEquipment]=useState(false);
  const [creating, setCreating] = useState(false),
    [created, setCreated] = useState<string | null>(null);
  const menu = useRef<HTMLDivElement>(null);
  const [linking, setLinking] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const linkDialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { if (linking) linkDialog.current?.showModal(); }, [linking]);
  return (
    <span className="linked-task-actions" onClick={(e) => e.stopPropagation()}>
      <button
        type="button"
        className="linked-task-menu-trigger"
        onClick={(e) => {
          const box = e.currentTarget.getBoundingClientRect();
          const menuHeight=(props.orderId?200:props.onEquipmentActivityChange?108:60)+(props.allowEquipmentEdit?48:0);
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
      {mounted && createPortal(<>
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
        </>}
      </div>
      {editingEquipment&&props.equipmentId&&<EquipmentEditDialog id={props.equipmentId} onClose={()=>setEditingEquipment(false)} onSaved={()=>{setEditingEquipment(false);props.onEquipmentSaved?.();}}/>}
      {linking && props.orderId && props.orderCompany && <dialog ref={linkDialog} className="linked-task-dialog order-link-dialog" aria-label="Vincular OS" onCancel={() => setLinking(false)}>
        <header className="order-link-dialog-heading"><span className="order-link-heading-icon"><Link2 size={22}/></span><div><h2>Vincular OS</h2><p>Relacione outra ordem de serviço a esta OS.</p></div><button type="button" aria-label="Fechar vínculo de OS" onClick={() => { linkDialog.current?.close(); setLinking(false); }}><X size={20}/></button></header>
        <LinkOrder company={props.orderCompany} id={props.orderId} initiallyOpen/>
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
      </>, document.body)}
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
