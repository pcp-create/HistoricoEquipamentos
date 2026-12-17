import {hydrateTaskTiming} from "./timing-store";
import {hydrateProcessDeadlines} from "./process-deadlines";
import {completeBilledOpportunityTasks} from '../crm/canonical-task';
import {commercialStageName} from './process-flow';
import {hydrateTaskProcesses,taskHasCommercialProcess} from './process-store';
import {taskProposalLinks} from './proposal-links';
import {priceManager} from '../crm/price-manager';
import {orderClosingTask,operationTask,proposalReviewTask,taskCompletionAccess,opportunityTask,lossAnalysisTask} from './completion-policy';
import {releaseSchedule} from '../service-scheduling/release';
import {recordWorkshopTaskEvent} from "../workshop/task-history";
import {repairOrderReportTasks} from "./order-task-repair";
import { assertTaskAccess, taskAdministrator, restrictedTaskSummary, canViewTask } from "./privacy";
import { creationContext, TaskContextError } from "./creation-context";
import { assignNewTasks } from "./territories";
import { randomUUID } from "node:crypto";
import { taskColumn, taskColumns } from "./kanban";
import {
  allowedTaskAttachment,
  taskAttachmentTypeMessage,
} from "./attachment-types";
import "server-only";
import { Forbidden } from "../auth";
import { database } from "../db";
import { taskSources, type TaskSource } from "./sources";
import { userDisplayName, type AuthUser } from "../user-display-name";
import type { PoolClient } from "pg";
export class TaskInputError extends Error {}
export class TaskConflict extends Error {}
export const statusLabel = (s: string) =>
  ({
    soon: "Próximo do vencimento",
    overdue: "Vencido",
    due: "Venceu / vence hoje",
    scheduled: "Em dia",
    current: "Em dia",
    incomplete: "Dados incompletos",
  })[s] || s;
const idValue = (v: unknown) => {
  if (typeof v !== "string" || !/^\d{1,18}$/.test(v))
    throw new TaskInputError("Tarefa inválida.");
  return v;
};
function assignmentReason(body: any): string {
  if (
    typeof body.assignmentReason !== "string" ||
    !body.assignmentReason.trim() ||
    body.assignmentReason.trim().length > 2000
  )
    throw new TaskInputError(
      "Informe a justificativa da mudança de responsável (até 2.000 caracteres).",
    );
  return body.assignmentReason.trim();
}
async function note(
  c: PoolClient,
  id: string,
  title: string,
  description: string,
  actor?: AuthUser,
) {
  await c.query(
    "INSERT INTO web_task_notes(task_id,title,description,automatic,created_by,created_name) VALUES($1,$2,$3,$4,$5,$6)",
    [
      id,
      title,
      description,
      !actor,
      actor?.email || "Sistema",
      actor ? userDisplayName(actor) : "Sistema",
    ],
  );
}
async function interventionAttribution(
  db: Pick<PoolClient, "query">,
  task: any,
  until: string | Date,
): Promise<string> {
  if (!task.plan_id) return "";
  const event = (
    await db.query(
      `SELECT e.created_at,e.created_by,e.display_name,u.display_name user_name
    FROM web_equipment_events e LEFT JOIN web_user_access u ON u.email=e.created_by
    WHERE e.plan_id::text=$1 AND e.equipment_id=$2 AND e.created_at >= $4 AND e.created_at <= $5
      AND jsonb_build_array(e.document->'before'->'lastDate',e.document->'before'->'lastOrder',e.document->'before'->'lastMeter')=$3::jsonb
      AND jsonb_build_array(e.document->'after'->'lastDate',e.document->'after'->'lastOrder',e.document->'after'->'lastMeter') IS DISTINCT FROM $3::jsonb
    ORDER BY e.created_at,e.id LIMIT 1`,
      [task.plan_id, task.equipment_id, task.cycle, task.created_at, until],
    )
  ).rows[0];
  if (!event)
    return " Autoria da alteração não identificada no histórico disponível.";
  const name =
    event.user_name ||
    (event.display_name?.includes("@") ? null : event.display_name) ||
    "Usuário não identificado";
  const date = new Date(event.created_at).toLocaleString("pt-BR", {
    timeZone: "America/Sao_Paulo",
  });
  return ` Alteração registrada por: ${name}, em ${date} (Brasília).`;
}
export async function syncTasks(
  provider: () => Promise<TaskSource[]> = taskSources,
  options: {
    client?: PoolClient;
    silent?: boolean;
    preventiveOnly?: boolean;
    inspectionOnly?: boolean;
  } = {},
) {
  const c = options.client || (await database().connect());
  try {
    if (!options.client) await c.query("BEGIN READ WRITE");
    await c.query("SELECT pg_advisory_xact_lock(81021,1)");
    if(!options.inspectionOnly)await repairOrderReportTasks(c);
    if(!options.preventiveOnly&&!options.inspectionOnly)await completeBilledOpportunityTasks(c);
    // Read the complete source snapshot inside the synchronization lock. A failed read never closes tasks.
    const sources = await provider(),
      byKey = new Map(sources.map((s) => [s.key, s]));
    if (byKey.size !== sources.length) throw Error("Duplicate task source");
    const open = (
      await c.query(
        "SELECT * FROM web_tasks WHERE status<>'completed' AND (NOT $1::boolean OR source_key LIKE 'preventive%') AND (NOT $2::boolean OR source_key LIKE 'inspection:%') FOR UPDATE",
        [!!options.preventiveOnly,!!options.inspectionOnly],
      )
    ).rows;
    let created = 0,
      completed = 0;
    const active = new Set<string>();
    const closed = (
      await c.query(
        "SELECT * FROM web_tasks WHERE status='completed' AND NOT source_resolved AND (NOT $1::boolean OR source_key LIKE 'preventive%') AND (NOT $2::boolean OR source_key LIKE 'inspection:%') FOR UPDATE",
        [!!options.preventiveOnly,!!options.inspectionOnly],
      )
    ).rows;
    const hasLinks=(await c.query("SELECT to_regclass('public.crm_task_opportunities') AS relation")).rows[0]?.relation;
    const commercialRows=hasLinks?(await c.query('SELECT t.id::text AS task_id,t.source_key,t.cycle FROM crm_task_opportunities l JOIN web_tasks t ON t.id=l.task_id')).rows:[];
    const commercialTasks=new Set(commercialRows.map((r:any)=>r.task_id));
    for(const t of commercialRows)if(byKey.get(t.source_key)?.cycle===t.cycle)active.add(t.source_key);
    for (const t of closed) {
      if(commercialTasks.has(String(t.id))){const source=byKey.get(t.source_key);if(source?.cycle===t.cycle)active.add(t.source_key);continue;}
      if (t.source_key.startsWith("manual:") || t.source_key.startsWith("time-request:") || t.source_key.startsWith("visit:")) continue;
      const source = byKey.get(t.source_key);
      if (!source || source.resolved || source.cycle !== t.cycle) {
        await c.query("UPDATE web_tasks SET source_resolved=true WHERE id=$1", [
          t.id,
        ]);
      } else active.add(t.source_key);
    }
    for (const t of open) {
      if(commercialTasks.has(String(t.id))){const source=byKey.get(t.source_key);if(source?.cycle===t.cycle)active.add(t.source_key);continue;}
      if (t.source_key.startsWith("manual:") || t.source_key.startsWith("time-request:") || t.source_key.startsWith("visit:")) continue;
      const source = byKey.get(t.source_key);
      if (!source || source.resolved || source.cycle !== t.cycle) {
        let reason = !source
          ? "Processo encerrado, substituído ou removido da base ativa."
          : source.cycle !== t.cycle
            ? t.source_key.startsWith("inspection:")?"Nova inspeção registrada no cliente.":"Nova intervenção registrada no plano preventivo."
            : `Processo atualizado: ${statusLabel(t.source_status)} → ${statusLabel(source.state)}.`;
        if (source && source.cycle !== t.cycle && !t.source_key.startsWith("inspection:"))
          reason += await interventionAttribution(c, t, new Date());
        await c.query(
          "UPDATE web_tasks SET status='completed',source_resolved=true,completed_at=now(),updated_at=now(),updated_by='Sistema',version=version+1 WHERE id=$1",
          [t.id],
        );
        await note(c, t.id, "Tarefa concluída automaticamente", reason);
        completed++;
        continue;
      }
      active.add(t.source_key);
      const due = source.due,
        oldDue = t.due_date
          ? String(
              t.due_date instanceof Date
                ? t.due_date.toISOString().slice(0, 10)
                : t.due_date,
            )
          : null;
      if (
        t.source_status !== source.state ||
        oldDue !== due ||
        t.origin !== source.origin ||
        t.customer !== source.customer ||
        t.plan_id !== source.plan ||
        t.title !== source.title ||
        t.equipment_name !== source.name ||
        (!t.priority_manual && t.priority !== source.priority)
      ) {
        await c.query(
          "UPDATE web_tasks SET source_status=$2,due_date=$3,priority=CASE WHEN priority_manual THEN priority ELSE $4 END,origin=$5,customer=$6,title=$7,equipment_name=$8,plan_id=$9,updated_at=now(),updated_by='Sistema',version=version+1 WHERE id=$1",
          [
            t.id,
            source.state,
            due,
            source.priority,
            source.origin,
            source.customer,
            source.title,
            source.name,
            source.plan,
          ],
        );
        await note(
          c,
          t.id,
          "Processo atualizado",
          `${statusLabel(t.source_status)} → ${statusLabel(source.state)}. Vencimento: ${due || "não informado"}. ${!source.alert ? "Aguardando dados suficientes para confirmar a regularização." : ""}`,
        );
      }
    }
    const pending = sources.filter((s) => s.alert && !active.has(s.key));
    if (pending.length) {
      const inserted = (
        await c.query(
          `INSERT INTO web_tasks(source_key,cycle,equipment_id,plan_id,origin,title,equipment_name,customer,source_status,priority,due_date)
        SELECT x.key,x.cycle,x.equipment::bigint,x.plan,x.origin,x.title,x.name,x.customer,x.state,x.priority,x.due::date FROM jsonb_to_recordset($1::jsonb) AS x(key text,cycle text,equipment text,plan text,origin text,title text,name text,customer text,state text,priority text,due text) RETURNING id,source_key`,
          [JSON.stringify(pending)],
        )
      ).rows;
      const notes = inserted.map((t) => {
        const s = byKey.get(t.source_key)!;
        return {
          id: String(t.id),
          description: `${s.origin}: ${statusLabel(s.state)}. Vencimento: ${s.due || "não informado"}. Aguardando atribuição.`,
        };
      });
      await c.query(
        `INSERT INTO web_task_notes(task_id,title,description,automatic,created_by,created_name) SELECT x.id::bigint,'Alerta identificado',x.description,true,'Sistema','Sistema' FROM jsonb_to_recordset($1::jsonb) AS x(id text,description text)`,
        [JSON.stringify(notes)],
      );
      await assignNewTasks(
        c,
        inserted.map((t) => String(t.id)),
      );
      if (options.silent)
        await c.query(
          "UPDATE web_task_notifications SET state='skipped' WHERE task_id=ANY($1::bigint[]) AND state='pending'",
          [inserted.map((t) => String(t.id))],
        );
      created = inserted.length;
    }
    await c.query(
      "INSERT INTO web_task_sync(id,synced_at) VALUES(1,now()) ON CONFLICT(id) DO UPDATE SET synced_at=now()",
    );
    if (!options.client) await c.query("COMMIT");
    return { created, completed };
  } catch (e) {
    if (!options.client) await c.query("ROLLBACK");
    throw e;
  } finally {
    if (!options.client) c.release();
  }
}
export async function listTasks(p: URLSearchParams, user: AuthUser) {
  const equipment = p.get("equipment");
  if (equipment) idValue(equipment);
  const orderId=p.get("orderId"),orderCompany=p.get("orderCompany");
  if(orderId||orderCompany){if(!orderId||!orderCompany)throw new TaskInputError("Informe a OS e a empresa.");idValue(orderId);idValue(orderCompany);}
  const db = database();
  const [taskResult, userResult, syncResult, administrator] = await Promise.all([
    db.query(
      `SELECT t.*,u.display_name assignee_name,to_jsonb(u)->>'department' assignee_department,to_jsonb(u)->>'task_color' assignee_color,m.display_name modifier_name,creator.display_name creator_name,u.enabled assignee_enabled,
        coalesce(period.entered_at,note.created_at,t.created_at) stage_since,
        coalesce(period.historical_start_unknown,false) stage_start_unknown
       FROM web_tasks t LEFT JOIN web_user_access u ON u.email=t.assigned_to LEFT JOIN web_user_access m ON m.email=t.updated_by LEFT JOIN web_user_access creator ON lower(creator.email)=lower(trim(t.created_by))
       LEFT JOIN LATERAL (SELECT entered_at,historical_start_unknown FROM web_task_process_stages WHERE task_id=t.id ORDER BY entered_at DESC,id DESC LIMIT 1) period ON true
       LEFT JOIN LATERAL (SELECT created_at FROM web_task_notes WHERE task_id=t.id AND title='Etapa alterada' ORDER BY created_at DESC,id DESC LIMIT 1) note ON true
       WHERE ($1::text IS NULL OR lower(trim(t.assigned_to))=$1) AND ($2::bigint IS NULL OR t.equipment_id=$2) AND ($4::bigint IS NULL OR t.order_id=$4) AND ($5::bigint IS NULL OR t.order_company=$5) AND (t.source_key NOT LIKE 'time-request:%' OR EXISTS(SELECT 1 FROM web_user_access a WHERE a.email=$3 AND a.enabled)) ORDER BY t.created_at DESC,t.id DESC`,
      [p.get("mine") === "true" ? user.email.toLowerCase() : null, equipment, user.email, orderId, orderCompany],
    ),
    db.query(
      "SELECT email,display_name,phone,to_jsonb(web_user_access)->>'department' department,to_jsonb(web_user_access)->>'job_title' job_title,to_jsonb(web_user_access)->>'task_color' task_color FROM web_user_access WHERE enabled ORDER BY COALESCE(display_name,email),email",
    ),
    db.query("SELECT synced_at FROM web_task_sync WHERE id=1"),
    taskAdministrator(user.email),
  ]);
  const rows = taskResult.rows, users = userResult.rows, sync = syncResult.rows[0];
  const visibleRows=administrator ? rows : rows.map(t => !canViewTask(t,user.email) ? restrictedTaskSummary(t) : t);
  await taskProposalLinks(db,visibleRows,user.email);
  await hydrateTaskProcesses(db,visibleRows,user.email);
  await hydrateProcessDeadlines(db,visibleRows);
  return {
    tasks: visibleRows,
    users,
    email: user.email,
    syncedAt: sync?.synced_at || null,
  };
}
export async function taskDetail(id: string, user?: AuthUser) {
  idValue(id);
  await assertTaskAccess(id, user?.email);
  const db = database();
  const task = (
    await db.query(
      "SELECT t.*,u.display_name assignee_name,to_jsonb(u)->>'task_color' assignee_color,m.display_name modifier_name FROM web_tasks t LEFT JOIN web_user_access u ON u.email=t.assigned_to LEFT JOIN web_user_access m ON m.email=t.updated_by WHERE t.id=$1",
      [id],
    )
  ).rows[0];
  if (!task) throw new TaskInputError("Tarefa não encontrada.");
  if(task.customer || task.order_id){
    const available=(await db.query("SELECT to_regclass('public.m8_customer_directory') IS NOT NULL AS customers,to_regclass('public.m8_ordens_servico') IS NOT NULL AS orders")).rows[0];
    if(available?.customers){
      const customer=task.order_id&&available.orders
        ?(await db.query(`SELECT d.name,d.payload FROM m8_ordens_servico o JOIN m8_customer_directory d ON d.company_id=o.company_id AND d.person_id=o.cliente_id WHERE o.company_id=$1 AND o.id_m8=$2 LIMIT 1`,[task.order_company,task.order_id])).rows[0]
        :null;
      const matched=customer||(task.customer?(await db.query(`SELECT name,payload FROM m8_customer_directory WHERE lower(btrim(name))=lower(btrim($1)) OR lower(btrim(COALESCE(NULLIF(payload->>'nomeFantasia',''),payload->>'fantasia','')))=lower(btrim($1)) ORDER BY (company_id=1) DESC,company_id LIMIT 1`,[task.customer])).rows[0]:null);
      if(matched){
        task.customer_name=matched.name||task.customer;
        task.customer_trade_name=matched.payload?.nomeFantasia||matched.payload?.fantasia||matched.payload?.apelido||null;
        task.customer_city=matched.payload?.municipioNome||null;
        task.customer_state=matched.payload?.ufSigla||null;
      }
    }
  }
  if(user){await taskProposalLinks(db,[task],user.email);await hydrateTaskProcesses(db,[task],user.email);await hydrateTaskTiming(db,[task]);await hydrateProcessDeadlines(db,[task]);}
  const notes = (
    await db.query(
      "SELECT * FROM web_task_notes WHERE task_id=$1 ORDER BY created_at DESC,id DESC",
      [id],
    )
  ).rows;
  for (const n of notes) {
    if (
      n.automatic &&
      n.title === "Tarefa concluída automaticamente" &&
      n.description === "Nova intervenção registrada no plano preventivo."
    ) {
      n.description += await interventionAttribution(db, task, n.created_at);
    }
  }
  const attachments = (
    await db.query(
      "SELECT id,filename,octet_length(content) size,created_by,created_name,created_at FROM web_task_attachments WHERE task_id=$1 ORDER BY created_at DESC,id DESC",
      [id],
    )
  ).rows;
  const notifications = (
    await db.query(
      "SELECT n.id,COALESCE(to_jsonb(n)->>'kind','assignment') AS kind,n.recipient,u.display_name recipient_name,n.state,n.attempts,n.created_at,n.sent_at,n.leased_until FROM web_task_notifications n LEFT JOIN web_user_access u ON u.email=n.recipient WHERE n.task_id=$1 ORDER BY n.id DESC",
      [id],
    )
  ).rows;
  // Resolve legacy assignment notes without rewriting the audit record or
  // replacing emails in notes written freely by users.
  const people = (
    await db.query("SELECT email,display_name FROM web_user_access")
  ).rows;
  const names = new Map<string, string>(
    people.map((p) => [
      p.email.trim().toLowerCase(),
      p.display_name?.trim() || "Funcionário sem nome cadastrado",
    ]),
  );
  task.creator_name =
    task.created_by === "Sistema"
      ? "Sistema"
      : names.get(task.created_by?.toLowerCase()) ||
        "Usuário sem nome cadastrado";
  for (const item of [...notes, ...attachments]) {
    const name = names.get(item.created_by?.trim().toLowerCase());
    if (name) item.created_name = name;
    else if (item.created_name?.includes("@"))
      item.created_name = "Usuário sem nome cadastrado";
  }
  for (const n of notes) {
    if (n.title !== "Responsável / prioridade atualizados") continue;
    n.description = n.description.replace(
      /^(Atribuído a: )([^\s@]+@[^\s@]+)(\. Prioridade: )/,
      (_match: string, prefix: string, email: string, suffix: string) =>
        prefix +
        (names.get(email.toLowerCase()) || "Funcionário sem nome cadastrado") +
        suffix,
    );
  }
  const children=(await db.query('SELECT id,parent_task_id,operation_position,title,status,restricted,assigned_to,followers FROM web_tasks WHERE parent_task_id=$1 ORDER BY operation_position,id',[id])).rows;
  const admin=await taskAdministrator(user?.email,db);
  task.operation_tasks=children.filter(t=>canViewTask(t,user?.email,admin)).map(({id,parent_task_id,operation_position,title,status})=>({id,parent_task_id,operation_position,title,status}));
  const completionAccess=taskCompletionAccess(task,user?.email||'',(await database().query('SELECT * FROM web_user_access WHERE email=$1',[user?.email])).rows[0]);
  if(opportunityTask(task)||task.source_key?.startsWith('manual:order-process:'))completionAccess.canComplete=false;
  return { ...completionAccess, task, notes, attachments, notifications, approvalCorrection:task.task_type==='approval'?(await database().query("SELECT id::text FROM web_tasks t WHERE to_jsonb(t)->>'approval_parent_id'=$1::text",[id])).rows[0]?.id:null, canRetryApproval:task.task_type==='approval'&&task.approval_state==='rejected'&&task.created_by===user?.email, canDecideApproval: task.task_type === "approval" && task.approval_state === "pending" && task.assigned_to === user?.email, canCloseApproval: !lossAnalysisTask(task) && task.task_type === "approval" && task.approval_state !== "pending" && task.created_by === user?.email && task.status !== "completed" };
}
export async function updateTask(body: any, user: AuthUser, transaction?: PoolClient) {
  const id = idValue(body?.id);
  await assertTaskAccess(id, user.email, transaction);
  if (!Number.isInteger(body.version) || body.version < 1)
    throw new TaskInputError("Versão inválida.");
  const c = transaction || await database().connect();
  try {
    if (!transaction) await c.query("BEGIN READ WRITE");
    if (body.action === "stage")
      await c.query("SELECT pg_advisory_xact_lock(724026)");
    if (body.action === "move")
      await c.query("SELECT pg_advisory_xact_lock(81021,1)");
    await c.query("SELECT pg_advisory_xact_lock(728001)");
    const t = (
      await c.query("SELECT * FROM web_tasks WHERE id=$1 FOR UPDATE", [id])
    ).rows[0];
    if (!t) throw new TaskInputError("Tarefa não encontrada.");
    if(('dueDate' in body || 'due_date' in body || 'due_at' in body) && ((t.order_id&&!t.source_key?.startsWith('manual:order-report-task:'))||await taskHasCommercialProcess(c,t)))throw new TaskInputError('O vencimento acompanha o prazo do processo e não pode ser alterado manualmente.');
    const recordNote:typeof note=async(client,taskId,title,description,actor)=>{
      await note(client,taskId,title,description,actor);
      await recordWorkshopTaskEvent(client,String(taskId),t.source_key,title,description,actor?.email||'Sistema');
    };
    const saveFollowers=async(raw:unknown)=>{
      if (!Array.isArray(raw) || raw.length>100 || raw.some((email:unknown)=>typeof email!=="string")) throw new TaskInputError("Selecione os usuários para acompanhamento.");
      const followers=[...new Set<string>(raw.map((email:string)=>email.trim().toLowerCase()))];
      if(t.source_key.startsWith("visit:")){
        const creator=(await c.query("SELECT created_by FROM web_sales_visit_tasks WHERE task_id=$1 LIMIT 1",[id])).rows[0]?.created_by;
        if(creator&&!followers.includes(creator))throw new TaskInputError("Mantenha o criador da visita em Acompanhamento.");
      }
      if(followers.length===(t.followers||[]).length&&followers.every(email=>(t.followers||[]).includes(email)))return;
      const recipients=(await c.query("SELECT email,display_name,enabled,phone,role FROM web_user_access WHERE email=ANY($1::text[]) FOR SHARE",[followers])).rows;
      if(recipients.length!==followers.length||recipients.some(u=>!u.enabled||!/^\d{10,15}$/.test(u.phone||"")))throw new TaskInputError("Selecione usuários ativos com WhatsApp cadastrado.");
      await c.query("UPDATE web_tasks SET followers=$2 WHERE id=$1",[id,followers]);
      await recordNote(c,id,"Pessoas para notificação atualizadas",recipients.length?recipients.map(u=>u.display_name||u.email).join(", "):"Nenhuma pessoa adicional selecionada.",user);
    };
    const notifyReassignment = async (previous: string | null, next: string | null, reason: string) => {
      if (previous && previous.trim().toLowerCase() !== next?.trim().toLowerCase()) {
        await c.query("UPDATE web_tasks SET followers=array_append(COALESCE(followers,ARRAY[]::text[]),$2) WHERE id=$1 AND NOT EXISTS (SELECT 1 FROM unnest(COALESCE(followers,ARRAY[]::text[])) f WHERE lower(trim(f))=lower(trim($2)))", [id, previous.trim().toLowerCase()]);
      }
      await c.query("INSERT INTO web_task_notifications(task_id,task_version,recipient,kind,assignment_reason) SELECT $1,$2,u.email,'assignment',$3 FROM web_user_access u WHERE u.email=$4 OR u.email=ANY(COALESCE((SELECT followers FROM web_tasks WHERE id=$1),ARRAY[]::text[])) ON CONFLICT DO NOTHING", [id, t.version + 1, reason, next]);
    };
    if (!canViewTask(t,user.email,await taskAdministrator(user.email, c))) throw new Forbidden();
    if (t.version !== body.version)
      throw new TaskConflict(
        "A tarefa foi atualizada. Recarregue antes de salvar.",
      );
    if(t.source_key?.startsWith('manual:order-process:')&&(body.action==='reopen'||body.action==='approval_close'||body.action==='move'&&body.column==='completed'||body.status==='completed'))throw new TaskInputError('A tarefa principal acompanha a OS e só é concluída automaticamente quando a OS é Processada.');
    if(orderClosingTask(t)&&(body.action==='reopen'||body.action==='approval_close'||body.action==='move'&&body.column==='completed'||body.status==='completed'||'dueDate' in body||'due_date' in body||'due_at' in body))throw new TaskInputError('Efetuar Fechamento tem prazo de 2 dias úteis e só é concluída automaticamente quando a OS é Processada.');
    if(['reopen','approval_close'].includes(body.action)||body.action==='move'&&body.column==='completed'){
      const linked=(await c.query('SELECT 1 FROM crm_task_opportunities WHERE task_id=$1',[id])).rows.length;
      if(opportunityTask(t)||linked)throw new TaskInputError('Esta tarefa acompanha o processo da oportunidade e não pode ser concluída manualmente. Finalize a análise da perda ou aguarde o faturamento da OS e a revisão da programação.');
    }
    if(body.action==='move'&&body.column==='completed'||body.action==='approval_close'){
      const access=taskCompletionAccess(t,user.email,(await c.query('SELECT * FROM web_user_access WHERE email=$1',[user.email])).rows[0]);
      if(!access.canComplete)throw new TaskInputError('Somente o responsável pela tarefa, administradores e gestores podem concluí-la. Use Fechar para sair sem encerrar o processo.');
      if(access.requiresCompletionConfirmation&&body.confirmedAssignee!==(t.assigned_to||''))throw new TaskInputError('Confirme a conclusão da tarefa de outro responsável. Esse processo será encerrado.');
    }
    if(proposalReviewTask(t)&&(body.action==='reopen'||body.action==='move'&&body.column==='completed'||body.action==='approval_close'))throw new TaskInputError('Finalize a revisão na proposta. Esta tarefa não pode ser concluída manualmente durante a revisão.');
    if(operationTask(t)&&(body.action==='reopen'||body.action==='move'&&body.column==='completed'||t.status==='completed'&&['update','move','stage'].includes(body.action)))throw new TaskInputError('Tarefas de operações são concluídas automaticamente quando a operação atinge o status Revisado.');
    if(t.source_key.startsWith('time-request:')&&['move','reopen','update','stage'].includes(body.action))throw new TaskInputError('Esta tarefa deve ser analisada pelo botão Aprovar Solicitação ou Rejeitar Solicitação.');
    if(t.task_type === 'approval' && !['approval_decide','approval_close','approval_retry'].includes(body.action))throw new TaskInputError('Utilize as ações do fluxo de aprovação.');
    if(body.action==='approval_retry'){
      if(t.task_type!=='approval'||t.approval_state!=='rejected')throw new TaskInputError('Somente aprovações reprovadas podem gerar uma correção.');
      if(t.created_by!==user.email)throw new Forbidden();
      if(typeof body.description!=='string'||!body.description.trim()||body.description.length>10000)throw new TaskInputError('Descreva a correção solicitada na recusa.');
      if(lossAnalysisTask(t)){
        await c.query("UPDATE web_tasks SET approval_state='pending',approval_description=$2,approval_reason=NULL,approval_decided_by=NULL,approval_decided_at=NULL,assigned_to=approval_approver,status='not_started',completed_at=NULL,source_resolved=false WHERE id=$1",[id,body.description.trim()]);
        await recordNote(c,id,'Plano de ação corrigido',`Motivo da recusa anterior: ${t.approval_reason}\nCorreção: ${body.description.trim()}`,user);
        await notifyReassignment(user.email,t.approval_approver,'Plano de ação corrigido; analisar novamente a perda da oportunidade.');
      }else{
      let child=(await c.query('SELECT id FROM web_tasks WHERE approval_parent_id=$1',[id])).rows[0];
      if(!child){
        const result=await createTask({taskType:'approval',title:('Correção · '+t.title).slice(0,160),description:`Correção da TAR-${id}\nMotivo da recusa: ${t.approval_reason}\n\n${body.description.trim()}`,assignedTo:t.approval_approver,priority:t.priority,dueDate:'',...(t.order_id?{orderId:String(t.order_id),orderCompany:String(t.order_company)}:{})},user,c);
        child=result.task;
        await c.query('UPDATE web_tasks SET approval_parent_id=$2 WHERE id=$1',[child.id,id]);
        if(lossAnalysisTask(t))await c.query("UPDATE web_tasks SET source_key=$2,origin='CRM' WHERE id=$1",[child.id,t.source_key+':correction:'+child.id]);
        await recordNote(c,id,'Nova solicitação corrigida',`Nova análise: /tarefas?task=${child.id} (TAR-${child.id}). Correção: ${body.description.trim()}`,user);
        await recordNote(c,child.id,'Vinculada à solicitação reprovada',`Solicitação anterior: /tarefas?task=${id} (TAR-${id}). Reprovação preservada: ${t.approval_reason}`,user);
      }
      }
    }else if (body.action === 'approval_decide') {
      if(t.task_type!=='approval'||t.approval_state!=='pending'||t.status==='completed')throw new TaskConflict('Esta solicitação já foi decidida ou não é uma aprovação.');
      if(t.assigned_to!==user.email||t.approval_approver!==user.email)throw new Forbidden();
      if(!['approved','rejected'].includes(body.decision))throw new TaskInputError('Decisão inválida.');
      const reason=typeof body.reason==='string'?body.reason.trim():'';
      if(!reason||reason.length>2000)throw new TaskInputError(`Informe a justificativa da ${body.decision==='approved'?'aprovação':'reprovação'} (até 2.000 caracteres).`);
      const requester=(await c.query('SELECT enabled FROM web_user_access WHERE email=$1 FOR SHARE',[t.created_by])).rows[0];
      if(!requester?.enabled)throw new TaskInputError('O solicitante está inativo. Regularize o cadastro antes de devolver a tarefa.');
      if(t.source_key?.startsWith('manual:crm-price:')&&!priceManager((await c.query('SELECT * FROM web_user_access WHERE email=$1',[user.email])).rows[0]))throw new Forbidden();
      const approved=body.decision==='approved';
      await c.query("UPDATE web_tasks SET approval_state=$2,approval_reason=$3,approval_decided_by=$4,approval_decided_at=now(),assigned_to=created_by,status='in_progress',kanban_column=NULL WHERE id=$1",[id,body.decision,reason,user.email]);
      if(approved&&lossAnalysisTask(t))await c.query("UPDATE web_tasks SET assigned_to=$2,status='completed',completed_at=now(),source_status='Plano de ação aprovado e finalizado' WHERE id=$1",[id,user.email]);
      const result=approved?'Aprovada — de acordo para seguir com o processo. '+reason:'Reprovada — '+reason;
      await recordNote(c,id,approved?'Solicitação aprovada':'Solicitação reprovada',result,user);
      await c.query("INSERT INTO web_task_notifications(task_id,task_version,recipient,assignment_reason) VALUES($1,$2,$3,$4)",[id,t.version+1,t.created_by,result]);
    } else if (body.action === 'approval_close') {
      if(lossAnalysisTask(t))throw new TaskInputError('O plano de ação deve ser corrigido e aprovado pelo gestor para ser finalizado.');
      if(t.task_type!=='approval'||t.approval_state==='pending'||t.status==='completed')throw new TaskConflict('A solicitação ainda não foi decidida ou já está concluída.');
      if(t.created_by!==user.email)throw new Forbidden();
      await c.query("UPDATE web_tasks SET status='completed',completed_at=now() WHERE id=$1",[id]);
      await recordNote(c,id,'Tratativa encerrada pelo solicitante','Resultado da aprovação recebido. Tratativa concluída.',user);
    } else if (body.action === "followers") {
      await saveFollowers(body.followers);
    } else if (body.action === "reopen") {
      if (!t.source_key.startsWith("manual:") || t.status !== "completed")
        throw new TaskInputError(
          "Somente tarefas manuais concluídas podem ser reabertas.",
        );
      await c.query(
        "UPDATE web_tasks SET status='not_started',kanban_column=NULL,completed_at=NULL,source_resolved=false WHERE id=$1",
        [id],
      );
      await recordNote(
        c,
        id,
        "Tarefa reaberta",
        "Tarefa manual reaberta como pendente. Responsável e prazo mantidos.",
        user,
      );
    } else if (body.action === "stage") {
      if(body.stageId !== null && (typeof body.stageId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(body.stageId)))throw new TaskInputError("Etapa inválida.");
      const stage=body.stageId ? (await c.query("SELECT * FROM web_task_stages WHERE id=$1 FOR SHARE",[body.stageId])).rows[0] : null;
      const operationRelease=operationTask(t)&&stage&&['liberado para baixa interna','liberado para faturamento'].includes(stage.name.trim().toLowerCase());
      if(operationRelease&&!(await c.query('SELECT 1 FROM web_service_operation_workflows WHERE task_id=$1',[id])).rows.length)throw new TaskInputError('Vínculo da operação indisponível. Abra a programação para conferir.');
      if(await taskHasCommercialProcess(c,t)&&!operationRelease)throw new TaskInputError("A etapa acompanha o processo de origem. Abra a tarefa e continue pelo processo vinculado.");
      if(t.status === "completed"&&!operationRelease)throw new TaskInputError("Tarefas concluídas não podem mudar de etapa.");
      if(stage&&commercialStageName(stage.name))throw new TaskInputError("Para esta etapa, abra a tarefa e continue pelo CRM. É necessário vincular uma oportunidade.");
      if(body.stageId && !stage)throw new TaskInputError("Etapa removida. Atualize a lista de etapas.");
      if((t.stage_id || null) !== body.stageId){
        const old=t.stage_id?(await c.query("SELECT * FROM web_task_stages WHERE id=$1",[t.stage_id])).rows[0]:null;
        const label=(s:any)=>s?`${s.job_title} · ${s.sort_order}. ${s.name}`:"Sem etapa";
        await c.query("UPDATE web_tasks SET stage_id=$2,status=CASE WHEN status='not_started' THEN 'in_progress' ELSE status END,kanban_column=CASE WHEN status='not_started' THEN 'in_progress' ELSE kanban_column END WHERE id=$1",[id,body.stageId]);
        await recordNote(c,id,"Etapa alterada",`De: ${label(old)}. Para: ${label(stage)}.`,user);
      }
    } else if (body.action === "note") {
      if (
        typeof body.title !== "string" ||
        !body.title.trim() ||
        body.title.length > 160 ||
        typeof body.description !== "string" ||
        !body.description.trim() ||
        body.description.length > 12000
      )
        throw new TaskInputError(
          "Informe título (até 160 caracteres) e descrição (até 12.000).",
        );
      await recordNote(c, id, body.title.trim(), body.description.trim(), user);
      await c.query("UPDATE web_tasks SET status='in_progress',kanban_column='in_progress' WHERE id=$1 AND status='not_started'", [id]);
    } else if (body.action === "move") {
      if (t.status === "completed")
        throw new TaskInputError("Tarefas concluídas não podem ser reabertas.");
      if (
        typeof body.column !== "string" ||
        !Object.hasOwn(taskColumns, body.column)
      )
        throw new TaskInputError("Coluna inválida.");
      if (body.column === "completed" && !t.source_key.startsWith("manual:"))
        throw new TaskInputError(
          "Tarefas de alertas são concluídas automaticamente após a resolução da pendência de origem.",
        );
      if (body.column === "in_progress") {
        const actorEmail = user.email.trim().toLowerCase();
        if(t.source_key.startsWith("visit:")&&body.assignment==="self"&&t.assigned_to!==actorEmail)throw new TaskInputError("O responsável desta tarefa é o vendedor da visita. Mantenha o responsável atual.");
        if (
          t.assigned_to &&
          t.assigned_to !== actorEmail &&
          !["keep", "self"].includes(body.assignment)
        )
          throw new TaskInputError(
            "Escolha manter o responsável atual ou assumir a tarefa.",
          );
        if (
          !t.assigned_to ||
          (body.assignment === "self" && t.assigned_to !== actorEmail)
        ) {
          const reason = assignmentReason(body);
          const actor = (
            await c.query(
              "SELECT enabled,phone,display_name FROM web_user_access WHERE email=$1 FOR SHARE",
              [actorEmail],
            )
          ).rows[0];
          if (!actor?.enabled)
            throw new TaskInputError(
              "Seu cadastro deve estar ativo para assumir a tarefa.",
            );
          if (!actor.phone)
            throw new TaskInputError(
              "Cadastre seu WhatsApp antes de assumir a tarefa.",
            );
          await c.query(
            "UPDATE web_tasks SET assigned_to=$2,first_assigned_at=COALESCE(first_assigned_at,now()) WHERE id=$1",
            [id, actorEmail],
          );
          await recordNote(
            c,
            id,
            "Responsável alterado",
            `Atribuído a: ${actor.display_name || "Funcionário sem nome cadastrado"}. Atribuição ao iniciar pelo Kanban. Justificativa: ${reason}`,
            user,
          );
          await notifyReassignment(t.assigned_to, actorEmail, reason);
        }
      }
      const completed = body.column === "completed";
      await c.query(
        `UPDATE web_tasks SET status=$2,kanban_column=$3,completed_at=CASE WHEN $2='completed' THEN now() ELSE NULL END,source_resolved=false WHERE id=$1`,
        [
          id,
          completed
            ? "completed"
            : body.column === "pending"
              ? "not_started"
              : body.column === "in_progress"
                ? "in_progress"
                : t.status,
          completed ? null : body.column,
        ],
      );
      await recordNote(
        c,
        id,
        "Status de execução alterado",
        `${taskColumns[taskColumn(t)]} → ${taskColumns[body.column as keyof typeof taskColumns]}.${completed ? " Tarefa manual concluída." : ""}`,
        user,
      );
    } else if (body.action === "update") {
      if(body.followers!==undefined)await saveFollowers(body.followers);
      if(t.source_key.startsWith("visit:")&&String(body.assignedTo||"").trim().toLowerCase()!==t.assigned_to)throw new TaskInputError("O responsável desta tarefa é definido na visita e não pode ser alterado pela tarefa.");
      if (t.status === "completed")
        throw new TaskInputError(
          "Tarefas concluídas não são reabertas nem reatribuídas.",
        );
      if (
        !["normal", "high", "urgent"].includes(body.priority) ||
        typeof body.assignedTo !== "string" ||
        typeof body.automaticPriority !== "boolean"
      )
        throw new TaskInputError("Confira responsável e prioridade.");
      if (body.restricted !== undefined) {
        if (typeof body.restricted !== "boolean" || !t.source_key.startsWith("manual:")) throw new TaskInputError("Visibilidade inválida.");
        if (body.restricted !== !!t.restricted) {
          await c.query("UPDATE web_tasks SET restricted=$2 WHERE id=$1",[id,body.restricted]);
          await recordNote(c,id,"Visibilidade alterada",body.restricted ? "Tarefa marcada como restrita." : "Restrição da tarefa removida.",user);
        }
      }
      const assigned = body.assignedTo.trim().toLowerCase() || null;
      let assignedName = "Não atribuído";
      if (assigned) {
        const u = (
          await c.query(
            "SELECT enabled,phone,display_name FROM web_user_access WHERE email=$1 FOR SHARE",
            [assigned],
          )
        ).rows[0];
        if (!u?.enabled)
          throw new TaskInputError("Escolha um funcionário ativo.");
        assignedName = u.display_name || "Funcionário sem nome cadastrado";
        if (assigned !== t.assigned_to && !u.phone)
          throw new TaskInputError(
            "Cadastre o WhatsApp do funcionário antes de atribuir a tarefa.",
          );
      }
      const changed = assigned !== t.assigned_to;
      const reason = changed ? assignmentReason(body) : null;
      await c.query(
        "UPDATE web_tasks SET assigned_to=$2,kanban_column=CASE WHEN assigned_to IS DISTINCT FROM $2 THEN NULL ELSE kanban_column END,status=CASE WHEN assigned_to IS NOT DISTINCT FROM $2 THEN status WHEN $2::text IS NULL THEN 'not_started' ELSE 'in_progress' END,first_assigned_at=CASE WHEN $2::text IS NOT NULL THEN COALESCE(first_assigned_at,now()) ELSE first_assigned_at END,priority=$3,priority_manual=$4 WHERE id=$1",
        [id, assigned, body.priority, !body.automaticPriority],
      );
      await recordNote(
        c,
        id,
        "Responsável / prioridade atualizados",
        `Atribuído a: ${assignedName}. Prioridade: ${{ normal: "Normal", high: "Alta", urgent: "Urgente" }[body.priority as string]}.${reason ? ` Justificativa: ${reason}` : ""}`,
        user,
      );
      if (changed) await notifyReassignment(t.assigned_to, assigned, reason!);
    } else throw new TaskInputError("Operação inválida.");
    if(body.action==='stage'&&(await c.query("SELECT to_regclass('public.web_service_operation_workflows') IS NOT NULL available")).rows[0]?.available){
      const workflow=(await c.query('SELECT w.operation_id,p.schedule_id,s.name FROM web_service_operation_workflows w JOIN web_service_operations p ON p.id=w.operation_id JOIN web_task_stages s ON s.id=$2 WHERE w.task_id=$1',[id,body.stageId])).rows[0];
      const stage=workflow?.name?.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
      if(stage==='liberado para baixa interna'||stage==='liberado para faturamento')await releaseSchedule(c,String(workflow.schedule_id),user.email,stage.endsWith('faturamento')?'billing':'internal',t.assigned_to||user.email);
    }
    await c.query(
      "UPDATE web_tasks SET updated_at=now(),updated_by=$2,version=version+1 WHERE id=$1",
      [id, user.email],
    );
    if (!transaction) await c.query("COMMIT");
  } catch (e) {
    if (!transaction) await c.query("ROLLBACK");
    throw e;
  } finally {
    if (!transaction) c.release();
  }
  if (transaction) return { task: (await c.query("SELECT id,status FROM web_tasks WHERE id=$1", [id!])).rows[0], notes: [], attachments: [], notifications: [], approvalCorrection:null,canRetryApproval:false,canDecideApproval:false, canCloseApproval:false,canComplete:false,requiresCompletionConfirmation:false };
  const updated = (await database().query("SELECT * FROM web_tasks WHERE id=$1",[id])).rows[0];
  if (!canViewTask(updated,user.email,await taskAdministrator(user.email)))
    return {task:restrictedTaskSummary(updated),notes:[],attachments:[],notifications:[],approvalCorrection:null,canRetryApproval:false,canDecideApproval:false,canCloseApproval:false,canComplete:false,requiresCompletionConfirmation:false};
  return taskDetail(id, user);
}
export async function attachTask(id: string, file: File, user: AuthUser) {
  idValue(id);
  if (file.size < 1 || file.size > 5000000)
    throw new TaskInputError("Envie um arquivo de até 5 MB.");
  if (!allowedTaskAttachment(file.name))
    throw new TaskInputError(taskAttachmentTypeMessage);
  await assertTaskAccess(id, user.email);
  const bytes = Buffer.from(await file.arrayBuffer());
  const filename = file.name.replace(/[\x00-\x1f\x7f/\\]/g, "_") || "anexo";
  if (filename.length > 180)
    throw new TaskInputError("O nome do arquivo deve ter até 180 caracteres.");
  const c = await database().connect();
  try {
    await c.query("BEGIN READ WRITE");
    const t = (
      await c.query("SELECT id,task_type FROM web_tasks WHERE id=$1 FOR UPDATE", [id])
    ).rows[0];
    if (!t) throw new TaskInputError("Tarefa não encontrada.");
    if(t.task_type==='approval')throw new TaskInputError('O fluxo de aprovação contém somente a descrição e a decisão.');
    const count = Number(
      (
        await c.query(
          "SELECT count(*) n FROM web_task_attachments WHERE task_id=$1",
          [id],
        )
      ).rows[0].n,
    );
    if (count >= 20)
      throw new TaskInputError("Limite de 20 anexos por tarefa.");
    await c.query(
      "INSERT INTO web_task_attachments(task_id,filename,content_type,content,created_by,created_name) VALUES($1,$2,$3,$4,$5,$6)",
      [
        id,
        filename,
        "application/octet-stream",
        bytes,
        user.email,
        userDisplayName(user),
      ],
    );
    await note(c, id, "Anexo incluído", filename, user);
    await c.query(
      "UPDATE web_tasks SET updated_at=now(),updated_by=$2,version=version+1 WHERE id=$1",
      [id, user.email],
    );
    await c.query("COMMIT");
  } catch (e) {
    await c.query("ROLLBACK");
    throw e;
  } finally {
    c.release();
  }
  return taskDetail(id, user);
}

export async function createTask(body: any, user: AuthUser, transaction?: PoolClient) {
  const taskType=body.taskType??'standard';
  if(!['standard','approval'].includes(taskType))throw new TaskInputError('Tipo de tarefa inválido.');
  if(taskType==='approval'&&(typeof body.assignedTo!=='string'||!body.assignedTo.trim()||typeof body.description!=='string'||!body.description.trim()))throw new TaskInputError('Informe a descrição e o responsável pela aprovação.');
  if(taskType==='approval'&&(body.restricted||body.stageId))throw new TaskInputError('Aprovações usam um fluxo próprio, sem etapa ou restrição administrativa.');
  if (body.restricted != null && typeof body.restricted !== "boolean") throw new TaskInputError("Visibilidade inválida.");
  if (
    typeof body.title !== "string" ||
    !body.title.trim() ||
    body.title.length > 160 ||
    typeof body.description !== "string" ||
    body.description.length > 12000 ||
    !["normal", "high", "urgent"].includes(body.priority) ||
    typeof body.assignedTo !== "string" ||
    typeof body.dueDate !== "string"
  )
    throw new TaskInputError(
      "Confira título, descrição, responsável e prioridade.",
    );
  const due = body.dueDate || null;
  if (
    due &&
    (!/^\d{4}-\d{2}-\d{2}$/.test(due) ||
      !Number.isFinite(Date.parse(due)) ||
      new Date(due).toISOString().slice(0, 10) !== due)
  )
    throw new TaskInputError("Data de vencimento inválida.");
  const assigned = body.assignedTo.trim().toLowerCase() || null;
  const c = transaction || await database().connect();
  let id: string;
  try {
    if (!transaction) await c.query("BEGIN READ WRITE");
    let initialStage:any=null;
    if(body.stageId!=null){
      if(typeof body.stageId!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(body.stageId))throw new TaskInputError('Etapa inválida.');
      await c.query('SELECT pg_advisory_xact_lock(724026)');
      initialStage=(await c.query('SELECT * FROM web_task_stages WHERE id=$1 FOR SHARE',[body.stageId])).rows[0];
      if(!initialStage)throw new TaskInputError('Etapa removida. Atualize a lista.');
      if(commercialStageName(initialStage.name))throw new TaskInputError('Crie a tarefa sem etapa comercial e use Proposta para vincular uma oportunidade no CRM.');
    }
    const context = await creationContext(c, body, true);
    if (assigned) {
      const employee = (
        await c.query(
          "SELECT enabled,phone FROM web_user_access WHERE email=$1 FOR SHARE",
          [assigned],
        )
      ).rows[0];
      if (!employee?.enabled)
        throw new TaskInputError("Escolha um funcionário ativo.");
      if (!employee.phone)
        throw new TaskInputError(
          "Cadastre o WhatsApp do funcionário antes de atribuir a tarefa.",
        );
    }
    id = String(
      (
        await c.query(
          `INSERT INTO web_tasks(source_key,cycle,origin,title,equipment_name,source_status,priority,priority_manual,assigned_to,due_date,first_assigned_at,created_by,updated_by,order_company,order_id,order_number,equipment_id,customer,followers)
      VALUES($1,'manual',$7,$2,$8,'manual',$3,true,$4,$5,CASE WHEN $4::text IS NOT NULL THEN now() END,$6,$6,$9,$10,$11,$12,$13,ARRAY[lower($6)]) RETURNING id`,
          [
            context.workshop ? `manual:workshop:${context.workshop.id}:${randomUUID()}` : "manual:" + randomUUID(),
            body.title.trim(),
            body.priority,
            assigned,
            due,
            user.email,
            context.workshop ? "Oficina" : context.order
              ? "Ordem de Serviço"
              : context.equipment
                ? "Equipamento"
                : "Tarefa manual",
            context.equipmentName,
            context.order?.company_id ?? null,
            context.order?.id ?? null,
            context.order?.number ?? null,
            context.equipment?.id ?? null,
            context.customer,
          ],
        )
      ).rows[0].id,
    );
    if(taskType==='approval')await c.query("UPDATE web_tasks SET task_type='approval',approval_state='pending',approval_description=$2,approval_approver=$3,origin='Aprovação' WHERE id=$1",[id,body.description.trim(),assigned]);
    if(body.restricted) await c.query("UPDATE web_tasks SET restricted=true WHERE id=$1",[id]);
    if(initialStage)await c.query("UPDATE web_tasks SET stage_id=$2 WHERE id=$1",[id,initialStage.id]);
    await note(
      c,
      id,
      "Tarefa manual criada",
      (body.description.trim() || "Tarefa cadastrada manualmente.") +
        (context.workshop?`\nOficina: ${context.workshop.workshop||'Não informada'}. Equipamento: ${context.equipmentName}${context.equipment?' ('+context.equipment.id+')':''}. Cliente: ${context.customer||'Não informado'}. Entrada: ${context.workshop.id}.`:"") +
        (initialStage?`\nEtapa inicial: ${initialStage.job_title} · ${initialStage.name}.`:"") +
        (context.order
          ? `\nVinculada à OS ${context.order.number}, empresa ${context.order.company_id}.`
          : ""),
      user,
    );
    if(context.workshop)await recordWorkshopTaskEvent(c,id,`manual:workshop:${context.workshop.id}:`,taskType==='approval'?'Solicitação de aprovação criada':'Tarefa criada',body.description.trim()||'Tarefa cadastrada pela oficina.',user.email);
    if (assigned)
      await c.query(
        "INSERT INTO web_task_notifications(task_id,task_version,recipient) VALUES($1,1,$2)",
        [id, assigned],
      );
    if (!transaction) await c.query("COMMIT");
  } catch (e) {
    if (!transaction) await c.query("ROLLBACK");
    if (e instanceof TaskContextError) throw new TaskInputError(e.message);
    throw e;
  } finally {
    if (!transaction) c.release();
  }
  if (transaction) return { task: (await c.query("SELECT id,status FROM web_tasks WHERE id=$1", [id!])).rows[0], notes: [], attachments: [], notifications: [], approvalCorrection:null,canRetryApproval:false,canDecideApproval:false, canCloseApproval:false,canComplete:false,requiresCompletionConfirmation:false };
  if (body.restricted && !canViewTask({restricted:true,assigned_to:body.assignedTo},user.email,await taskAdministrator(user.email))) return { task: restrictedTaskSummary({id:id!,status:"not_started"}), notes:[],attachments:[],notifications:[],approvalCorrection:null,canRetryApproval:false,canDecideApproval:false,canCloseApproval:false,canComplete:false,requiresCompletionConfirmation:false };
  return taskDetail(id!, user);
}

export async function deleteTaskNote(body:any,user:AuthUser){
 const id=idValue(body?.id),noteId=idValue(body?.noteId),c=await database().connect();
 try{
 await c.query('BEGIN READ WRITE');
 const access=(await c.query('SELECT role,enabled FROM web_user_access WHERE email=$1 FOR SHARE',[user.email])).rows[0];
 if(!access?.enabled || access.role !== "admin")throw new Forbidden();
 const task=(await c.query('SELECT id,task_type FROM web_tasks WHERE id=$1 FOR UPDATE',[id])).rows[0];
 if(!task)throw new TaskInputError('Tarefa não encontrada.');
 if(task.task_type==='approval')throw new TaskInputError('O histórico de aprovação não pode ser removido.');
 const removed=(await c.query('DELETE FROM web_task_notes WHERE id=$1 AND task_id=$2 RETURNING *',[noteId,id])).rows[0];
 if(!removed)throw new TaskConflict('A nota já foi removida ou não pertence a esta tarefa.');
 await c.query("INSERT INTO web_access_events(event,email,actor,details) VALUES('task_note_deleted',$1,$1,$2)",[user.email,JSON.stringify({task_id:id,note:removed})]);
 await c.query('UPDATE web_tasks SET version=version+1,updated_at=now(),updated_by=$2 WHERE id=$1',[id,user.email]);
 await c.query('COMMIT');
 }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
 return taskDetail(id, user);
}
