import {reminderDueSql} from "./notification-hours";
import { visitReminderDetails,visitReminderContact } from "./reminder-visit-time";
import {crmProcessMessage} from './crm-process-message';
import {canViewTask} from "./privacy";
import {crmReviewProposalPath} from './crm-review-link';
import "server-only";
import { randomUUID } from "node:crypto";
import { database } from "../db";
import { TaskInputError, TaskConflict } from "./store";
export async function claimNotifications(origin: string, reminderOnly = false, limit: 1 | 20 = 20) {
  const c = await database().connect();
  try {
    await c.query("BEGIN READ WRITE");
    const rows = (
      await c.query(
        `SELECT to_jsonb(t)->>'task_type' task_type,to_jsonb(t)->>'approval_state' approval_state,to_jsonb(t)->>'approval_approver' approval_approver,to_jsonb(t)->>'approval_description' approval_description,to_jsonb(t)->>'approval_reason' approval_reason,t.source_key,t.source_status,n.*,u.phone,u.enabled,to_jsonb(t)->>'restricted' restricted,u.role recipient_role,t.title,s.name AS stage_name,t.followers,owner.display_name AS assignee_name,r.scheduled_at AS reminder_at,r.state AS reminder_state,t.origin,t.equipment_name,t.customer,t.status,t.assigned_to,t.completed_at,t.updated_by,NOT EXISTS(SELECT 1 FROM web_task_notifications newer WHERE newer.task_id=n.task_id AND COALESCE(to_jsonb(newer)->>'kind','assignment')=COALESCE(to_jsonb(n)->>'kind','assignment') AND n.kind<>'reminder' AND newer.task_version>n.task_version) current_assignment FROM web_task_notifications n JOIN web_user_access u ON u.email=n.recipient JOIN web_tasks t ON t.id=n.task_id LEFT JOIN web_task_stages s ON s.id=t.stage_id LEFT JOIN web_user_access owner ON owner.email=t.assigned_to LEFT JOIN web_task_reminders r ON r.id=n.reminder_id WHERE (n.kind='reminder')=$1 AND (n.kind<>'reminder' OR ${reminderDueSql('r.scheduled_at')}) AND n.state='pending' AND n.attempts=0 AND (n.leased_until IS NULL OR n.leased_until<now()) ORDER BY n.id LIMIT $2 FOR UPDATE OF n SKIP LOCKED`,
        [reminderOnly,limit],
      )
    ).rows;
    const result = [];
    for (const n of rows) {
      if (
        // Scheduling sends one OS notice through the service queue, never per-operation copies.
        (n.source_key?.startsWith("manual:schedule-operation:") && n.kind !== "reminder") ||
        // A pending withdrawal confirmation is for the employee, not the
        // warehouse operator following the task. The decision still returns to its creator.
        (n.source_key?.startsWith("manual:warehouse:withdrawal:") && n.approval_state === "pending" && n.recipient !== n.approval_approver) ||
        !canViewTask(n,n.recipient,n.recipient_role === "admin") ||
        !n.current_assignment ||
        !n.enabled ||
        !n.phone ||
        (n.kind === "completed" ? n.status !== "completed" : n.status === "completed" && !(n.kind === "assignment" && n.source_key?.startsWith("visit:"))) ||
        (n.kind === "reminder" && n.reminder_state === "cancelled") ||
        (n.assigned_to !== n.recipient && !(n.followers || []).includes(n.recipient))
      ) {
        await c.query(
          "UPDATE web_task_notifications SET state='skipped' WHERE id=$1",
          [n.id],
        );
        continue;
      }
      const token = randomUUID();
      await c.query(
        "UPDATE web_task_notifications SET lease_token=$2,leased_until=now()+interval '30 minutes',attempts=attempts+1 WHERE id=$1",
        [n.id, token],
      );
      const visitDetails = (n.kind === "reminder" || n.kind === "assignment") ? await visitReminderDetails(c, n) : null;
      const visitTime=visitDetails?.scheduled_at;
      result.push({
        id: String(n.id),
        token,
        number: n.phone,
        text: n.source_key?.startsWith('manual:crm-review:') && n.kind === 'assignment'
          ? crmProcessMessage(n,origin,(await c.query("SELECT description FROM web_task_notes WHERE task_id=$1 AND title='Solicitação de revisão' ORDER BY id DESC LIMIT 1",[n.task_id])).rows[0]?.description || '')
          : n.task_type === 'approval'
          ? `📋 *${n.approval_state === 'pending' ? 'Solicitação de aprovação' : n.approval_state === 'approved' ? 'Solicitação aprovada — de acordo' : 'Solicitação reprovada'}*\n${n.approval_description}${n.approval_state !== 'pending' ? '\n\n'+n.approval_reason : ''}\n\n${n.approval_state === 'pending' ? 'Abra para aprovar ou reprovar' : 'Retornou para sua tratativa'}: ${origin}/tarefas?task=${n.task_id}${crmReviewProposalPath(n.source_key)?`\nProposta: ${origin}${crmReviewProposalPath(n.source_key)}`:''}`
          : n.kind === "reminder"
          ? `⏰ *Lembrete de tarefa*\n*TAR-${n.task_id} · ${n.title}*\nEtapa: ${n.stage_name || "Não definida"}\nResponsável: ${n.assignee_name || "Não atribuído"}\n${visitTime ? "Visita agendada para" : "Alerta agendado para"}: ${new Date(visitTime || n.reminder_at).toLocaleString("pt-BR",{timeZone:"America/Sao_Paulo"})} (Brasília)${visitReminderContact(visitDetails)}\n${origin}/tarefas?task=${n.task_id}`
          : n.kind === "completed"
          ? `✅ *Tarefa concluída*\n*TAR-${n.task_id} · ${n.title}*\nOrigem: ${n.origin}\nEquipamento: ${n.equipment_name || "Não informado"}\nCliente: ${n.customer || "Não informado"}\nConclusão: ${n.completed_at ? new Date(n.completed_at).toLocaleString("pt-BR", {timeZone:"America/Sao_Paulo"}) : "Registrada"}\nConfira: ${origin}/tarefas?task=${n.task_id}`
          : `${n.assigned_to === n.recipient ? "📋 *Nova tarefa atribuída a você*" : n.source_key?.startsWith('time-request:') ? "📋 *Solicitação de apontamento para acompanhar*" : "📋 *Responsável da tarefa atualizado*"}\n*TAR-${n.task_id} · ${n.title}*\nEtapa: ${n.stage_name || "Não definida"}\nResponsável: ${n.assignee_name || "Não atribuído"}\nOrigem: ${n.origin}\nEquipamento: ${n.equipment_name}\nCliente: ${n.customer || "Não informado"}${visitTime ? `\nVisita agendada para: ${new Date(visitTime).toLocaleString("pt-BR", {timeZone:"America/Sao_Paulo"})} (Brasília)` : ""}${visitReminderContact(visitDetails)}${n.assignment_reason ? `\nJustificativa: ${n.assignment_reason}` : ""}\nAbra para acompanhar: ${origin}/tarefas?task=${n.task_id}`,
      });
    }
    await c.query("COMMIT");
    return result;
  } catch (e) {
    await c.query("ROLLBACK");
    throw e;
  } finally {
    c.release();
  }
}
export async function acknowledgeNotification(id: unknown, token: unknown) {
  if (
    typeof id !== "string" ||
    !/^\d+$/.test(id) ||
    typeof token !== "string" ||
    !/^[0-9a-f-]{36}$/i.test(token)
  )
    throw new TaskInputError("Confirmação inválida.");
  const c = await database().connect();
  try {
    await c.query("BEGIN READ WRITE");
    const result = await c.query(
      "UPDATE web_task_notifications SET state='sent',sent_at=COALESCE(sent_at,now()) WHERE id=$1 AND lease_token=$2 AND state IN('pending','sent') RETURNING id",
      [id, token],
    );
    if (!result.rowCount)
      throw new TaskConflict("Entrega já reclamada por outra execução.");
    await c.query("COMMIT");
  } catch (e) {
    await c.query("ROLLBACK");
    throw e;
  } finally {
    c.release();
  }
}
