import {attachReportLocations} from "./report-location-store";
import "server-only";
import {orderReviewExportReason} from "./order-review";
import type {PoolClient} from "pg";
import { database } from "../db";
import { Forbidden } from "../auth";
import { canIncludeInOrderReport, orderReport } from "./order-report";
import { renderChecklistPdf, renderTaskChecklistPdf } from "./checklist-pdf";
import { reportFilenameMode, type ReportMode } from "./checklist-report";

export class OrderReportInputError extends Error {}
export class OrderReportConflict extends Error {}
export function validateOrderReportSelection(body: any): {
  scheduleId: string;
  operationIds: string[];
  mode: ReportMode;
  includeTimeline: boolean;
  preliminary: boolean;
} {
  const uuid =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (
    !body ||
    typeof body.scheduleId !== "string" ||
    !/^\d{1,18}$/.test(body.scheduleId)
  )
    throw new OrderReportInputError("Programação inválida.");
  if (
    !Array.isArray(body.operationIds) ||
    !body.operationIds.length ||
    body.operationIds.length > 100 ||
    body.operationIds.some(
      (id: any) => typeof id !== "string" || !uuid.test(id),
    )
  )
    throw new OrderReportInputError(
      "Selecione de 1 a 100 operações para gerar o relatório.",
    );
  const operationIds = body.operationIds.map((id: string) => id.toLowerCase());
  if (new Set(operationIds).size !== operationIds.length)
    throw new OrderReportInputError("Há operações repetidas na seleção.");
  const mode = body.mode ?? "complete";
  if (!["complete", "summary", "budget"].includes(mode))
    throw new OrderReportInputError("Tipo de relatório inválido.");
  if (body.includeTimeline != null && typeof body.includeTimeline !== "boolean")
    throw new OrderReportInputError("Opção de linha do tempo inválida.");
  if(body.preliminary != null&&typeof body.preliminary!=="boolean")throw new OrderReportInputError("Opção de PDF prévio inválida.");
  return { scheduleId: body.scheduleId, operationIds, mode, includeTimeline: body.includeTimeline ?? mode !== "summary",preliminary:body.preliminary===true };
}

/** Read one consistent snapshot, rechecking permissions and operation ownership server-side. */
export async function loadOrderReport(body: any, email: string, portal = false, transaction?: PoolClient) {
  const selection = portal ? {scheduleId:body.scheduleId,operationIds:[] as string[],mode:body.mode||"complete",preliminary:false} : validateOrderReportSelection(body);
  if(portal&&(!/^\d{1,18}$/.test(selection.scheduleId||"")||!["complete","summary"].includes(selection.mode)))throw new OrderReportInputError("Programação ou tipo de relatório inválido.");
  let { scheduleId, operationIds, mode } = selection;
  const c = transaction || await database().connect();
  try {
    if(!transaction)await c.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    const user = (
      await c.query("SELECT role,enabled FROM web_user_access WHERE email=$1", [
        email,
      ])
    ).rows[0];
    if (!user?.enabled) throw new Forbidden();
    if(portal&&!(await c.query("SELECT 1 FROM web_service_operations WHERE schedule_id=$1 AND sent_at IS NOT NULL AND document->>'responsible'=$2 LIMIT 1",[scheduleId,email])).rows.length)throw new Forbidden();
    const schedule = (
      await c.query(
        `SELECT s.*,to_jsonb(o) AS order_record FROM web_service_schedules s
   LEFT JOIN m8_ordens_servico o ON o.company_id=s.company_id AND o.id_m8=s.order_id WHERE s.id=$1`,
        [scheduleId],
      )
    ).rows[0];
    if (!schedule)
      throw new OrderReportInputError("Programação não encontrada.");
    const operations = (
      await c.query(
        portal ? "SELECT * FROM web_service_operations WHERE schedule_id=$1 ORDER BY position,id" : "SELECT * FROM web_service_operations WHERE schedule_id=$1 AND id=ANY($2::uuid[])",
        portal ? [scheduleId] : [scheduleId, operationIds],
      )
    ).rows;
    if(portal)operationIds=operations.map(op=>op.id);
    if (operations.length !== operationIds.length)
      throw new OrderReportInputError(
        "Selecione somente operações desta OS. Atualize a programação e tente novamente.",
      );
    if (!portal && operations.some((op) => !canIncludeInOrderReport(op, true)))
      throw new OrderReportConflict(
        "Uma operação selecionada está cancelada ou não possui relatório. Atualize a programação e confira a seleção.",
      );
    if(!portal){
      const reason=await orderReviewExportReason(c,String(scheduleId),operationIds,selection.preliminary);
      if(reason)throw new OrderReportConflict(reason);
    }
    const users = (
      await c.query("SELECT email,display_name FROM web_user_access")
    ).rows;
    const sessions = (
      await c.query(
        "SELECT f.*,u.display_name FROM web_field_sessions f LEFT JOIN web_user_access u ON u.email=f.actor WHERE f.operation_id=ANY($1::uuid[])",
        [operationIds],
      )
    ).rows;
    const events = (
      await c.query(
        "SELECT * FROM web_field_events WHERE operation_id=ANY($1::uuid[]) AND action IN ('start_work','start_travel','pause','resume','stop') ORDER BY created_at,id",
        [operationIds],
      )
    ).rows;
    const history = (
      await c.query(
        "SELECT e.*,u.display_name FROM web_service_operation_events e LEFT JOIN web_user_access u ON u.email=e.actor WHERE e.operation_id=ANY($1::uuid[])",
        [operationIds],
      )
    ).rows;
    await attachReportLocations(c,schedule,schedule.order_record,operations);
    const model = orderReport(
      {
        schedule,
        detail: { order: schedule.order_record || {} },
        operations,
        users,
        settings:{document:(await c.query('SELECT document FROM web_service_schedule_settings WHERE id=1')).rows[0]?.document||{}},
        fieldSessions: sessions,
        fieldEvents: events,
        events: history,
      },
      operationIds,
      mode,
      true,
      portal ? true : body.includeTimeline ?? mode !== "summary",
    );
    if(!portal){model.preliminary=selection.preliminary;model.title=(selection.preliminary?"PRÉVIA · ":"")+"Relatório unificado da OS";}
    const photos: any[] = [];
    for (const chapter of model.chapters) {
      const ids = [
        ...new Set(
          chapter.report.flatMap((s) =>
            s.groups.flatMap((g) => g.fields.flatMap((f) => f.photos)),
          ),
        ),
      ];
      if (ids.length) {
        const own = (
          await c.query(
            "SELECT id::text,content FROM web_service_checklist_photos WHERE operation_id=$1 AND id=ANY($2::bigint[])",
            [chapter.id, ids],
          )
        ).rows;
        if (own.length !== ids.length)
          throw new OrderReportConflict(
            "Há fotos indisponíveis em uma operação. Confira os anexos antes de gerar o relatório.",
          );
        photos.push(...own);
      }
    }
    if(!transaction)await c.query("COMMIT");
    return { model, photos };
  } catch (error) {
    if(!transaction)await c.query("ROLLBACK");
    throw error;
  } finally {
    if(!transaction)c.release();
  }
}
export async function orderReportPdf(body: any, email: string, portal = false, transaction?: PoolClient) {
  const { model, photos } = await loadOrderReport(body, email, portal, transaction);
  return {
    bytes: await (transaction ? renderTaskChecklistPdf : renderChecklistPdf)({
      ...model,
      client: "",
      equipment: "",
      photos,
    }),
    filename: model.preliminary||model.mode==="budget"?`Relatorio-OS-${model.order.replace(/[^\w-]/g, "")}-unificado-${model.preliminary ? "PREVIO-" : ""}${reportFilenameMode[model.mode]}.pdf`:model.summaryFilename,
  };
}
