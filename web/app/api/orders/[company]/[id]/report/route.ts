import { requireUser, Unauthorized, Forbidden } from "@/lib/auth";
import { database } from "@/lib/db";
import { canIncludeInOrderReport } from "@/lib/service-scheduling/order-report";
import { orderReportPdf, OrderReportConflict, OrderReportInputError } from "@/lib/service-scheduling/order-report-store";
import { pdfAttachmentHeader } from "@/lib/service-scheduling/report-filename";

export const runtime = "nodejs";

export async function GET(_req: Request, context: { params: Promise<{ company: string; id: string }> }) {
  const error = (message: string, status: number) => Response.json({ error: message }, { status, headers: { "Cache-Control": "private, no-store" } });
  try {
    const user = await requireUser();
    const { company, id } = await context.params;
    if (!["1", "2", "27404", "29164", "29165"].includes(company) || !/^\d{1,18}$/.test(id))
      return error("Ordem de serviço inválida.", 400);
    const db = database();
    const schedule = (await db.query(
      "SELECT id::text FROM web_service_schedules WHERE company_id=$1 AND order_id=$2 ORDER BY id DESC LIMIT 1",
      [company, id],
    )).rows[0];
    if (!schedule) return error("Esta OS ainda não possui programação para gerar o relatório.", 404);
    const operations = (await db.query(
      "SELECT id::text,status,document FROM web_service_operations WHERE schedule_id=$1 ORDER BY position,id",
      [schedule.id],
    )).rows.filter(op => canIncludeInOrderReport(op, true));
    if (!operations.length) return error("Esta OS ainda não possui operações com relatório para exportar.", 409);
    if (operations.length > 100) return error("A OS possui mais de 100 operações com relatório. Use a seleção na programação.", 409);
    const preliminary = operations.some(op => !["reviewed", "completed"].includes(op.status));
    const result = await orderReportPdf({
      scheduleId: schedule.id,
      operationIds: operations.map(op => op.id),
      mode: "summary",
      includeTimeline: false,
      preliminary,
    }, user.email);
    return new Response(new Uint8Array(result.bytes), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": pdfAttachmentHeader(result.filename),
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (e) {
    if (e instanceof Unauthorized) return error("Sessão expirada.", 401);
    if (e instanceof Forbidden) return error("Você não tem permissão para gerar este relatório.", 403);
    if (e instanceof OrderReportInputError) return error(e.message, 400);
    if (e instanceof OrderReportConflict) return error(e.message, 409);
    console.error("ORDER_DETAIL_SUMMARY_REPORT_FAILED");
    return error("Não foi possível gerar o relatório resumido da OS.", 503);
  }
}
