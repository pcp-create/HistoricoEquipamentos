import { requireUser, sameOrigin, Unauthorized } from "@/lib/auth";
import { preventivePlanList } from "@/lib/equipment-management/plan-list";
import {
  saveEquipment,
  EquipmentConflict,
} from "@/lib/equipment-management/store";
import { EquipmentInputError } from "@/lib/equipment-management/planning";
import { syncTasks } from "@/lib/tasks/store";
export const runtime = "nodejs";
export const maxDuration = 60;
const json = (body: unknown, status = 200) =>
  Response.json(body, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
function failure(e: unknown) {
  return json(
    {
      error:
        e instanceof Unauthorized
          ? "Sessão expirada."
          : e instanceof EquipmentInputError || e instanceof EquipmentConflict
            ? e.message
            : "Não foi possível carregar ou salvar os planos.",
    },
    e instanceof Unauthorized
      ? 401
      : e instanceof EquipmentInputError
        ? 400
        : e instanceof EquipmentConflict
          ? 409
          : 503,
  );
}
export async function GET() {
  try {
    await requireUser();
    return json(await preventivePlanList());
  } catch (e) {
    return failure(e);
  }
}
export async function POST(req: Request) {
  if (!sameOrigin(req)) return json({ error: "Origem inválida." }, 403);
  try {
    const user = await requireUser();
    const raw = await req.text();
    if (raw.length > 150000)
      return json({ error: "Dados excedem o limite." }, 413);
    let input;
    try {
      input = JSON.parse(raw);
    } catch {
      throw new EquipmentInputError("Dados inválidos.");
    }
    if (
      !["settings", "plan"].includes(input?.action) ||
      (input.action === "plan" && !input.id)
    )
      throw new EquipmentInputError("Selecione um plano existente.");
    const result = await saveEquipment(input, user);
    try {
      await syncTasks();
    } catch {
      console.error("TASK_SYNC_AFTER_PLAN_LIST_SAVE_FAILED");
    }
    return json(result);
  } catch (e) {
    return failure(e);
  }
}
