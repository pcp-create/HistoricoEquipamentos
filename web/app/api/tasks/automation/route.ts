import {hydrateTaskProcesses} from "@/lib/tasks/process-store";
import {hydrateProcessDeadlines} from "@/lib/tasks/process-deadlines";
import {dailyNotificationsAllowed} from "@/lib/tasks/notification-hours";
import {claimProposalFollowups,acknowledgeProposalFollowup} from '@/lib/crm/followups';
import {claimStageDelays,acknowledgeStageDelay} from '@/lib/crm/stage-delay-notifications';
import {claimServiceMessages,acknowledgeServiceMessage} from '@/lib/service-scheduling/notifications';
import {claimVisitAlerts,acknowledgeVisitAlert} from "@/lib/visits/alerts";
import {claimPasswordResetNotifications,acknowledgePasswordReset} from "@/lib/password-reset-notifications";
import {claimWarehouseNotifications,acknowledgeWarehouseNotification} from "@/lib/warehouse/notifications";
import { PUBLIC_SYSTEM_URL } from "@/lib/public-url";
import { claimReminders, acknowledgeReminder } from "@/lib/tasks/reminders";
import { dailyTaskSummaries } from "@/lib/tasks/daily-summary";
import { database } from "@/lib/db";
import { brazilToday } from "@/lib/equipment-management/planning";
import { automationAuthError, automationAuthCheck } from "@/lib/automation/access";
import { syncTasks, TaskInputError, TaskConflict } from "@/lib/tasks/store";
import {
  claimNotifications,
  acknowledgeNotification,
} from "@/lib/tasks/notifications";
export const runtime = "nodejs";
export const maxDuration = 60;
const headers = { "Cache-Control": "private, no-store" };
export async function POST(req: Request) {
  const authError = automationAuthError(req);
  if (authError) return authError;
  try {
    const raw = await req.text();
    if (raw.length > 1000) throw new TaskInputError("Dados excedem o limite.");
    const body = JSON.parse(raw);
    if (body.action === "ack") {
      if(typeof body.id==='string'&&body.id.startsWith('crm-followup:'))await acknowledgeProposalFollowup(body.id.slice(13),body.token);
      else if(typeof body.id==='string'&&body.id.startsWith('crm-delay:'))await acknowledgeStageDelay(body.id.slice(10),body.token);
      else if(typeof body.id==='string'&&body.id.startsWith('service:'))await acknowledgeServiceMessage(body.id.slice(8),body.token);
      else if (typeof body.id === "string" && body.id.startsWith("warehouse:"))
        await acknowledgeWarehouseNotification(body.id.slice(10),body.token);
      else if (typeof body.id === "string" && body.id.startsWith("password-reset:"))
        await acknowledgePasswordReset(body.id.slice(15),body.token);
      else if (typeof body.id === "string" && body.id.startsWith("reminder:"))
        await acknowledgeReminder(body.id.slice(9), body.token);
      else if(typeof body.id==="string"&&body.id.startsWith("visit:"))await acknowledgeVisitAlert(body.id.slice(6),body.token);
      else await acknowledgeNotification(body.id, body.token);
      return Response.json({ ok: true }, { headers });
    }
    if (body.action === "reminders")
      return Response.json(
        {
          notifications:
            body.deliver === true
              ? [...await claimServiceMessages(), ...await claimWarehouseNotifications(), ...await claimVisitAlerts(PUBLIC_SYSTEM_URL), ...await claimProposalFollowups(PUBLIC_SYSTEM_URL), ...await claimStageDelays(PUBLIC_SYSTEM_URL), ...await claimReminders(PUBLIC_SYSTEM_URL), ...await claimNotifications(PUBLIC_SYSTEM_URL,true)]
              : [],
        },
        { headers },
      );
    if (body.action === "daily-summary") {
      if(!dailyNotificationsAllowed())return Response.json({date:brazilToday(),summaries:[],skipped:[],unassigned:0},{headers});
      await syncTasks();
      const db = database();
      const tasks = (
        await db.query(
          "SELECT * FROM web_tasks WHERE status<>'completed'",
        )
      ).rows;
      for(const email of new Set(tasks.map(t=>t.assigned_to).filter(Boolean))){
        const assigned=tasks.filter(t=>t.assigned_to===email);
        await hydrateTaskProcesses(db,assigned,email);
        await hydrateProcessDeadlines(db,assigned);
      }
      const users = (
        await db.query(
          "SELECT email,display_name,phone,enabled FROM web_user_access",
        )
      ).rows;
      return Response.json(
        dailyTaskSummaries(
          tasks,
          users,
          PUBLIC_SYSTEM_URL,
          brazilToday(),
        ),
        { headers },
      );
    }
    if (body.action === "claim") {
      if (body.deliver !== true) return Response.json({notifications:[]},{headers});
      // Reserve no máximo um aviso por execução. Uma falha de transporte não
      // retém os demais e a confirmação é individual.
      for (const claim of [
        () => claimNotifications(PUBLIC_SYSTEM_URL,false,1),
        () => claimPasswordResetNotifications(1),
        () => claimServiceMessages(1),
        () => claimWarehouseNotifications(1),
        () => claimVisitAlerts(PUBLIC_SYSTEM_URL,1),
        () => claimProposalFollowups(PUBLIC_SYSTEM_URL,1),
        () => claimStageDelays(PUBLIC_SYSTEM_URL,1),
      ]) {
        const notifications = await claim();
        if (notifications.length) return Response.json({notifications},{headers});
      }
      return Response.json({notifications:[]},{headers});
    }
    if (body.action !== "sync") throw new TaskInputError("Operação inválida.");
    // A reserva dos avisos é separada da sincronização demorada para que um
    // timeout da sincronização não deixe mensagens reservadas sem chegar ao n8n.
    const result = await syncTasks();
    const notifications =
      body.deliver === true
        ? [...await claimServiceMessages(), ...await claimWarehouseNotifications(), ...await claimVisitAlerts(PUBLIC_SYSTEM_URL), ...await claimProposalFollowups(PUBLIC_SYSTEM_URL), ...await claimStageDelays(PUBLIC_SYSTEM_URL), ...await claimPasswordResetNotifications(), ...await claimNotifications(PUBLIC_SYSTEM_URL)]
        : [];
    return Response.json({ ...result, notifications }, { headers });
  } catch (e) {
    console.error("TASK_AUTOMATION_FAILED");
    return Response.json(
      {
        error:
          e instanceof TaskInputError || e instanceof TaskConflict
            ? e.message
            : "Falha na automação. Nenhuma confirmação de entrega foi registrada.",
      },
      {
        status:
          e instanceof TaskInputError
            ? 400
            : e instanceof TaskConflict
              ? 409
              : 503,
        headers,
      },
    );
  }
}

// Read-only credential test: never claims notifications or synchronizes tasks.
export async function GET(req: Request) {
  return automationAuthCheck(req);
}
