"use client";
import TaskTiming from "./task-timing";
import {taskCode} from "@/lib/tasks/task-code";
import TaskProcessLink from "./task-process-link";
import {taskProcessLinks} from "@/lib/tasks/process-link";
import {reportTaskStage} from "@/lib/tasks/report-stage";
import {tableFilterValues} from "@/lib/table-filter-values";
import TaskMultiFilter from "./task-multi-filter";
import ModuleHeaderActions from "./module-header-actions";
import {useSessionAccess} from "./session-access";
import UnifiedCalendar from "./unified-calendar";
import ActionNotice from "./action-notice";
import {orderClosingTask,operationTask,manuallyCompletableTask,proposalReviewTask,opportunityTask} from "@/lib/tasks/completion-policy";
import TaskNoteDescription from "./task-note-description";
import { taskOriginGroup } from "@/lib/tasks/origin-group";
import {crmReviewProposalPath,crmOpportunityPath} from "@/lib/tasks/crm-review-link";
import { matchesSearch } from "@/lib/filters";

import TaskApproval from "./task-approval";
import SupportPicker from "./support-picker";
import TimeRequestApproval from "./time-request-approval";
import SaveActionIcon from "./save-action-icon";
import { userTaskColor } from "@/lib/tasks/user-color";
import { apiFetch, hasFreshApiResponse } from "@/lib/client-api-cache";
import { readTaskResponse } from "@/lib/tasks/api-response";
import "./tasks.css";
import OrderDetailLink from "./order-detail-link";
import TaskChecklists from "./task-checklists";
import TaskReminders from "./task-reminders";
import TaskStageSelect from "./task-stage-select";
import TaskCharts from "./task-charts";
import {
  FileText,
  ArrowUpRight,
  Save,
  RotateCcw,
  Trash2,
  Paperclip,
  MessageSquarePlus,
  Plus,
  Settings,
  ChevronDown,
  ListFilter,
  SlidersHorizontal,
  UserRound,
  Eye,
  ClockAlert,
  X,
  Circle,
  LoaderCircle,
  CircleCheck,
  Check,
  Flag,
  List,
  CalendarDays,
  Columns3,
  ChartNoAxesColumnIncreasing,
} from "lucide-react";
import { taskStageColumns, taskStageBoardColumns, taskColumn, taskColumns, type TaskColumn } from "@/lib/tasks/kanban";
import {
  allowedTaskAttachment,
  taskAttachmentAccept,
  taskAttachmentTypeMessage,
} from "@/lib/tasks/attachment-types";
import {
  useEffect,
  useState,
  useRef,
  createContext,
  useContext,
  type ReactNode,
  type CSSProperties,
} from "react";
import { useSearchParams } from "next/navigation";
import SiteHeader from "./site-header";
import TaskSettings from "./task-settings";
function requestAssignmentReason(onError:(message:string)=>void): string | null {
  const value = window.prompt("Justifique a mudança de responsável:");
  if (value === null) return null;
  if (!value.trim() || value.trim().length > 2000) {
    onError("Informe uma justificativa com até 2.000 caracteres.");
    return null;
  }
  return value.trim();
}
function TaskStatus({ task }: { task: any }) {
  return (
    <span
      className={
        task.status === "completed" ? "task-status-completed" : undefined
      }
    >
      {task.status === "completed"
        ? "Concluída"
        : taskColumn(task) === "overdue"
          ? "Atrasada"
          : taskColumns[taskColumn(task)]}
    </span>
  );
}
const statusNames: Record<string, string> = {
  not_started: "Não iniciado",
  in_progress: "Em andamento",
  completed: "Concluída",
};
const priorityNames: Record<string, string> = {
  normal: "Normal",
  high: "Alta",
  urgent: "Urgente",
};
const sourceNames: Record<string, string> = {
  soon: "Próximo do vencimento",
  overdue: "Vencido",
  due: "Venceu / vence hoje",
  current: "Em dia",
  scheduled: "Em dia",
  incomplete: "Dados incompletos",
};
const date = (v: string | null) =>
  v
    ? new Date(v.length === 10 ? v + "T12:00:00Z" : v).toLocaleString("pt-BR", {
        timeZone: "America/Sao_Paulo",
        ...(v.length === 10
          ? { year: "numeric", month: "2-digit", day: "2-digit" }
          : {}),
      })
    : "—";
const day = (v: string | null) => v?.slice(0, 10) || "";
function waiting(t: any) {
  const minutes = Math.max(
    0,
    Math.floor(
      (Date.parse(
        t.first_assigned_at || t.completed_at || new Date().toISOString(),
      ) -
        Date.parse(t.created_at)) /
        60000,
    ),
  );
  return minutes >= 1440
    ? `${Math.floor(minutes / 1440)} dias e ${Math.floor((minutes % 1440) / 60)} h`
    : `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}
async function api(url: string, body?: unknown, signal?: AbortSignal) {
  const action=body as any;
  if(url==='/api/tasks'&&action&&(action.action==='move'&&action.column==='completed'||action.action==='approval_close')){
    const current=await api('/api/tasks?id='+encodeURIComponent(action.id),undefined,signal);
    if(!current.canComplete)throw Error('Somente o responsável pela tarefa, administradores e gestores podem concluí-la. Use Fechar para sair sem encerrar o processo.');
    if(current.requiresCompletionConfirmation){
      if(!window.confirm(`Deseja realmente concluir a tarefa de ${current.task.assignee_name||current.task.assigned_to||'responsável não definido'}? Esse processo será encerrado.`))throw Error('Conclusão cancelada. A tarefa permanece aberta.');
      body={...action,confirmedAssignee:current.task.assigned_to||''};
    }
  }

  const r = await apiFetch(
    url,
    body
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
          signal,
        }
      : { signal, ...(url.startsWith("/api/tasks")?{cache:"reload" as const}:{}) },
  );
  if (r.status === 401) {
    window.location.assign(
      "/login?next=" + encodeURIComponent(location.pathname + location.search),
    );
    throw Error("Sessão expirada.");
  }
  return readTaskResponse(r, "Não foi possível concluir a operação nas tarefas.");
}
let taskSnapshotRequest: Promise<any> | null = null;
async function taskSnapshot(force = false, onInitial?: (snapshot: any) => void) {
  const needsSync = force || !hasFreshApiResponse("/api/tasks");
  // Display persisted tasks without waiting for the complete equipment/alert scan.
  const initial = await api("/api/tasks");
  onInitial?.(initial);
  if (!needsSync) return initial;
  if (!taskSnapshotRequest) {
    taskSnapshotRequest = (async () => {
      await api("/api/tasks", { action: "sync" });
      return api("/api/tasks");
    })().finally(() => {
      taskSnapshotRequest = null;
    });
  }
  return taskSnapshotRequest;
}
export function TaskDrawer({
  id,
  onClose,
  onChanged,
}: {
  id: string;
  onClose: (message?: string) => void;
  onChanged?: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null),
    [data, setData] = useState<any>(null),
    [users, setUsers] = useState<any[]>([]),
    [canDeleteNotes,setCanDeleteNotes]=useState(false),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [assigned, setAssigned] = useState(""),
    [priority, setPriority] = useState("normal"),
    [followers,setFollowers] = useState<string[]>([]),
    [automatic, setAutomatic] = useState(true),
    [restricted, setRestricted] = useState(false),
    [addingNote, setAddingNote] = useState(false),
    [title, setTitle] = useState(""),
    [description, setDescription] = useState("");
  const attachmentInput = useRef<HTMLInputElement>(null);
  function accept(b: any) {
    if (b.task.redacted) { onChanged?.(); onClose(); return; }
    setRestricted(!!b.task.restricted);
    setFollowers(b.task.followers || []);
    setData(b);
    if(typeof b.canDeleteNotes === "boolean")setCanDeleteNotes(b.canDeleteNotes);
    setAssigned(b.task.assigned_to || "");
    setPriority(b.task.priority);
    setAutomatic(!b.task.priority_manual);
  }
  async function reload() {
    accept(await api("/api/tasks?id=" + id));
  }
  useEffect(() => {
    dialog.current?.showModal();
    let alive = true;
    setData(null);
    setCanDeleteNotes(false);
    setError("");
    Promise.all([api("/api/tasks?id=" + id), api("/api/tasks")])
      .then(([d, list]) => {
        if (alive) {
          accept(d);
          setUsers(list.users);
        }
      })
      .catch((e) => {
        if (alive) setError(e.message);
      });
    return () => {
      alive = false;
    };
  }, [id]);
  async function save(action: string) {
    const before = data;
    const changed =
      action === "update" &&
      (assigned.trim().toLowerCase() || null) !== data.task.assigned_to;
    const assignmentReason = changed ? requestAssignmentReason(setError) : undefined;
    if (assignmentReason === null) return;
    const startsProgress = (action === "note" || action === "update") && data.task.status === "not_started";
    if (changed || startsProgress)
      setData({
        ...data,
        task: {
          ...data.task,
          assigned_to: assigned || null,
          assignee_name: users.find((u: any) => u.email === assigned)
            ?.display_name,
          status: startsProgress || changed ? "in_progress" : data.task.status,
          kanban_column: startsProgress || changed ? "in_progress" : data.task.kanban_column,
        },
      });
    setBusy(true);
    setError("");
    try {
      accept(
        await api("/api/tasks", {
          action,
          id,
          version: data.task.version,
          ...(action === "move" ? { column: "completed" } : {}),
          assignmentReason,
          followers,
          assignedTo: assigned,
          priority,
          automaticPriority: automatic,
          ...(action === "update" && data.task.source_key?.startsWith("manual:") ? {restricted} : {}),
          title,
          description,
        }),
      );
      if (action === "note") {
        setTitle("");
        setDescription("");
        setAddingNote(false);
      }
      onChanged?.();
    } catch (e) {
      if (changed || startsProgress) accept(before);
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function removeNote(noteId:string){
    if(busy||!canDeleteNotes||!window.confirm('Deseja excluir esta nota da tarefa?'))return;
    const before=data;setBusy(true);setError('');
    setData({...data,notes:data.notes.filter((n:any)=>String(n.id)!==noteId)});
    try{setData(await api('/api/tasks',{action:'delete_note',id,noteId}));onChanged?.();}
    catch(e){setData(before);setError((e as Error).message);}finally{setBusy(false);}
  }
  async function changeStage(stageId:string|null){
    if(busy||data.task.status==='completed'||(data.task.stage_id||null)===stageId)return;
    const before=data;
    setBusy(true);setError('');
    setData({...data,task:{...data.task,stage_id:stageId,status:data.task.status==='not_started'?'in_progress':data.task.status,kanban_column:data.task.status==='not_started'?'in_progress':data.task.kanban_column}});
    try{const result=await api('/api/tasks',{action:'stage',id,version:before.task.version,stageId});setData(result);onChanged?.();}
    catch(e){setData(before);setError((e as Error).message);}finally{setBusy(false);}
  }
  async function upload(file: File | undefined) {
    if (!file) return;
    const before = data;
    setBusy(true);
    setError("");
    try {
      if (file.size > 5000000) throw Error("Selecione um arquivo de até 5 MB.");
      if (!allowedTaskAttachment(file.name))
        throw Error(taskAttachmentTypeMessage);
      if (data.task.status === "not_started")
        setData({...data, task: {...data.task, status: "in_progress", kanban_column: "in_progress"}});
      const form = new FormData();
      form.set("id", id);
      form.set("file", file);
      const r = await apiFetch("/api/tasks", { method: "POST", body: form });
      const b = await readTaskResponse(r, "Falha ao anexar o arquivo.");
      accept(b);
      onChanged?.();
    } catch (e) {
      accept(before);
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const t = data?.task;
  return (
    <dialog
      ref={dialog}
      className="task-drawer"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      aria-labelledby="task-heading"
    >
      <header>
        <div>
          <div className="task-header-meta">
            <small>TAREFA · TAR-{t?taskCode(t):id}</small>
            {t && (
              <span
                className={`task-progress-badge task-progress-${t.status}`}
                aria-label="Andamento da tarefa"
              >
                {t.task_type === "approval" && t.status !== "completed" ? (t.approval_state === "pending" ? "Aguardando aprovação" : t.approval_state === "approved" ? "Aprovada" : "Reprovada") : t.status === "completed"
                  ? "Concluído"
                  : t.status === "in_progress"
                    ? "Em andamento"
                    : "Não iniciado"}
              </span>
            )}
          </div>
          <h2 id="task-heading">{t?.title || "Carregando tarefa…"}</h2>
        </div>
        <button type="button" onClick={() => onClose()} aria-label="Fechar tarefa">
          ×
        </button>
      </header>
      {error && (
        <ActionNotice type="error" actions={<><button onClick={() => reload().catch((e) => setError(e.message))}>
            Recarregar tarefa
          </button></>} onClose={()=>setError('')}>{error}</ActionNotice>
      )}
      {t?.task_type === "approval" && crmReviewProposalPath(t.source_key) && <a href={crmReviewProposalPath(t.source_key)!}>Abrir proposta vinculada</a>}
      {t?.task_type === "approval" && <TaskApproval data={data} onChanged={()=>{void reload();onChanged?.()}}/>}
      {t && t.task_type !== "approval" && (
        <div className="task-blocks">
          <div>
            <section className="task-card">
              <h3>Informações da tarefa</h3>
              {t.parent_task_id&&<p>Tarefa principal: <a href={"/tarefas?task="+t.parent_task_id}>TAR-{t.parent_task_id}</a></p>}
              {!!t.operation_tasks?.length&&<div><h4>Operações da OS</h4><ul>{t.operation_tasks.map((child:any)=><li key={child.id}><a href={"/tarefas?task="+child.id}>TAR-{taskCode(child)}</a> · {child.status==='completed'?'Concluída':child.status==='in_progress'?'Em andamento':'Não iniciada'}</li>)}</ul></div>}
              <dl>
                <dt>Origem</dt>
                <dd>{t.origin}</dd>
                {crmOpportunityPath(t.source_key)&&<><dt>Oportunidade vinculada</dt><dd><a href={crmOpportunityPath(t.source_key)!}>Abrir oportunidade</a></dd></>}
                {t.linked_proposals?.map((p:any)=><div key={p.id}><dt>Proposta vinculada</dt><dd><a href={"/crm/propostas/"+p.id}>{p.title || "Abrir proposta"}</a></dd></div>)}
                {crmReviewProposalPath(t.source_key)&&<><dt>Proposta vinculada</dt><dd><a href={crmReviewProposalPath(t.source_key)!}>Abrir proposta</a></dd></>}
                {t.source_key?.startsWith("inspection:")&&<><dt>Plano de inspeção</dt><dd><a href={"/equipamentos/inspecoes?plan="+t.plan_id}>Abrir plano do cliente</a></dd></>}
                {t.order_id && (
                  <>
                    <dt>OS vinculada</dt>
                    <dd>
                      <OrderDetailLink
                        id={String(t.order_id)}
                        company={t.order_company}
                        number={t.order_number || String(t.order_id)}
                      >
                        OS {t.order_number || t.order_id} · Empresa{" "}
                        {t.order_company}
                      </OrderDetailLink>
                    </dd>
                  </>
                )}
                <dt>Cliente</dt>
                <dd>
                  <span>{t.customer_name || t.customer || "Não informado"}</span>
                  {t.customer_trade_name&&<small className="task-customer-detail">{t.customer_trade_name}</small>}
                  {(t.customer_city||t.customer_state)&&<small className="task-customer-detail">{[t.customer_city,t.customer_state].filter(Boolean).join(" / ")}</small>}
                </dd>
                <dt>Equipamento</dt>
                <dd>
                  {t.equipment_id ? (
                    <a
                      href={
                        "/equipamentos?equipment=" +
                        t.equipment_id +
                        (t.plan_id ? "&plan=" + t.plan_id : "")
                      }
                    >
                      {t.equipment_name}
                    </a>
                  ) : (
                    "Sem equipamento vinculado"
                  )}
                </dd>
                <dt>Situação do processo</dt>
                <dd>
                  {t.source_status === "manual"
                    ? "Cadastro manual"
                    : sourceNames[t.source_status] || t.source_status}
                </dd>
                {orderClosingTask(t) && <><dt>Conclusão</dt><dd>Automática quando a OS for Processada. Prazo: 2 dias úteis desde a criação da tarefa.</dd></>}
                <dt>Vencimento do processo{t.process_deadline_managed && <small> · Automático, conforme a etapa atual</small>}</dt>
                <dd>{t.due_at ? new Date(t.due_at).toLocaleString("pt-BR",{timeZone:"America/Sao_Paulo",dateStyle:"short",timeStyle:"short"}) : t.process_deadline_managed ? "Sem prazo configurado" : date(day(t.due_date))}{t.deadline_start_unknown && <small> · Contagem iniciada na ativação do controle de prazos; entrada histórica no fluxo indisponível.</small>}</dd>
              </dl>
              <fieldset disabled={busy || t.status === "completed" || t.source_key?.startsWith("time-request:")}>
                <label>
                  Atribuído a
                  <select
                    value={assigned}
                    onChange={(e) => setAssigned(e.target.value)}
                  >
                    <option value="">Não atribuído</option>
                    {assigned && !users.some((u) => u.email === assigned) && (
                      <option value={assigned}>
                        {t.assignee_name || "Funcionário sem nome cadastrado"}{" "}
                        (inativo)
                      </option>
                    )}
                    {users.map((u) => (
                      <option key={u.email} value={u.email}>
                        {u.display_name || "Funcionário sem nome cadastrado"}
                        {u.phone ? "" : " · Sem WhatsApp cadastrado"}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Prioridade
                  <select
                    value={priority}
                    onChange={(e) => {
                      setPriority(e.target.value);
                      setAutomatic(false);
                    }}
                  >
                    {Object.entries(priorityNames).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                </label>
                <TaskStageSelect task={t} disabled={busy || (!t.process_managed && t.status === "completed")} onChange={stageId=>void changeStage(stageId)} />
                {t.source_key?.startsWith("manual:") && <div className="task-restriction-field"><label className="task-restriction-check task-switch"><input type="checkbox" role="switch" checked={restricted} onChange={e=>setRestricted(e.target.checked)} /> Tarefa restrita</label><small>Detalhes visíveis somente ao responsável, às pessoas em acompanhamento e aos administradores.</small></div>}
                <label className="task-check task-switch">
                  <input
                    type="checkbox"
                    role="switch"
                    checked={automatic}
                    onChange={(e) => setAutomatic(e.target.checked)}
                  />{" "}
                  Atualizar prioridade automaticamente pelo alerta
                </label>
              </fieldset>
              {t.status === "completed" && (
                <p>
                  {operationTask(t)?"Tarefa concluída automaticamente pela revisão da operação.":t.source_key?.startsWith("manual:")
                    ? "Tarefa manual concluída. Você pode reabri-la em Acompanhamento."
                    : "Esta ocorrência foi concluída e não será reaberta."}
                </p>
              )}
            </section>
            <TaskChecklists key={id} taskId={id}/>
            <TaskReminders
              task={t}
              onChanged={() => void reload().catch((e) => setError(e.message))}
            />
            <section className="task-card">
              <h3>Acompanhamento</h3>
              <div className="task-followers">
                <span>Pessoas para notificação</span>
                <SupportPicker label="Pessoas para notificação" filterLabel="Pesquisar pessoa" removeLabel="Remover pessoa" disabled={busy} users={users} selected={followers} onChange={setFollowers} />
                <small>Recebem mudanças de responsável, alertas e conclusão. O responsável já recebe os avisos, sem duplicação.</small>
              </div>

              {t.status === "completed" && manuallyCompletableTask(t) && <div className="task-followup-actions">
                  <button
                    type="button"
                    disabled={busy}
                    className="task-secondary-action"
                    onClick={() => void save("reopen")}
                  >
                    <RotateCcw size={17}/>Reabrir tarefa
                  </button>
              </div>}
              {t.source_key?.startsWith("time-request:")&&<TimeRequestApproval task={t} onChanged={(message: string) => { onChanged?.(); onClose(message); }}/>}
              <dl>
                <dt>Status</dt>
                <dd>
                  <TaskStatus task={t} />
                </dd>
                <dt>Espera pela primeira atribuição</dt>
                <dd>
                  {waiting(t)}
                  {!t.first_assigned_at && t.status !== "completed"
                    ? " · Aguardando ação inicial"
                    : ""}
                </dd>
                <dt>Criado por / em</dt>
                <dd>
                  {t.creator_name || "Sistema"} · {date(t.created_at)}
                </dd>
                <dt>Última alteração</dt>
                <dd>
                  {t.modifier_name ||
                    (t.updated_by === "Sistema"
                      ? "Sistema"
                      : "Usuário sem nome cadastrado")}{" "}
                  · {date(t.updated_at)}
                </dd>
                {t.completed_at && (
                  <>
                    <dt>Concluída em</dt>
                    <dd>{date(t.completed_at)}</dd>
                  </>
                )}
              </dl>
              <p>
                {proposalReviewTask(t)?"Finalize a revisão na proposta. A tarefa acompanha automaticamente o andamento da revisão.":operationTask(t)?"Esta tarefa será concluída automaticamente quando a operação atingir o status Revisado.":t.source_key?.startsWith("manual:")
                  ? "Esta tarefa manual pode ser concluída aqui ou pelo Kanban."
                  : "Esta tarefa será concluída automaticamente quando a pendência do processo de origem for resolvida."}
              </p>
            </section>
            {data.notifications.length > 0 && (
              <section className="task-card">
                <h3>Avisos por WhatsApp</h3>
                {data.notifications.map((n: any) => (
                  <p key={n.id}>
                    {n.recipient_name || "Funcionário sem nome cadastrado"} · {n.kind === "completed" ? "Conclusão" : n.kind === "reminder" ? "Alerta" : "Atribuição"}
                    <small>
                      {
                        {
                          pending: n.attempts > 0 ? (n.leased_until && new Date(n.leased_until).getTime() < Date.now() ? "Envio sem confirmação; verifique a execução no n8n e no WhatsApp" : "Envio iniciado; aguardando confirmação") : "Aguardando envio pelo n8n",
                          sent: "Enviado",
                          skipped:
                            "Não enviado: aviso desatualizado ou destinatário indisponível",
                        }[n.state as string]
                      }{" "}
                      · {date(n.created_at)}
                    </small>
                  </p>
                ))}
              </section>
            )}
          </div>
          <aside>
            <section className="task-card">
              <h3>Anexos ({data.attachments.length})</h3>
              <div className="task-attachment-action">
                <button type="button" className="task-secondary-action" disabled={busy} onClick={()=>attachmentInput.current?.click()}><Paperclip size={17}/><span>Anexar arquivo</span></button>
                <span className="task-upload-limit">Até 5 MB por arquivo</span>
                <input
                  ref={attachmentInput}
                  style={{display:"none"}}
                  aria-label="Selecionar anexo"
                  disabled={busy}
                  type="file"
                  accept={taskAttachmentAccept}
                  onChange={(e) => {
                    void upload(e.target.files?.[0]);
                    e.target.value = "";
                  }}
                />
              </div>
              <small className="task-upload-help">{taskAttachmentTypeMessage}</small>
              {data.attachments.map((a: any) => (
                <p key={a.id}>
                  <a
                    className="task-attachment-link"
                    href={"/api/tasks/attachments/" + a.id}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {a.filename}
                  </a>
                  <small>
                    {a.created_name} · {date(a.created_at)} ·{" "}
                    {Math.ceil(a.size / 1024)} KB
                  </small>
                </p>
              ))}
            </section>
            <section className="task-card">
              <h3>Notas ({data.notes.length})</h3>
              <button
                type="button"
                className="task-secondary-action task-add-note"
                disabled={busy}
                aria-expanded={addingNote}
                onClick={() => setAddingNote(!addingNote)}
              >
                {addingNote ? <X size={17}/> : <MessageSquarePlus size={17}/>}
                <span>{addingNote ? "Cancelar nota" : "Incluir nota"}</span>
              </button>
              {addingNote && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void save("note");
                  }}
                >
                  <label>
                    Título da nota
                    <input
                      required
                      maxLength={160}
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                    />
                  </label>
                  <label>
                    Descritivo da nota
                    <textarea
                      required
                      maxLength={12000}
                      rows={5}
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                    />
                  </label>
                  <button disabled={busy} aria-label="Salvar nota" title="Salvar nota"><SaveActionIcon /></button>
                </form>
              )}
              <div className="task-notes-timeline">
              {data.notes.map((n: any) => (
                <article key={n.id} className={`task-note ${n.automatic ? "task-note-system" : "task-note-user"}`} style={{"--note-color": n.automatic ? "#94a3b8" : userTaskColor(n.created_by,users.find((u:any)=>u.email?.toLowerCase()===n.created_by?.toLowerCase())?.task_color)} as CSSProperties}>
                  <div className="task-note-heading"><strong>{n.title}</strong>{canDeleteNotes&&<button type="button" disabled={busy} title="Excluir nota" aria-label={"Excluir nota: "+n.title} onClick={()=>void removeNote(String(n.id))}><Trash2 size={15}/></button>}</div>
                  <small>
                    {date(n.created_at)} · {n.created_name}
                    <span className="task-note-origin">{n.automatic ? "Automática do sistema" : "Nota do usuário"}</span>
                  </small>
                  <TaskNoteDescription description={n.description}/>
                  {n.quote_id && (
                    <a
                      href={`/orcamentos/novo?id=${encodeURIComponent(n.quote_id)}`}
                    >
                      Abrir orçamento
                    </a>
                  )}
                </article>
              ))}
              </div>
            </section>
          </aside>
          <footer className="task-completion-footer">
              <button type="button" className="button task-close-action" disabled={busy} onClick={()=>onClose()}><X size={17}/>Fechar</button>
              <button type="button" disabled={busy} className="task-save-action" onClick={()=>void save(t.status==="completed"||t.source_key?.startsWith("time-request:")?"followers":"update")}><Check size={18}/>Salvar tarefa</button>
              {t.status!=="completed"&&manuallyCompletableTask(t)&&<button
                type="button"
                disabled={busy || !data.canComplete}
                title={!data.canComplete ? "Somente o responsável, administradores e gestores podem concluir esta tarefa." : undefined}
                className="task-complete-action"
                onClick={() => void save("move")}
              >
                <Flag size={18}/>Finalizar Tarefa
              </button>}
              {t.status!=="completed"&&opportunityTask(t)&&<p className="task-completion-help">Esta tarefa acompanha a oportunidade. O encerramento ocorre pela análise da perda ou após o faturamento das OSs e a revisão da programação.</p>}
              {t.status!=="completed"&&manuallyCompletableTask(t)&&!data.canComplete&&<p className="task-completion-help">Esta tarefa está com outro responsável. Use Salvar tarefa para manter o processo aberto.</p>}
          </footer>
        </div>
      )}
    </dialog>
  );
}

export default function TasksDashboard() {
  const params = useSearchParams(),
    [data, setData] = useState<any>(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [mine, setMine] = useState(params.get("mine") === "1"),
    [following, setFollowing] = useState(false),
    [responsible, setResponsible] = useState<string[] | undefined>(undefined),
    [responsibilitySort,setResponsibilitySort] = useState<{field:string;direction:number}|null>(null),
    [departments, setDepartments] = useState<string[] | undefined>(undefined),
    [creator, setCreator] = useState("all"),
    [originFilter, setOriginFilter] = useState("all"),
    [period, setPeriod] = useState("all"),
    [sort, setSort] = useState("status"),
    [view, setView] = useState("kanban"),
    [kanbanView, setKanbanView] = useState("responsible"),
    [tab, setTab] = useState("tasks"),
    [creating, setCreating] = useState(false),
    [newTaskType,setNewTaskType] = useState("standard"),
    [status, setStatus] = useState("active"),
    [query, setQuery] = useState(""),
    [selected, setSelected] = useState<string | null>(params.get("task"));
  const pan = useRef<{
    x: number;
    y: number;
    left: number;
    top: number;
    list: HTMLElement | null;
  } | null>(null);
  const createForm = useRef<HTMLFormElement>(null);
  const [newAssignee, setNewAssignee] = useState("");
  useEffect(() => {
    if (creating) {
      createForm.current?.scrollIntoView({
        behavior: "smooth",
        block: "center",
      });
      createForm.current
        ?.querySelector<HTMLInputElement>('input[name="title"]')
        ?.focus({ preventScroll: true });
    }
  }, [creating]);
  const [stages,setStages]=useState<any[]>([]),[stagesLoading,setStagesLoading]=useState(false),[newStage,setNewStage]=useState<string|null>(null);
  useEffect(()=>{if(tab!=="tasks")return;let alive=true;setStagesLoading(true);api('/api/task-stages').then(b=>{if(alive)setStages(b.stages);}).catch(e=>{if(alive)setError(e.message);}).finally(()=>{if(alive)setStagesLoading(false);});return()=>{alive=false;};},[tab]);
  const lastCardDrag = useRef(0);
  const [dragging, setDragging] = useState<string | null>(null);
  const optimisticTask = useRef<any>(null);
  const completionRequests = useRef(new Set<string>());
  const [completing, setCompleting] = useState<Set<string>>(new Set());
  const snapshotRevision = useRef(0);
  function applySnapshot(b: any) {
    const pending = optimisticTask.current;
    setData(
      pending
        ? {
            ...b,
            tasks: b.tasks.map((t: any) =>
              String(t.id) === String(pending.id) ? pending : t,
            ),
          }
        : b,
    );
  }
  async function load() {
    const revision = snapshotRevision.current;
    const b = await api("/api/tasks");
    if (revision === snapshotRevision.current) applySnapshot(b);
  }
  const [syncing, setSyncing] = useState(false);
  const syncingRef = useRef(false);
  async function sync(force = true) {
    if (optimisticTask.current || completionRequests.current.size || syncingRef.current) return;
    syncingRef.current = true;
    setSyncing(true);
    setError("");
    try {
      const revision = snapshotRevision.current;
      const snapshot = await taskSnapshot(force, initial => {
        if (revision === snapshotRevision.current) applySnapshot(initial);
      });
      if (revision === snapshotRevision.current) applySnapshot(snapshot);
    } catch (e) {
      setError((e as Error).message);
      try {
        await load();
      } catch {}
    } finally {
      syncingRef.current = false;
      setSyncing(false);
    }
  }
  useEffect(() => {
    void sync(false);
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void sync(false);
    }, 60000);
    return () => clearInterval(timer);
  }, []);
  const responsibleOptions = new Map<string, string>();
  for (const u of data?.users || [])
    responsibleOptions.set(
      u.email.toLowerCase(),
      u.display_name || "Funcionário sem nome cadastrado",
    );
  for (const t of data?.tasks || [])
    if (t.assigned_to && !responsibleOptions.has(t.assigned_to.toLowerCase()))
      responsibleOptions.set(
        t.assigned_to.toLowerCase(),
        t.assignee_name || "Funcionário sem nome cadastrado",
      );
  const userDepartments = new Map<string,string>((data?.users || []).map((u:any)=>[u.email.trim().toLowerCase(),(u.department || "").trim()]));
  const taskDepartment = (t:any) => (t.assignee_department || userDepartments.get(t.assigned_to?.trim().toLowerCase()) || "").trim();
  const departmentOptions = [{id:"__none",name:"Sem setor"}, ...Array.from(new Set<string>([...userDepartments.values(),...(data?.tasks || []).map(taskDepartment)].filter(Boolean))).sort((a,b)=>a.localeCompare(b,"pt-BR")).map(name=>({id:name,name}))];
  const matchesResponsibility = (t:any) =>
    (responsible===undefined || responsible.includes(t.assigned_to?.trim().toLowerCase() || "unassigned")) &&
    (departments===undefined || departments.includes(taskDepartment(t) || "__none"));
  const creatorOptions = new Map<string,string>();
  for (const task of data?.tasks || []) {
    if(task.redacted || typeof task.created_by !== 'string' || !task.created_by.trim())continue;
    const key=task.created_by.trim().toLowerCase();
    if(!creatorOptions.has(key))creatorOptions.set(key,task.creator_name||(key==='sistema'?'Sistema':'Usuário sem nome cadastrado'));
  }
  const matchesCreator = (task:any) => creator==='all' || (!task.redacted && typeof task.created_by==='string' && task.created_by.trim().toLowerCase()===creator);
  const followsTask = (task:any) => !!data?.email && (task.followers || []).some((email:string) => email.trim().toLowerCase() === data.email.trim().toLowerCase());
  const chartTasks = (data?.tasks || []).filter((t: any) =>
    matchesCreator(t) && matchesResponsibility(t) &&
    (status !== "overdue" || taskColumn(t) === "overdue") &&
    (!following || followsTask(t)) &&
    (!mine || t.is_mine === true || (t.is_mine === undefined && t.assigned_to?.trim().toLowerCase() === data?.email?.trim().toLowerCase())) &&
    (!params.get("inspection") || t.source_key === "inspection:"+params.get("inspection")) &&
    (!params.get("equipment") || String(t.equipment_id) === params.get("equipment")),
  );
  const matchesTaskFilters = (t:any, skip="") =>
      (skip==="creator" || matchesCreator(t)) &&
      (skip==="responsible" || responsible===undefined || responsible.includes(t.assigned_to?.trim().toLowerCase() || "unassigned")) &&
      (skip==="department" || departments===undefined || departments.includes(taskDepartment(t) || "__none")) &&
      (!following || followsTask(t)) &&

      (!mine ||
        t.is_mine === true ||
        (t.is_mine === undefined &&
          t.assigned_to?.trim().toLowerCase() ===
            data.email?.trim().toLowerCase())) &&
      (!params.get("equipment") ||
        String(t.equipment_id) === params.get("equipment")) &&
      (!params.get("inspection")||t.source_key==="inspection:"+params.get("inspection"))&&
      (skip==="origin" || originFilter === "all" || t.origin === originFilter) &&
      (skip==="period" || period === "all" ||
        (() => {
          const today = new Date().toLocaleDateString("sv-SE", {
            timeZone: "America/Sao_Paulo",
          });
          const due = day(t.due_date);
          const delta =
            (Date.parse(due + "T12:00:00Z") -
              Date.parse(today + "T12:00:00Z")) /
            86400000;
          return period === "today"
            ? delta === 0
            : delta >= 0 && delta <= (period === "week" ? 7 : 30);
        })()) &&
      (skip==="status" || status === "all" || status === "active"
        ? skip==="status" || status === "all" || t.status !== "completed"
        : taskColumn(t) === status) &&
      (!query ||
        matchesSearch(`${t.id} TAR-${taskCode(t)} ${t.title} ${t.equipment_name} ${t.customer} ${t.origin} ${t.assignee_name || ""}`
          .toLocaleLowerCase("pt-BR"), query.toLocaleLowerCase("pt-BR")));

  const rows = (data?.tasks || []).filter((t:any)=>matchesTaskFilters(t));
  const filterValue=(t:any,column:string):string=>column==="responsible"?(t.assigned_to?.trim().toLowerCase() || "unassigned"):column==="department"?(taskDepartment(t)||"__none"):column==="creator"?(!t.redacted?t.created_by?.trim().toLowerCase()||"":""):t.origin||"";
  const availableValues=(column:string)=>tableFilterValues<any>((data?.tasks || []).filter((t:any)=>matchesTaskFilters(t,column)),column,{},filterValue);
  const availableResponsible=new Set(availableValues("responsible"));
  const availableDepartments=new Set(availableValues("department"));
  const availableCreators=new Set(availableValues("creator"));
  const statusCandidates=(data?.tasks || []).filter((t:any)=>matchesTaskFilters(t,"status"));
  const availableStatuses=new Set(statusCandidates.map((t:any)=>taskColumn(t)));
  const periodCandidates=(data?.tasks || []).filter((t:any)=>matchesTaskFilters(t,"period"));
  const availablePeriod=(days:number)=>periodCandidates.some((t:any)=>{
    const today=new Date().toLocaleDateString("sv-SE",{timeZone:"America/Sao_Paulo"});
    const delta=(Date.parse(day(t.due_date)+"T12:00:00Z")-Date.parse(today+"T12:00:00Z"))/86400000;
    return delta>=0 && delta<=days;
  });

  // Completed tasks remain below open tasks in every ordering.
  const statusOrder = { overdue: 0, pending: 1, in_progress: 2, completed: 3 };
  rows.sort((a: any, b: any) => {
    if(responsibilitySort){const value=(t:any)=>responsibilitySort.field==="department"?taskDepartment(t):(responsibleOptions.get(t.assigned_to?.toLowerCase())||"Não atribuído");const result=value(a).localeCompare(value(b),"pt-BR")*responsibilitySort.direction;if(result)return result;}
    const completed =
      Number(a.status === "completed") - Number(b.status === "completed");
    if (completed) return completed;
    if (sort === "due")
      return (day(a.due_date) || "9999").localeCompare(
        day(b.due_date) || "9999",
      );
    const statusDiff = sort === "status"
      ? statusOrder[taskColumn(a)] - statusOrder[taskColumn(b)]
      : 0;
    return (
      statusDiff ||
      (sort === "oldest" ? 1 : -1) *
        (String(a.created_at).localeCompare(String(b.created_at)) ||
          Number(a.id) - Number(b.id))
    );
  });
  function assigneeStyle(
    email?: string | null,
    configured?: string | null,
  ): CSSProperties {
    const color = userTaskColor(
      email,
      (data?.users || []).find(
        (u: any) => u.email.toLowerCase() === email?.toLowerCase(),
      )?.task_color || configured,
    );
    return {
      "--assignee-color": color,
      "--assignee-tint": color + "12",
    } as CSSProperties;
  }
  function boardColumn(t: any): string {
    if (kanbanView === "origin") return taskOriginGroup(t);
    if (kanbanView === "stage") return taskStageColumns(t)[0][0];
    if (kanbanView === "responsible")
      return t.assigned_to?.toLowerCase() || "unassigned";
    if (t.status === "completed") return "completed";
    if (kanbanView === "deadline") {
      const today = new Date().toLocaleDateString("sv-SE", {
        timeZone: "America/Sao_Paulo",
      });
      return taskColumn(t) === "overdue"
        ? "overdue"
        : "on_time";
    }
    return t.status === "in_progress" ? "in_progress" : "pending";
  }
  let boardColumns: [string, string][] =
    kanbanView === "responsible"
      ? [
          ["unassigned", "Não atribuído"],
          ...Array.from(responsibleOptions.entries()).sort((a, b) =>
            a[1].localeCompare(b[1], "pt-BR"),
          ),
        ]
      : kanbanView === "deadline"
        ? [
            ["on_time", "Dentro do prazo"],
            ["overdue", "Atrasado"],
            ["completed", "Concluído"],
          ]
        : [
            ["pending", "Não iniciado"],
            ["in_progress", "Em andamento"],
            ["completed", "Concluído"],
          ];
  if (kanbanView === "origin") boardColumns = [...new Set<string>(rows.map((t:any) => taskOriginGroup(t)))].sort((a,b)=>a.localeCompare(b,"pt-BR")).map(origin=>[origin,origin]);
  if(kanbanView === "stage"){
    boardColumns = taskStageBoardColumns(rows);
  }
  if (kanbanView === "responsible") {
    if (mine) {
      const currentUser = data?.email?.trim().toLowerCase();
      const ownResponsibleKeys = new Set(rows.map((task: any) => boardColumn(task)));
      boardColumns = boardColumns.filter(([key]) =>
        key !== "unassigned" && (key === currentUser || ownResponsibleKeys.has(key)),
      );
    }
    const counts = new Map<string, number>();
    for (const task of rows) {
      const key = boardColumn(task);
      counts.set(key, (counts.get(key) || 0) + 1);
    }
    boardColumns.sort((a, b) => {
      if (a[0] === "unassigned") return -1;
      if (b[0] === "unassigned") return 1;
      return (
        (counts.get(b[0]) || 0) - (counts.get(a[0]) || 0) ||
        a[1].localeCompare(b[1], "pt-BR")
      );
    });
  }
  async function dropTask(id: string, column: string) {
    if (kanbanView === "origin") return;
    const task = data?.tasks.find((t: any) => String(t.id) === id);
    if (
      !task ||
      busy ||
      completionRequests.current.has(id) ||
      task.status === "completed" ||
      boardColumn(task) === column
    )
      return;
    if(kanbanView === "stage"){
      setError("As macroetapas acompanham o processo automaticamente. Abra a tarefa para consultar ou alterar sua etapa no processo de origem.");
      setDragging(null);
      return;
    }
    if (kanbanView !== "responsible") {
      if (kanbanView === "deadline" && column !== "completed") {
        setError(
          "A situação do prazo é calculada pela data de vencimento. Abra a tarefa para consultar ou ajustar essa data.",
        );
        return;
      }
      return moveTask(id, column as TaskColumn);
    }
    const assignmentReason = requestAssignmentReason(setError);
    if (assignmentReason === null) return;
    const preview = {
      ...task,
      assigned_to: column === "unassigned" ? null : column,
      assignee_name: responsibleOptions.get(column),
      status: column === "unassigned" ? "not_started" : "in_progress",
      kanban_column: null,
    };
    optimisticTask.current = preview;
    snapshotRevision.current++;
    setData((d: any) => ({
      ...d,
      tasks: d.tasks.map((t: any) => (String(t.id) === id ? preview : t)),
    }));
    setBusy(true);
    setError("");
    try {
      const result = await api("/api/tasks", {
        action: "update",
        assignmentReason,
        id,
        version: task.version,
        assignedTo: column === "unassigned" ? "" : column,
        priority: task.priority,
        automaticPriority: !task.priority_manual,
      });
      optimisticTask.current = null;
      snapshotRevision.current++;
      setData((d: any) => ({
        ...d,
        tasks: d.tasks.map((t: any) =>
          String(t.id) === id ? { ...t, ...result.task } : t,
        ),
      }));
    } catch (e) {
      optimisticTask.current = null;
      setData((d: any) => ({
        ...d,
        tasks: d.tasks.map((t: any) => (String(t.id) === id ? task : t)),
      }));
      setError((e as Error).message);
      await load().catch(() => {});
    } finally {
      setBusy(false);
      setDragging(null);
    }
  }
  async function saveCompletion(task: any, reopen: boolean) {
    const id = String(task.id);
    if (busy || optimisticTask.current || completionRequests.current.has(id) || !manuallyCompletableTask(task)) return;
    completionRequests.current.add(id);
    setCompleting(new Set(completionRequests.current));
    snapshotRevision.current++;
    setError("");
    setDragging(null);
    try {
      const result = await api("/api/tasks", {
        action: reopen ? "reopen" : "move",
        id,
        version: task.version,
        ...(reopen ? {} : { column: "completed" }),
      }, AbortSignal.timeout(30000));
      snapshotRevision.current++;
      setData((previous: any) => ({
        ...previous,
        tasks: previous.tasks.map((t: any) =>
          String(t.id) === id ? { ...t, ...result.task } : t,
        ),
      }));
    } catch (e) {
      snapshotRevision.current++;
      setError(e instanceof Error && ["TimeoutError", "AbortError"].includes(e.name)
        ? "Não foi possível confirmar a conclusão desta tarefa. Atualize o andamento antes de tentar novamente."
        : (e as Error).message);
      void load().catch(() => {});
    } finally {
      completionRequests.current.delete(id);
      setCompleting(new Set(completionRequests.current));
    }
  }
  async function toggleCardCompletion(task: any) {
    if (busy || !manuallyCompletableTask(task)) return;
    const reopen = task.status === "completed";
    if (reopen && !window.confirm("Deseja reabrir esta tarefa?")) return;
    await saveCompletion(task, reopen);
  }
  async function moveTask(id: string, column: TaskColumn) {
    const task = data?.tasks.find((t: any) => String(t.id) === id);
    if (
      !task ||
      busy ||
      completionRequests.current.has(id) ||
      (column === "completed" && task.status === "completed")
    )
      return;
    if (column === "completed" && !manuallyCompletableTask(task)) {
      setError(
        proposalReviewTask(task)?"Finalize a revisão na proposta. Não é possível concluir esta tarefa manualmente.":operationTask(task)?"Esta tarefa será concluída automaticamente quando a operação atingir o status Revisado.":"Tarefas de alertas são concluídas automaticamente após a resolução da pendência de origem.",
      );
      setDragging(null);
      return;
    }
    if (column === "completed") return saveCompletion(task, false);
    let assignment: "keep" | "self" = "self";
    if (
      column === "in_progress" &&
      task.assigned_to &&
      task.assigned_to.toLowerCase() !== data.email?.toLowerCase()
    ) {
      assignment = window.confirm(
        `Esta tarefa está atribuída a ${task.assignee_name || "um funcionário"}. Deseja assumir a tarefa?\n\nOK: atribuir a mim.\nCancelar: manter o responsável atual.`,
      )
        ? "self"
        : "keep";
    }

    const changed =
      column === "in_progress" &&
      (!task.assigned_to ||
        (assignment === "self" &&
          task.assigned_to.toLowerCase() !== data.email?.toLowerCase()));
    const assignmentReason = changed ? requestAssignmentReason(setError) : undefined;
    if (assignmentReason === null) return;
    const preview = {
      ...task,
      status:
        column === "pending"
          ? "not_started"
          : column === "in_progress"
            ? "in_progress"
            : task.status,
      kanban_column: column,
      ...(changed
        ? {
            assigned_to: data.email,
            assignee_name: responsibleOptions.get(data.email.toLowerCase()),
          }
        : {}),
    };
    optimisticTask.current = preview;
    snapshotRevision.current++;
    setData((d: any) => ({
      ...d,
      tasks: d.tasks.map((t: any) => (String(t.id) === id ? preview : t)),
    }));
    setBusy(true);
    setError("");
    try {
      const result = await api("/api/tasks", {
        action: "move",
        id,
        version: task.version,
        column,
        assignment,
        assignmentReason,
      });
      optimisticTask.current = null;
      snapshotRevision.current++;
      setData((d: any) => ({
        ...d,
        tasks: d.tasks.map((t: any) =>
          String(t.id) === id ? { ...t, ...result.task } : t,
        ),
      }));
    } catch (e) {
      optimisticTask.current = null;
      setData((d: any) => ({
        ...d,
        tasks: d.tasks.map((t: any) => (String(t.id) === id ? task : t)),
      }));
      setError((e as Error).message);
      await load().catch(() => {});
    } finally {
      setBusy(false);
      setDragging(null);
    }
  }
  function open(id: string) {
    setSelected(String(id));
    const query = new URLSearchParams(params.toString());
    query.set("task", id);
    history.replaceState(null, "", "/tarefas?" + query);
  }
  const [analysisMessage, setAnalysisMessage] = useState("");
  function close(message?: string) {
    if (message) setAnalysisMessage(message);
    setSelected(null);
    const query = new URLSearchParams(params.toString());
    query.delete("task");
    history.replaceState(
      null,
      "",
      "/tarefas" + (query.size ? "?" + query : ""),
    );
  }
  return (
    <>
      <SiteHeader active="tasks" />
      <main className="tasks-page">
        <header className="task-heading">
          <div>
            <h1>Tarefas</h1>
            <p>Alertas, responsáveis e histórico das tratativas.</p>
            <small>Última verificação: {date(data?.syncedAt)}</small>
            {!data && <p role="status">Carregando tarefas…</p>}
            {data && syncing && <p role="status">Atualizando tarefas…</p>}
          </div>
          <div className="task-heading-actions">
            <ModuleHeaderActions><button
              type="button"
              className="task-settings-button"
              aria-label={
                tab === "settings"
                  ? "Voltar às tarefas"
                  : "Configurações de Tarefas"
              }
              title="Configurações de Tarefas"
              aria-pressed={tab === "settings"}
              onClick={() => setTab(tab === "settings" ? "tasks" : "settings")}
            >
              <Settings size={20} />
            </button></ModuleHeaderActions>
            <button
              type="button"
              className="task-new-button"
              disabled={busy}
              onClick={() => {
                setTab("tasks");
                setNewStage(null);
                setNewTaskType("standard");setCreating(true);
              }}
            >
              <Plus size={18} /> Nova tarefa
            </button>
          </div>
        </header>
        {error && (
          <ActionNotice type="error" onClose={()=>setError('')}>{error}</ActionNotice>
        )}
        {tab === "settings" ? (
          <TaskSettings />
        ) : (
          <>
            {creating && (
              <form
                ref={createForm}
                className="task-card task-manual-form"
                onSubmit={async (event) => {
                  event.preventDefault();
                  const fields = new FormData(event.currentTarget);
                  snapshotRevision.current++;
                  setBusy(true);
                  setError("");
                  try {
                    const result = await api("/api/tasks", {
                      action: "create",
                      ...Object.fromEntries(fields),
                      restricted: newTaskType === "standard" && fields.get("restricted") === "on",
                      stageId:newStage,
                    });
                    setCreating(false);
                    await load();
                    if (!result.task.redacted) open(String(result.task.id));
                  } catch (e) {
                    setError((e as Error).message);
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                <h2>Nova tarefa</h2>
                <label>Tipo de tarefa<select name="taskType" value={newTaskType} onChange={e=>setNewTaskType(e.target.value)}><option value="standard">Tarefa padrão</option><option value="approval" disabled={!!newStage}>Tarefa de aprovação</option></select></label>
                <p>Na aprovação, informe o responsável e a descrição. A decisão retorna ao solicitante; reprovações exigem justificativa.</p>
                {newStage&&<p>Etapa inicial: {stages.find(s=>s.id===newStage)?.name}</p>}
                <div className="task-manual-fields">
                  <label>
                    Título
                    <input name="title" required maxLength={160} />
                  </label>
                  <label>
                    Atribuído a
                    <select
                      key={newAssignee}
                      name="assignedTo"
                      required={newTaskType === "approval"}
                      defaultValue={newAssignee}
                    >
                      <option value="">Não atribuído</option>
                      {(data?.users || []).map((u: any) => (
                        <option key={u.email} value={u.email}>
                          {u.display_name || "Funcionário sem nome cadastrado"}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Prioridade
                    <select name="priority" defaultValue="normal">
                      {Object.entries(priorityNames).map(([key, label]) => (
                        <option key={key} value={key}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <div className="task-due-restriction">
                  <label>
                    Vencimento
                    <input type="date" name="dueDate" />
                  </label>
                  <div hidden={newTaskType === "approval"} className="task-restriction-field"><label className="task-restriction-check task-switch"><input type="checkbox" role="switch" name="restricted" /> Tarefa restrita</label><small>Detalhes visíveis somente ao responsável, às pessoas em acompanhamento e aos administradores.</small></div>
                  </div>
                </div>
                <label>
                  Descrição
                  <textarea name="description" required={newTaskType === "approval"} maxLength={12000} rows={4} />
                </label>
                <div className="task-toolbar">
                  <button disabled={busy} type="submit">
                    Criar tarefa
                  </button>
                  <button
                    disabled={busy}
                    type="button"
                    onClick={() => setCreating(false)}
                  >
                    Cancelar
                  </button>
                </div>
              </form>
            )}
            <nav
              className="task-view-navigation"
              aria-label="Modo de visualização"
            >
              <div className="task-view-segments">
                {(
                  [
                    ["list", "Lista", List],
                    ["calendar", "Calendário", CalendarDays],
                    ["kanban", "Kanban", Columns3],
                    ["chart", "Gráfico", ChartNoAxesColumnIncreasing],
                  ] as const
                ).map(([key, label, Icon]) => (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={view === key}
                    onClick={() => setView(key)}
                  >
                    <Icon size={20} strokeWidth={2} aria-hidden="true" />
                    <span>{label}</span>
                  </button>
                ))}
              </div>
            </nav>
            <details hidden={view === "chart"} className="filter-panel task-search-panel">
              <summary className="filter-toggle">
                <span><SlidersHorizontal size={17} aria-hidden="true" />Filtros de pesquisa</span>
                <ChevronDown size={17} aria-hidden="true" />
              </summary>
            <div className="task-filter-panel">
              <label>
                Pesquisar
                <input
                  placeholder="Tarefa, cliente ou equipamento"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
              </label>
              <label>
                Status
                <select
                  value={status}
                  onChange={(e) => setStatus(e.target.value)}
                >
                  {(status==="active" || statusCandidates.some((t:any)=>t.status!=="completed"))&&<option value="active">Em aberto</option>}
                  <option value="all">Todas</option>
                  {Object.entries(taskColumns).filter(([key])=>key===status || availableStatuses.has(key)).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </label>
              <TaskMultiFilter onSort={direction=>setResponsibilitySort({field:"responsible",direction})} label="Responsável" options={[{id:"unassigned",name:"Não atribuído"}, ...[...responsibleOptions.entries()].sort((a,b)=>a[1].localeCompare(b[1],"pt-BR")).map(([id,name])=>({id,name}))].filter(option=>availableResponsible.has(option.id))}
                selected={mine ? [data?.email?.toLowerCase() || ""] : responsible}
                onChange={value=>{setMine(false);setResponsible(value);}} />
              <TaskMultiFilter onSort={direction=>setResponsibilitySort({field:"department",direction})} label="Setor do responsável" options={departmentOptions.filter(option=>availableDepartments.has(option.id))} selected={departments} onChange={setDepartments} />
              <label>
                Criado por
                <select aria-label="Criado por" value={creator} onChange={e=>setCreator(e.target.value)}>
                  <option value="all">Todos os criadores</option>
                  {[...creatorOptions.entries()].filter(([key])=>availableCreators.has(key)).sort((a,b)=>a[1].localeCompare(b[1],'pt-BR')).map(([key,name])=><option key={key} value={key}>{name}</option>)}
                </select>
              </label>
              <label>
                Origem da tarefa
                <select
                  value={originFilter}
                  onChange={(e) => setOriginFilter(e.target.value)}
                >
                  <option value="all">Todas as origens</option>
                  {availableValues("origin").filter(Boolean)
                    .map((origin) => (
                      <option key={origin} value={origin}>
                        {origin}
                      </option>
                    ))}
                </select>
              </label>
              <label>
                Período
                <select
                  value={period}
                  onChange={(e) => setPeriod(e.target.value)}
                >
                  <option value="all">Todas as datas</option>
                  {(period==="today" || availablePeriod(0))&&<option value="today">Vence hoje</option>}
                  {(period==="week" || availablePeriod(7))&&<option value="week">Próximos 7 dias</option>}
                  {(period==="month" || availablePeriod(30))&&<option value="month">Próximos 30 dias</option>}
                </select>
              </label>
              <div className="filter-actions">
              <button
                type="button"
                className="text-button task-clear-filters"
                onClick={() => {
                  setQuery("");
                  setDepartments(undefined);
                  setResponsible(undefined);
                  setCreator("all");
                  setOriginFilter("all");
                  setStatus("active");
                  setPeriod("all");
                  setMine(false);
                  setFollowing(false);
                  if (params.get("equipment"))
                    history.replaceState(null, "", "/tarefas");
                }}
              >
                <X size={15} aria-hidden="true" /> Limpar
              </button>
              </div>
            </div>
            </details>
            <div className="task-results-toolbar">
              <div className="task-scope-controls">
                <strong>{view === "chart" ? chartTasks.length : rows.length} tarefas</strong>
                <button type="button" className="task-mine-toggle task-overdue-toggle"
                  aria-label="Tarefas em atraso" aria-pressed={status === "overdue"}
                  title={status === "overdue" ? "Mostrar tarefas em aberto" : "Mostrar somente tarefas em atraso"}
                  onClick={() => setStatus(status === "overdue" ? "active" : "overdue")}>
                  <ClockAlert size={15} aria-hidden="true" /><span>Tarefas em atraso</span>
                </button>
                <button type="button" className="task-mine-toggle" aria-label="Em acompanhamento"
                  aria-pressed={following}
                  title={following ? "Mostrar todas as tarefas" : "Mostrar tarefas que acompanho"}
                  onClick={() => {setFollowing(!following);setMine(false);setResponsible(undefined);}}>
                  <Eye size={15} aria-hidden="true" /><span>Em acompanhamento</span>
                </button>
                <button
                  type="button"
                  className="task-mine-toggle"
                  aria-label="Minhas tarefas"
                  aria-pressed={mine}
                  title={mine ? "Mostrar todas as tarefas" : "Mostrar somente minhas tarefas"}
                  onClick={() => {
                    setMine(!mine);
                    setFollowing(false);
                    setResponsible(undefined);
                  }}
                >
                  <UserRound size={15} aria-hidden="true" />
                  <span>Minhas tarefas</span>
                </button>
              </div>
              <div className="task-display-controls" hidden={view === "chart"}>
                {view === "kanban" && (
                  <label className="task-compact-select" title={`Agrupar por: ${{progress: "Andamento", deadline: "Prazo", responsible: "Responsável", stage: "Etapa", origin: "Origem"}[kanbanView]}`}>
                    <Columns3 size={16} aria-hidden="true" />
                    <span>Agrupar por</span>
                    <ChevronDown size={14} aria-hidden="true" />
                    <select
                      aria-label="Agrupar Kanban por"
                      value={kanbanView}
                      onChange={(e) => setKanbanView(e.target.value)}
                    >
                      <option value="progress">Andamento</option>
                      <option value="deadline">Prazo</option>
                      <option value="responsible">Responsável</option>
                      <option value="stage">Etapa</option>
                      <option value="origin">Origem da tarefa</option>
                    </select>
                  </label>
                )}

                <label className="task-compact-select" title={`Ordenar por: ${{status: "Status", recent: "Criação (mais recente)", oldest: "Criação (mais antiga)", due: "Vencimento"}[sort]}`}>
                  <ListFilter size={16} aria-hidden="true" />
                  <span>Ordenar por</span>
                  <ChevronDown size={14} aria-hidden="true" />
                  <select aria-label="Ordenar por" value={sort} onChange={(e) => setSort(e.target.value)}>
                    <option value="status">Status</option>
                    <option value="recent">Criação (mais recente)</option>
                    <option value="oldest">Criação (mais antiga)</option>
                    <option value="due">Vencimento</option>
                  </select>
                </label>
              </div>
            </div>
            {params.get("equipment") && (
              <p className="task-equipment-filter">
                Tarefas do equipamento:{" "}
                {(data?.tasks || []).find(
                  (t: any) =>
                    String(t.equipment_id) === params.get("equipment"),
                )?.equipment_name || params.get("equipment")}{" "}
                · <a href="/tarefas">Limpar filtro</a>
              </p>
            )}
            {view === "chart" ? (
              <TaskCharts tasks={chartTasks} users={data?.users || []} />
            ) : view === "kanban" ? (
              <>
                <div className="task-kanban-controls">
                  <small>
                    {kanbanView === "origin" ? "Tarefas agrupadas automaticamente pelo processo de origem. Abra uma tarefa para consultar ou atualizar seu andamento." : kanbanView === "stage" ? "As macroetapas acompanham o processo automaticamente. A etapa atual aparece em cada cartão; tarefas sem processo ficam em Outras Etapas Manuais." : kanbanView === "deadline"
                      ? "Prazo calculado pelo vencimento. Somente tarefas manuais podem ser arrastadas para Concluído."
                      : kanbanView === "responsible"
                        ? "Arraste para alterar o responsável. Tarefas concluídas permanecem no histórico."
                        : "Arraste os cartões para atualizar o andamento."}
                  </small>
                </div>
                <section
                  className="task-kanban"
                  onPointerDown={(e) => {
                    if (
                      e.button !== 0 ||
                      e.pointerType !== "mouse" ||
                      (e.target as HTMLElement).closest(
                        "button, a, input, select, .task-kanban-card",
                      )
                    )
                      return;
                    const list =
                      (e.target as HTMLElement)
                        .closest(".task-kanban-column")
                        ?.querySelector<HTMLElement>(".task-kanban-cards") ||
                      null;
                    pan.current = {
                      x: e.clientX,
                      y: e.clientY,
                      left: e.currentTarget.scrollLeft,
                      top: list?.scrollTop || 0,
                      list,
                    };
                    e.currentTarget.setPointerCapture(e.pointerId);
                    e.currentTarget.classList.add("is-panning");
                    e.preventDefault();
                  }}
                  onPointerMove={(e) => {
                    if (!pan.current) return;
                    e.currentTarget.scrollLeft =
                      pan.current.left - (e.clientX - pan.current.x);
                    if (pan.current.list)
                      pan.current.list.scrollTop =
                        pan.current.top - (e.clientY - pan.current.y);
                  }}
                  onPointerUp={(e) => {
                    pan.current = null;
                    e.currentTarget.classList.remove("is-panning");
                    if (e.currentTarget.hasPointerCapture(e.pointerId))
                      e.currentTarget.releasePointerCapture(e.pointerId);
                  }}
                  onLostPointerCapture={(e) => {
                    pan.current = null;
                    e.currentTarget.classList.remove("is-panning");
                  }}
                  style={{
                    gridTemplateColumns: `repeat(${boardColumns.length}, minmax(260px, 1fr))`,
                  }}
                  aria-label="Quadro de tarefas"
                >
                  {boardColumns.map(([key, label]) => {
                    const cards = rows.filter(
                      (t: any) => kanbanView === "stage" ? taskStageColumns(t).some(([column])=>column===key) : boardColumn(t) === key,
                    );
                    return (
                      <section
                        key={key}
                        className={
                          "task-kanban-column " + (dragging ? "drop-ready" : "")
                        }
                        style={
                          kanbanView === "responsible"
                            ? assigneeStyle(key === "unassigned" ? null : key)
                            : undefined
                        }
                        aria-label={label}
                        onDragOver={(e) => {
                          e.preventDefault();
                          e.dataTransfer.dropEffect = "move";
                        }}
                        onDrop={(e) => {
                          e.preventDefault();
                          const id = e.dataTransfer.getData("text/plain");
                          void dropTask(id, key);
                        }}
                      >
                        <h2>
                          {label} <span>{cards.length}</span>
                        </h2>
                        <div
                          className="task-kanban-cards"
                          tabIndex={0}
                          aria-label={`Tarefas: ${label}`}
                        >
                          {cards.map((t: any) => (
                            <article
                              key={t.id}
                              className={"task-kanban-card"+(taskColumn(t)==="overdue"?" task-kanban-card-overdue":"")}
                              onPointerDown={() => {
                                lastCardDrag.current = 0;
                              }}
                              onClick={(e) => {
                                if (
                                  (e.target as HTMLElement).closest(
                                    "button, a, input, select, textarea",
                                  ) ||
                                  dragging ||
                                  Date.now() - lastCardDrag.current < 250 ||
                                  window.getSelection()?.toString()
                                )
                                  return;
                                open(t.id);
                              }}
                              draggable={kanbanView !== "origin" && kanbanView !== "stage" && !busy && !t.redacted && t.status !== "completed"}
                              onDragStart={(e) => {
                                e.dataTransfer.setData(
                                  "text/plain",
                                  String(t.id),
                                );
                                e.dataTransfer.effectAllowed = "move";
                                setDragging(String(t.id));
                              }}
                              onDragEnd={() => {
                                lastCardDrag.current = Date.now();
                                setDragging(null);
                              }}
                            >
                              <div className="task-kanban-title">
                                {manuallyCompletableTask(t) ? (
                                  <button
                                    type="button"
                                    className={
                                      "task-completion-icon " +
                                      (t.status === "completed"
                                        ? "is-completed"
                                        : "")
                                    }
                                    disabled={busy || completing.has(String(t.id))}
                                    aria-busy={completing.has(String(t.id))}
                                    aria-label={
                                      t.status === "completed"
                                        ? "Reabrir tarefa"
                                        : "Concluir tarefa"
                                    }
                                    title={
                                      t.status === "completed"
                                        ? "Reabrir tarefa"
                                        : "Concluir tarefa"
                                    }
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      void toggleCardCompletion(t);
                                    }}
                                  >
                                    {completing.has(String(t.id)) ? (
                                      <LoaderCircle size={19} className="spin" />
                                    ) : t.status === "completed" ? (
                                      <CircleCheck size={19} />
                                    ) : (
                                      <Circle size={19} />
                                    )}
                                  </button>
                                ) : t.status === "completed" ? (
                                  <span
                                    className="task-completion-icon is-completed"
                                    role="img"
                                    aria-label="Tarefa concluída automaticamente"
                                    title="Concluída automaticamente"
                                  >
                                    <CircleCheck size={19} />
                                  </span>
                                ) : null}
                                <button
                                  className="task-link"
                                  onClick={() => open(t.id)}
                                >
                                  TAR-{taskCode(t)} · {t.title}
                                </button>
                              </div>
                              <TaskTiming task={t}/>
                              <p>{t.equipment_name}</p>
                              <small>{t.customer || "Não informado"}</small>
                              <small>{t.origin}</small>
                              {taskProcessLinks(t).map(link=><TaskProcessLink key={link.href} href={link.href} title={link.title} onChanged={()=>{void load().catch(e=>setError(e.message))}}/>)}
                              <small>
                                {t.assignee_name ||
                                  (t.assigned_to
                                    ? "Funcionário sem nome cadastrado"
                                    : "Não atribuído")}
                              </small>
                              {!t.redacted && <small>Etapa: {reportTaskStage(t) || (t.process_managed ? (t.process_label||"Processo vinculado") : t.stage_id ? (stages.find(stage => stage.id === t.stage_id)?.name || (stagesLoading ? "Carregando…" : "Etapa indisponível")) : "Não definida")}</small>}
                              <div className="task-card-date">
                                <small>
                                  <CalendarDays size={13} />{" "}
                                  {t.due_at ? new Date(t.due_at).toLocaleString("pt-BR",{timeZone:"America/Sao_Paulo",dateStyle:"short",timeStyle:"short"}) : t.process_deadline_managed ? "Sem prazo configurado" : date(day(t.due_date))}
                                </small>
                                <span
                                  className="task-assignee-avatar"
                                  style={assigneeStyle(
                                    t.assigned_to,
                                    t.assignee_color,
                                  )}
                                  title={t.assignee_name || "Não atribuído"}
                                >
                                  {t.assignee_name
                                    ? t.assignee_name
                                        .split(/\s+/)
                                        .filter(Boolean)
                                        .slice(0, 2)
                                        .map((part: string) => part[0])
                                        .join("")
                                    : "–"}
                                </span>
                              </div>
                              {t.status === "completed" && t.completed_at && (
                                <small>Conclusão: {date(t.completed_at)}</small>
                              )}
                              <div className="task-card-badges">
                                <span className={"task-priority " + t.priority}>
                                  {priorityNames[t.priority]}
                                </span>
                                <span
                                  className={`task-progress-badge task-progress-${t.status}`}
                                >
                                  {t.status === "completed"
                                    ? "Concluído"
                                    : t.status === "in_progress"
                                      ? "Em andamento"
                                      : "Não iniciado"}
                                </span>
                              </div>
                            </article>
                          ))}
                          {!cards.length && (
                            <p className="task-kanban-empty">Nenhuma tarefa</p>
                          )}
                        </div>
                        {kanbanView !== "origin" && (kanbanView !== "stage" || key === "manual") && <button
                          type="button"
                          className="task-kanban-add"
                          disabled={busy}
                          onClick={() => {
                            setNewAssignee(
                              kanbanView === "responsible" &&
                                key !== "unassigned"
                                ? key
                                : "",
                            );
                            setNewStage(null);
                            setNewTaskType("standard");setCreating(true);
                            createForm.current?.scrollIntoView({
                              behavior: "smooth",
                              block: "center",
                            });
                          }}
                        >
                          + Adicionar tarefa
                        </button>}
                      </section>
                    );
                  })}
                </section>
              </>
            ) : view === "list" ? (
              <div className="task-table">
                <table>
                  <thead>
                    <tr>
                      <th>Tarefa / equipamento</th>
                      <th>Origem</th>
                      <th>Criado por</th>
                      <th>Atribuído a</th>
                      <th>Prioridade</th>
                      <th>Status / espera inicial</th>
                      <th>Vencimento</th>
                      <th>Último modificador</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((t: any) => (
                      <tr key={t.id}>
                        <td>
                          <button
                            className="task-link"
                            onClick={() => open(t.id)}
                          >
                            TAR-{taskCode(t)} · {t.title}
                          </button>
                          <small>{t.equipment_name}</small>
                          <small>{t.customer}</small>
                        </td>
                        <td>{t.origin}</td>
                        <td>{t.redacted ? "Restrito" : t.creator_name || (t.created_by === "Sistema" ? "Sistema" : "Usuário sem nome cadastrado")}</td>
                        <td>
                          <button
                            className="task-link"
                            onClick={() => open(t.id)}
                          >
                            {t.assignee_name ||
                              (t.assigned_to
                                ? "Funcionário sem nome cadastrado"
                                : "Não atribuído")}
                          </button>
                        </td>
                        <td>
                          <span className={"task-priority " + t.priority}>
                            {priorityNames[t.priority]}
                          </span>
                        </td>
                        <td>
                          <TaskStatus task={t} />
                          <small>{waiting(t)}</small>
                        </td>
                        <td>{t.due_at ? new Date(t.due_at).toLocaleString("pt-BR",{timeZone:"America/Sao_Paulo",dateStyle:"short",timeStyle:"short"}) : t.process_deadline_managed ? "Sem prazo configurado" : date(day(t.due_date))}</td>
                        <td>
                          {t.modifier_name ||
                            (t.updated_by === "Sistema"
                              ? "Sistema"
                              : "Usuário sem nome cadastrado")}
                          <small>{date(t.updated_at)}</small>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {!rows.length && <p>Nenhuma tarefa encontrada.</p>}
              </div>
            ) : (
              <section className="task-card">
                <p>A agenda mostra seus compromissos. Os filtros acima se aplicam às tarefas.</p>
                <UnifiedCalendar workspace initialSource="tasks" revision={data} taskEvents={rows.filter((task:any)=>task.due_date).map((task:any)=>({id:'task:'+task.id,source:'tasks' as const,sourceId:String(task.id),day:day(task.due_date),time:'',title:`TAR-${taskCode(task)} · ${task.title}`,customer:task.customer||'',description:task.equipment_name||'',status:task.status,state:task.status==='completed'?'completed' as const:'pending' as const,href:'/tarefas?task='+task.id}))} onOpen={event=>{if(event.source==='tasks')open(event.sourceId);else window.location.assign(event.href);}}/>
                <h3>Sem data definida</h3>
                {rows
                  .filter((t: any) => !t.due_date)
                  .map((t: any) => (
                    <p key={t.id}>
                      <button onClick={() => open(t.id)}>
                        TAR-{taskCode(t)} · {t.title}
                      </button>
                    </p>
                  ))}
              </section>
            )}
          </>
        )}
      </main>
      {analysisMessage && <ActionNotice type="success" onClose={()=>setAnalysisMessage('')}>{analysisMessage}</ActionNotice>}
      {selected && (
        <TaskDrawer
          key={selected}
          id={selected}
          onClose={close}
          onChanged={() => void load()}
        />
      )}
    </>
  );
}
const TaskContext = createContext<{ tasks: any[]; open: (id: string) => void }>(
  { tasks: [], open: () => {} },
);
export function EquipmentTaskProvider({ children }: { children: ReactNode }) {
  const {modules:allowed}=useSessionAccess();
  const canReadTasks=!allowed||allowed.includes("tarefas");
  const [tasks, setTasks] = useState<any[]>([]),
    [selected, setSelected] = useState<string | null>(null),
    [error, setError] = useState("");
  async function load() {
    const b = await api("/api/tasks");
    setTasks(b.tasks);
  }
  useEffect(() => {
    if(!canReadTasks){setTasks([]);setSelected(null);setError("");return;}
    let alive = true, refreshing = false, failureNotified = false;
    async function refresh() {
      if (refreshing) return;
      refreshing = true;
      try {
        // Equipment links only read existing tasks. Full synchronization belongs
        // to the Tasks module and must not block unrelated screens.
        const b = await api("/api/tasks");
        if (alive) {
          setTasks(b.tasks);
          setError("");
          failureNotified = false;
        }
      } catch {
        if (alive && !failureNotified) {
          failureNotified = true;
          setError(
            "Tarefas indisponíveis. Acesse o módulo Tarefas para atualizar os alertas.",
          );
        }
      } finally {
        refreshing = false;
      }
    }
    void refresh();
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void refresh();
    }, 60000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [canReadTasks]);
  return (
    <TaskContext.Provider
      value={{ tasks, open: (id) => setSelected(String(id)) }}
    >
      {children}
      {error && (
        <ActionNotice autoCloseMs={5000} type="error" onClose={()=>setError('')}>{error}</ActionNotice>
      )}
      {selected && (
        <TaskDrawer
          key={selected}
          id={selected}
          onClose={() => setSelected(null)}
          onChanged={() => void load()}
        />
      )}
    </TaskContext.Provider>
  );
}
export function EquipmentTaskLinks({
  equipment,
  plan,
  hourly,
}: {
  equipment: string;
  plan?: string;
  hourly?: boolean;
}) {
  const { tasks, open } = useContext(TaskContext);
  const rows = tasks.filter(
    (t) =>
      t.status !== "completed" &&
      String(t.equipment_id) === String(equipment) &&
      (plan
        ? t.plan_id === plan
        : !t.plan_id),
  );
  return (
    <div className="equipment-task-links">
      {rows.map((t) => (
        <a
          href={"/tarefas?task=" + t.id}
          key={t.id}
          onClick={(e) => {
            e.preventDefault();
            open(t.id);
          }}
        >
          TAR-{taskCode(t)} · <TaskStatus task={t} />
        </a>
      ))}
      <a href={"/tarefas?equipment=" + encodeURIComponent(equipment)}>
        Ver todas
      </a>
    </div>
  );
}

export function OrderPendingTaskLinks({company, orderId, compact = false}: {company: string | number; orderId: string; compact?: boolean}) {
  const {tasks, open} = useContext(TaskContext);
  const [popupOpen, setPopupOpen] = useState(false);
  const popup = useRef<HTMLDialogElement>(null);
  const rows = tasks.filter(task => task.status !== "completed" && String(task.order_company) === String(company) && String(task.order_id) === String(orderId));
  useEffect(() => {
    if (popupOpen && !popup.current?.open) popup.current?.showModal();
  }, [popupOpen]);
  if (compact && !rows.length) return null;
  const links = rows.map(task => <a href={"/tarefas?task=" + task.id} key={task.id} onClick={event => {event.preventDefault(); open(task.id);}}>
    TAR-{taskCode(task)}{!compact && <> · <TaskStatus task={task} /></>}
  </a>);
  if (compact) return <div className="equipment-task-links" aria-label="Tarefas pendentes da OS">{links}</div>;
  if (!rows.length) return <span className="order-pending-tasks-empty">Nenhuma tarefa pendente</span>;
  return <>
    <button type="button" className="order-pending-tasks-link" onClick={() => setPopupOpen(true)}>
      ({rows.length}) {rows.length === 1 ? "tarefa pendente" : "tarefas pendentes"}
    </button>
    {popupOpen && <dialog ref={popup} className="order-pending-tasks-popup" aria-label="Tarefas pendentes da OS" onClose={() => setPopupOpen(false)} onCancel={() => setPopupOpen(false)}>
      <div className="order-pending-tasks-popup-heading">
        <div><h2>Tarefas pendentes da OS</h2><p>Selecione uma tarefa para abrir os detalhes.</p></div>
        <button type="button" className="order-pending-tasks-popup-close" aria-label="Fechar lista de tarefas" onClick={() => setPopupOpen(false)}><X size={18}/></button>
      </div>
      <div className="order-pending-tasks-popup-list">
        {rows.map(task => <a href={"/tarefas?task=" + task.id} key={task.id} title={`TAR-${taskCode(task)} · ${task.title || "Tarefa sem título"}`} onClick={event => {event.preventDefault(); setPopupOpen(false); open(task.id);}}>
          <span className="order-pending-tasks-popup-code">TAR-{taskCode(task)}</span>
          <span className="order-pending-tasks-popup-title">{task.title || "Tarefa sem título"}</span>
          <span className="order-pending-tasks-popup-assignee">{task.assignee_name || "Sem responsável"}</span>
          <span className="order-pending-tasks-popup-status"><TaskStatus task={task}/></span>
        </a>)}
      </div>
    </dialog>}
  </>;
}
