import {reviewMaterials,outstandingOperationMaterials} from "./review-materials";
import {plannerMaterialReturn,MaterialReturnInputError,MaterialReturnConflict} from "./planner-material-return";
import {attachReportLocations} from "./report-location-store";
import {initializeChecklist} from './initialize-checklist';
import {ensureCreatedOrderProjection} from "../service-orders/local-projection";
import {pendingTechnicianClosures,readyForReviewAfterClosures} from './execution-locks';
import {equipmentSelectionLocked} from "./equipment-selection";
import {cleanEmailBodyHtml} from './email-body-html';
import {withMaterialMovements} from "./material-movements";
import {flowOwnerRows} from "./flow-responsibility";
import {flowAreaFromRows} from "./flow-responsibility-model";
import {attachOperationWorkshops} from "./operation-workshops";
import {recallOperation} from "./recall-operation";
import {changesDispatchedResponsible,validateResponsibleChange} from "./responsible-change";
import {isDeepStrictEqual} from 'node:util';
import {handoffOperation} from './workflow';
import {notifyOperationTeamChange} from './team-notifications';
import {attachPlannedDates} from "./planned-date-store";
import {isCancelledOrder,displayedScheduleStatus,displayedOperationStatus,displayedOperationCounts} from "./display-status";
import {historyScheduleStatuses} from "./history-status";
import {withPurchaseBalances} from "./purchase-balances";
import {readTaskLists,mutateTaskList} from "./task-lists";
import {withRescheduling} from "./rescheduling";
import {concludeOrderReview} from "./order-alert-review-store";
import {readOrderReview,liveOrderReview} from "./order-review";
import {defaultOperation} from "./default-operation";
import { operationNumber } from "./operation-number";
import { operationCalendarAllocation } from "./calendar";
import {timeRequestsAvailable} from "./time-request-availability";
import {reviewChecklist} from "./checklist-review";
import "server-only";
import {updateChecklist,prepareChecklistSubmission,reopenReport} from "./checklist-store";
import {stagesOf,reportSubmission} from "./checklists";
import {validateAutomaticRules} from "./automatic-rules";
import { combineMultipleOrderItems } from "./linked-items";
import { randomUUID } from "node:crypto";
import { database } from "../db";
import { orderDetail } from "../history";
import { Forbidden } from "../auth";
import {
  scheduleStatus,
  planningStatus,
  effectiveOperationStatus,
  validateOperation,
  validateSettings,
  calendarEnd,
} from "./model";
export class ScheduleInputError extends Error {}
export class ScheduleConflict extends Error {}
const id = (v: any) => {
  if (typeof v !== "string" || !/^\d{1,18}$/.test(v))
    throw new ScheduleInputError("Identificador inválido.");
  return v;
};
const uuid = (v: any) => {
  if (
    typeof v !== "string" ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v)
  )
    throw new ScheduleInputError("Operação inválida.");
  return v;
};
const amount = (v: any, max = 1e9) => {
  if (v === null) return null;
  if (typeof v !== "number" || !Number.isFinite(v) || v < 0 || v > max)
    throw new ScheduleInputError("Quantidade ou custo inválido.");
  return v;
};
async function access(c: any, email: string) {
  const a = (
    await c.query(
      "SELECT role,enabled FROM web_user_access WHERE email=$1 FOR SHARE",
      [email],
    )
  ).rows[0];
  if (!a?.enabled) throw new Forbidden();
  // Operational planning is available to every enabled, authenticated user.
  return true;
}
async function audit(c: any, email: string, event: string, details: any) {
  await c.query(
    "INSERT INTO web_access_events(event,email,actor,details) VALUES($1,$2,$2,$3)",
    [event, email, JSON.stringify(details)],
  );
}
export async function scheduleIdForNumber(number: string) {
  if (!/^[1-9]\d{0,17}$/.test(number))
    throw new ScheduleInputError("Número da OS inválido.");
  const rows = (await database().query(
    "SELECT s.id::text FROM web_service_schedules s JOIN m8_ordens_servico o ON o.company_id=s.company_id AND o.id_m8=s.order_id WHERE COALESCE(o.numero_sequencia,o.id_m8)=$1 LIMIT 2",
    [number],
  )).rows;
  if (!rows.length) throw new ScheduleInputError("Programação não encontrada para esta OS.");
  if (rows.length > 1) throw new ScheduleInputError("Mais de uma programação encontrada para esta OS.");
  return rows[0].id as string;
}
export async function schedulingData(scheduleId: string | null, email: string) {
  const db = database();
  const user = (
    await db.query("SELECT role,enabled FROM web_user_access WHERE email=$1", [
      email,
    ])
  ).rows[0];
  if (!user?.enabled) throw new Forbidden();
  const settings = (
    await db.query("SELECT * FROM web_service_schedule_settings WHERE id=1")
  ).rows[0];
  const users = (
    await db.query(
      "SELECT u.email,u.display_name,u.job_title,u.enabled,u.hourly_cost,EXISTS(SELECT 1 FROM web_user_photos photo WHERE photo.email=u.email) AS has_photo FROM web_user_access u ORDER BY u.display_name,u.email",
    )
  ).rows;
  const automaticOptions = (await db.query(`SELECT
    array_agg(DISTINCT status_lancamento_nome ORDER BY status_lancamento_nome) FILTER(WHERE nullif(status_lancamento_nome,'') IS NOT NULL) AS status_lancamento_nome,
    array_agg(DISTINCT tipo_nome ORDER BY tipo_nome) FILTER(WHERE nullif(tipo_nome,'') IS NOT NULL) AS tipo_nome,
    array_agg(DISTINCT situacao_nome ORDER BY situacao_nome) FILTER(WHERE nullif(situacao_nome,'') IS NOT NULL) AS situacao_nome,
    array_agg(DISTINCT tipo_atendimento_nome ORDER BY tipo_atendimento_nome) FILTER(WHERE nullif(tipo_atendimento_nome,'') IS NOT NULL) AS tipo_atendimento_nome
    FROM m8_ordens_servico WHERE company_id IN(1,2,27404,29164,29165)`)).rows[0];
  const base = {
    settings,
    automaticOptions,
    users,
    canEditSettings: true,
    email,
  };
  if (!scheduleId) {
    const schedules = (
      await db.query(
        `SELECT s.*,EXISTS (
          SELECT 1 FROM web_workshop_visits v
          WHERE v.exited_at IS NULL AND v.reconciled_out_at IS NULL AND COALESCE(v.source->>'entryKind','equipment')='equipment' AND (
            v.equipment_id=o.produto_equipamento_id OR EXISTS (
              SELECT 1 FROM m8_order_equipment_links l
              WHERE l.company_id=o.company_id AND l.order_id=o.id_m8
                AND l.equipment_id=v.equipment_id AND NOT l.stale
            )
          )
        ) AS in_workshop,o.produto_equipamento_id::text AS equipment_id,customer.payload->>'municipioNome' AS customer_city,customer.payload->>'ufSigla' AS customer_state,o.numero_sequencia,o.cliente_id::text AS customer_id,o.cliente_nome,o.equipamento,o.tipo_nome,o.tipo_atendimento_nome,to_jsonb(o)->>'status_lancamento_id' AS status_lancamento_id,o.status_lancamento_nome,linked.status_lancamento_nome AS linked_status_lancamento_nome,linked.id_m8 AS linked_order_id,linked.numero_sequencia AS linked_order_number,o.status order_status,o.total_geral::text AS order_value,(o.data_entrega_prevista AT TIME ZONE 'America/Sao_Paulo')::date::text AS expected_delivery_date,(SELECT count(*)::int FROM web_service_operations p WHERE p.schedule_id=s.id) operation_count,
        COALESCE((SELECT jsonb_object_agg(c.status,c.n) FROM (SELECT p.status,count(*)::int n FROM web_service_operations p WHERE p.schedule_id=s.id GROUP BY p.status) c),'{}'::jsonb) operation_status_counts,
        COALESCE((SELECT jsonb_agg(jsonb_build_object('id',p.id,'position',p.position,'description',p.document->>'description','internalNote',p.document->>'internalNote','vehicleId',p.document->>'vehicleId','equipmentId',p.document->>'equipmentId','equipmentUnassigned',p.document->'equipmentUnassigned','equipment',p.document->'equipment','rescheduleCount',jsonb_array_length(COALESCE(p.document->'reschedulingHistory','[]'::jsonb)),'status',p.status,'date',p.document->>'date','time',p.document->>'time','duration',p.document->'duration','calendarId',p.document->>'calendarId','responsibleEmail',p.document->>'responsible','support',COALESCE(p.document->'support','[]'::jsonb),'responsible',COALESCE(NULLIF(u.display_name,''),p.document->>'responsible')) ORDER BY p.document->>'time',p.position) FROM web_service_operations p LEFT JOIN web_user_access u ON u.email=p.document->>'responsible' WHERE p.schedule_id=s.id),'[]'::jsonb) calendar_operations
        FROM web_service_schedules s LEFT JOIN m8_ordens_servico o ON o.company_id=s.company_id AND o.id_m8=s.order_id LEFT JOIN m8_customer_directory customer ON customer.company_id=o.company_id AND customer.person_id=o.cliente_id LEFT JOIN LATERAL (SELECT string_agg(DISTINCT lo.status_lancamento_nome,', ') status_lancamento_nome,string_agg(lo.id_m8::text,', ') id_m8,string_agg(COALESCE(lo.numero_sequencia,lo.id_m8)::text,', ') numero_sequencia FROM web_order_links ol JOIN m8_ordens_servico lo ON lo.company_id=ol.linked_company_id AND lo.id_m8=ol.linked_order_id WHERE ol.company_id=s.company_id AND ol.order_id=s.order_id) linked ON true WHERE s.active AND lower(trim(COALESCE(o.status,''))) NOT IN ('cancelado','cancelada') ORDER BY s.created_at DESC,s.id DESC`,
      )
    ).rows;
    const flowOwners=await flowOwnerRows();
    for(const s of schedules)s.flow_responsible=flowAreaFromRows(flowOwners,s.status_lancamento_id,s.status_lancamento_nome||'');
    await attachOperationWorkshops(schedules);
    await attachPlannedDates(schedules, settings.document);
    return {
      ...base,
      schedules: schedules.map((s) => {
        const counts: Record<string,number> = {};
        for (const operation of s.calendar_operations || []) {
          const status = effectiveOperationStatus(operation.status, {...operation, responsible: operation.responsibleEmail});
          counts[status] = (counts[status] || 0) + 1;
        }
        return {
        ...s,
        operation_status_counts: displayedOperationCounts(s,counts),
        programming_status: displayedScheduleStatus({...s,programming_status:scheduleStatus(counts)}),
        calendar_operations: (s.calendar_operations || []).map((operation: any) => {
          const allocation = operationCalendarAllocation(operation, settings.document.calendars.find((calendar: any) => calendar.id === (operation.calendarId || "standard")));
          return { ...operation, display_status: displayedOperationStatus(s,operation.status), allocation, dates: allocation.length ? allocation.map(day => day.date) : [operation.date || ""] };
        }),
      };}),
    };
  }
  const schedule = (
    await db.query(`SELECT s.*,o.status AS order_status,c.payload->>'municipioNome' AS customer_city,c.payload->>'ufSigla' AS customer_state
      FROM web_service_schedules s
      LEFT JOIN m8_ordens_servico o ON o.company_id=s.company_id AND o.id_m8=s.order_id
      LEFT JOIN m8_customer_directory c ON c.company_id=o.company_id AND c.person_id=o.cliente_id
      WHERE s.id=$1`, [
      id(scheduleId),
    ])
  ).rows[0];
  if (!schedule) throw new ScheduleInputError("Programação não encontrada.");
  if (isCancelledOrder(schedule.order_status)) throw new ScheduleInputError("Não é possível abrir a programação de uma OS cancelada.");
  const timeAdjustmentsAvailable=await timeRequestsAvailable(db);
  const [detail, operations, usage, costs, events, profit, fieldSessions, fieldEvents, timeRequests] = await Promise.all([
    orderDetail(String(schedule.company_id), String(schedule.order_id)),
    db.query(
      "SELECT * FROM web_service_operations WHERE schedule_id=$1 ORDER BY position",
      [scheduleId],
    ),
    db.query("SELECT * FROM web_service_item_usage WHERE schedule_id=$1", [
      scheduleId,
    ]),
    db.query("SELECT * FROM web_service_item_cost WHERE schedule_id=$1", [
      scheduleId,
    ]),
    db.query(
      "SELECT e.*,u.display_name FROM web_service_operation_events e JOIN web_service_operations p ON p.id=e.operation_id LEFT JOIN web_user_access u ON u.email=e.actor WHERE p.schedule_id=$1 ORDER BY e.created_at DESC",
      [scheduleId],
    ),
    db.query(
      "SELECT document FROM web_order_profit WHERE company_id=$1 AND order_id=$2",
      [schedule.company_id, schedule.order_id],
    ),
    db.query("SELECT f.*,u.display_name FROM web_field_sessions f JOIN web_service_operations p ON p.id=f.operation_id LEFT JOIN web_user_access u ON u.email=f.actor WHERE p.schedule_id=$1 ORDER BY f.started_at DESC,f.id",[scheduleId]),
    db.query("SELECT e.id,e.operation_id,e.actor,e.action,e.created_at,e.document,e.latitude,e.longitude FROM web_field_events e JOIN web_service_operations p ON p.id=e.operation_id WHERE p.schedule_id=$1 AND e.action IN ('start_work','start_travel','pause','resume','stop') ORDER BY e.created_at,e.id",[scheduleId]),
    timeAdjustmentsAvailable ? db.query("SELECT r.*,u.display_name reviewer_name,a.display_name actor_name FROM web_field_time_requests r JOIN web_service_operations p ON p.id=r.operation_id LEFT JOIN web_user_access u ON u.email=r.reviewed_by LEFT JOIN web_user_access a ON a.email=r.actor WHERE p.schedule_id=$1 ORDER BY r.created_at DESC",[scheduleId]) : Promise.resolve({rows:[]}),
  ]);
  await attachReportLocations(db, schedule, detail?.order, operations.rows);
  const orderReview=await liveOrderReview(db,operations.rows,await readOrderReview(db,scheduleId));
  const links=(await db.query("SELECT linked_company_id,linked_order_id FROM web_order_links WHERE company_id=$1 AND order_id=$2 AND linked_order_id IS NOT NULL ORDER BY linked_company_id,linked_order_id",[schedule.company_id,schedule.order_id])).rows;
  const linkedDetails=await Promise.all(links.map(async (link:any)=>({company:link.linked_company_id,order:link.linked_order_id,detail:await orderDetail(String(link.linked_company_id),String(link.linked_order_id)),profit:(await db.query("SELECT document FROM web_order_profit WHERE company_id=$1 AND order_id=$2",[link.linked_company_id,link.linked_order_id])).rows[0]?.document||null})));
  const combinedDetail=detail?{...detail,
    materials:await withMaterialMovements(await withPurchaseBalances(combineMultipleOrderItems(detail,linkedDetails,"materials",schedule.company_id,schedule.order_id))),
    services:combineMultipleOrderItems(detail,linkedDetails,"services",schedule.company_id,schedule.order_id).map((item:any)=>({...item,source_profit:item.source_linked?linkedDetails.find(l=>String(l.company)===String(item.item_company)&&String(l.order)===String(item.item_order))?.profit:profit.rows[0]?.document||null}))
  }:detail;
  const forecast = {...schedule, calendar_operations: operations.rows.map(operation => ({...operation.document, position:operation.position, status:operation.status, responsibleEmail:operation.document.responsible}))};
  await attachPlannedDates([forecast], settings.document);
  schedule.planned_date = forecast.planned_date;
  return {
    ...base,
    orderReview,
    schedule,
    detail: combinedDetail,
    reviewMaterials: await withMaterialMovements(await reviewMaterials(db,String(schedule.id),combinedDetail?.materials||[])),
    linked_detail_incomplete: linkedDetails.some(l=>!l.detail?.detail_at),
    removedOperations: (await db.query("SELECT e.id,e.created_at,e.actor,u.display_name,e.details->>'reason' AS reason,e.details->'operation' AS operation FROM web_access_events e LEFT JOIN web_user_access u ON u.email=e.actor WHERE e.event='service_operation_removed' AND e.details->'operation'->>'schedule_id'=$1 ORDER BY e.created_at DESC,e.id DESC",[String(scheduleId)])).rows,
    operations: operations.rows.map(operation => ({...operation, status: effectiveOperationStatus(operation.status, operation.document),display_status:displayedOperationStatus(schedule,effectiveOperationStatus(operation.status,operation.document))})),
    timeAdjustmentsAvailable,
    requests: timeRequests.rows,
    fieldSessions: fieldSessions.rows,
    fieldEvents: fieldEvents.rows,
    usage: usage.rows,
    costs: costs.rows,
    events: events.rows,
    profit: profit.rows[0]?.document || null,
  };
}
export async function scheduleForOrder(company: string, orderId: string) {
  if (!["1", "2", "27404", "29164", "29165"].includes(company)) throw new ScheduleInputError("Empresa inválida.");
  id(orderId);
  const db=database();
  const schedule=(await db.query("SELECT id,active FROM web_service_schedules WHERE company_id=$1 AND order_id=$2",[company,orderId])).rows[0]||null;
  const order=(await db.query("SELECT status FROM m8_ordens_servico WHERE company_id=$1 AND id_m8=$2",[company,orderId])).rows[0];
  const statuses=await historyScheduleStatuses([{company_id:company,id:orderId,status:order?.status||null}]);
  return {schedule,programming:statuses.get(`${company}:${orderId}`)};
}
export async function scheduleTaskLists(email:string){
 const db=database();await access(db,email);return readTaskLists(db);
}
export async function mutateSchedule(b: any, email: string) {
  if (!b || typeof b.action !== "string")
    throw new ScheduleInputError("Ação inválida.");
  const c = await database().connect();
  try {
    await c.query("BEGIN READ WRITE");
    const admin = await access(c, email);
    // Settings and operations serialize to ensure an operation never references a removed definition.
    await c.query("SELECT pg_advisory_xact_lock(728001)");
    const config = (
      await c.query("SELECT * FROM web_service_schedule_settings WHERE id=1")
    ).rows[0];
    if (["task_list_save","task_list_delete","task_list_apply"].includes(b.action)) {
      const result=await mutateTaskList(c,b,email,config.document);
      await c.query("COMMIT");return result;
    }
    if (b.action === "automatic_preview") {
      if(!admin) throw new Forbidden();
      let rules;
      try { rules=validateAutomaticRules({...b.document,enabled:true}); } catch(e) { throw new ScheduleInputError((e as Error).message); }
      const preview = (await c.query(`SELECT count(*)::int AS matching
        FROM m8_ordens_servico o WHERE o.company_id IN(1,2,27404,29164,29165) AND web_schedule_rule_matches(to_jsonb(o),$1::jsonb)`,[JSON.stringify(rules)])).rows[0];
      await c.query("COMMIT");return {preview};
    }
    if (b.action === "settings") {
      if (!admin) throw new Forbidden();
      if (b.version !== config.version)
        throw new ScheduleConflict("Configuração alterada. Atualize a página.");
      let document;
      try {
        document = validateSettings(b.document);
        if(document.customerEmail.bodyHtml)document.customerEmail.bodyHtml=cleanEmailBodyHtml(document.customerEmail.bodyHtml)!;
      } catch (e) {
        throw new ScheduleInputError((e as Error).message);
      }
      // Adding a vehicle or editing a checklist must not rewrite scheduled operations.
      const previous = config.document;
      const changedCalendars = new Set<string>(document.calendars.filter((cal:any) => {
        const old = previous.calendars.find((v:any) => v.id === cal.id);
        return !old || !isDeepStrictEqual(old.week,cal.week) || !isDeepStrictEqual(old.exceptions||[],cal.exceptions||[]);
      }).map((cal:any) => cal.id));
      const removedDefinition = previous.vehicles?.some((v:any)=>!document.vehicles.some((n:any)=>n.id===v.id)) ||
        previous.serviceTypes.some((v:string)=>!document.serviceTypes.includes(v)) ||
        previous.calendars.some((v:any)=>!document.calendars.some((n:any)=>n.id===v.id)) ||
        previous.checklists.some((v:any)=>!document.checklists.some((n:any)=>n.id===v.id));
      const refs = removedDefinition || changedCalendars.size
        ? (await c.query("SELECT * FROM web_service_operations")).rows : [];
      for (const { document: d } of refs)
        if (
          (d.vehicleId &&
            !document.vehicles.some((v: any) => v.id === d.vehicleId)) ||
          (d.serviceType && !document.serviceTypes.includes(d.serviceType)) ||
          (d.calendarId &&
            !document.calendars.some((v: any) => v.id === d.calendarId)) ||
          (d.checklistId &&
            !document.checklists.some((v: any) => v.id === d.checklistId))
        )
          throw new ScheduleInputError(
            "Não remova configurações utilizadas por operações.",
          );
      const result = (
        await c.query(
          "UPDATE web_service_schedule_settings SET document=$1,version=version+1,updated_at=now(),updated_by=$2 WHERE id=1 RETURNING *",
          [JSON.stringify(document), email],
        )
      ).rows[0];
      for (const o of refs)
        if (["pending", "planning", "scheduled"].includes(o.status) && changedCalendars.has(o.document.calendarId)) {
          const ends = calendarEnd(
            o.document,
            document.calendars.find(
              (cal: any) => cal.id === o.document.calendarId,
            ),
          );
          if ((o.ends_at ? new Date(o.ends_at).toISOString() : null) === ends) continue;
          await c.query(
            "UPDATE web_service_operations SET ends_at=$2,version=version+1,updated_at=now(),updated_by=$3 WHERE id=$1",
            [o.id, ends, email],
          );
        }
      await audit(c, email, "service_schedule_settings", {
        before: config.document,
        after: document,
      });
      await c.query("COMMIT");
      return { settings: result };
    }
    if (b.action === "include" || b.action === "remove_schedule") {
      const company = String(b.company);
      if (!["1", "2", "27404", "29164", "29165"].includes(company))
        throw new ScheduleInputError("Empresa inválida.");
      id(b.orderId);
      let orderRow=(await c.query("SELECT id_m8,status FROM m8_ordens_servico WHERE company_id=$1 AND id_m8=$2 FOR SHARE",[company,b.orderId])).rows[0];
      if(!orderRow&&b.action==='include'){
        await ensureCreatedOrderProjection(company,b.orderId,c);
        orderRow=(await c.query("SELECT id_m8,status FROM m8_ordens_servico WHERE company_id=$1 AND id_m8=$2 FOR SHARE",[company,b.orderId])).rows[0];
      }
      if(!orderRow)throw new ScheduleInputError("OS não encontrada.");
      if(b.action === "include" && isCancelledOrder(orderRow.status))throw new ScheduleInputError("Não é possível programar uma OS cancelada.");
      if (b.action === "remove_schedule") {
        if((await c.query("SELECT 1 FROM web_field_sessions f JOIN web_service_operations p ON p.id=f.operation_id JOIN web_service_schedules s ON s.id=p.schedule_id WHERE s.company_id=$1 AND s.order_id=$2 AND f.state<>'finished'",[company,b.orderId])).rows.length)throw new ScheduleInputError("Finalize os apontamentos ativos antes de remover a programação.");
        const schedule = (await c.query("UPDATE web_service_schedules SET active=false WHERE company_id=$1 AND order_id=$2 RETURNING *", [company,b.orderId])).rows[0];
        if (!schedule) throw new ScheduleInputError("Programação não encontrada.");
        await audit(c,email,"service_schedule_removed",{schedule});
        await c.query("COMMIT");
        return {schedule};
      }
      let schedule = (
        await c.query(
          "INSERT INTO web_service_schedules(company_id,order_id,created_by) VALUES($1,$2,$3) ON CONFLICT DO NOTHING RETURNING *",
          [company, b.orderId, email],
        )
      ).rows[0];
      if (schedule) {
        for (let position = 1; position <= 1; position++) {
          const created = await c.query(
            "INSERT INTO web_service_operations(id,schedule_id,position,document,updated_by) VALUES($1,$2,$3,$4,$5) RETURNING *",
            [
              randomUUID(),
              schedule.id,
              position,
              JSON.stringify(await defaultOperation(c,company,b.orderId)),
              email,
            ],
          );
          const operation=created.rows[0];
          await audit(c,email,'service_operation_created',{operation:operation.id,scheduleId:String(schedule.id),company:schedule.company_id,order:schedule.order_id,after:operation});
        }
        await audit(c, email, "service_schedule_included", { schedule });
      } else
        schedule = (
          await c.query(
            "SELECT * FROM web_service_schedules WHERE company_id=$1 AND order_id=$2",
            [company, b.orderId],
          )
        ).rows[0];
      if (!schedule.active) {
        schedule = (await c.query("UPDATE web_service_schedules SET active=true WHERE id=$1 RETURNING *",[schedule.id])).rows[0];
        await audit(c,email,"service_schedule_restored",{schedule});
      }
      const order = (await c.query("SELECT to_jsonb(o)->>'numero_sequencia' AS numero_sequencia FROM m8_ordens_servico o WHERE company_id=$1 AND id_m8=$2", [company,b.orderId])).rows[0];
      await c.query("COMMIT");
      return { schedule: {...schedule, numero_sequencia: order?.numero_sequencia} };
    }
    const schedule = (
      await c.query(
        "SELECT * FROM web_service_schedules WHERE id=$1 FOR UPDATE",
        [id(b.scheduleId)],
      )
    ).rows[0];
    if (!schedule) throw new ScheduleInputError("Programação não encontrada.");
    if (b.action === "order_review") {
      if(!admin)throw new Forbidden();
      let result;
      try{result=await concludeOrderReview(c,schedule,config.document,email,b);}catch(e){throw new ScheduleInputError((e as Error).message);}
      await c.query("COMMIT");return result;
    }
    if (b.action === "add_operation") {
      const result = (
        await c.query(
          "INSERT INTO web_service_operations(id,schedule_id,position,document,updated_by) SELECT $1,$2,coalesce(max(position),0)+1,$3,$4 FROM web_service_operations WHERE schedule_id=$2 RETURNING *",
          [randomUUID(), schedule.id, JSON.stringify(await defaultOperation(c,schedule.company_id,schedule.order_id)), email],
        )
      ).rows[0];
      await audit(c, email, "service_operation_created", {
        operation: result.id, scheduleId: String(schedule.id), company: schedule.company_id, order: schedule.order_id, after: result,
      });
      await c.query("COMMIT");
      return { operation: result };
    }
    if (["usage", "service_cost"].includes(b.action)) {
      id(b.itemId);
      const itemCompany = String(b.item_company ?? schedule.company_id), itemOrder = String(b.item_order ?? schedule.order_id);
      id(itemOrder);
      if(itemCompany !== String(schedule.company_id) || itemOrder !== String(schedule.order_id)) {
        const allowed = (await c.query("SELECT 1 FROM web_order_links WHERE company_id=$1 AND order_id=$2 AND linked_company_id=$3 AND linked_order_id=$4 FOR SHARE",[schedule.company_id,schedule.order_id,itemCompany,itemOrder])).rows.length;
        if(!allowed) throw new ScheduleInputError("O item não pertence à OS nem à OS vinculada.");
      }
      const table = b.action === "usage" ? "m8_os_produtos" : "m8_os_servicos";
      const item = (
        await c.query(
          `SELECT * FROM ${table} WHERE company_id=$1 AND ordem_servico_id=$2 AND id_m8=$3`,
          [itemCompany, itemOrder, b.itemId],
        )
      ).rows[0];
      if (!item || item.esta_excluido === true)
        throw new ScheduleInputError("Item não disponível nesta OS.");
      if (
        b.action === "usage" &&
        !admin &&
        !(
          await c.query(
            "SELECT id FROM web_service_operations WHERE schedule_id=$1 AND (document->>'responsible'=$2 OR document->'support' ? $2) AND status<>'completed'",
            [schedule.id, email],
          )
        ).rows.length
      )
        throw new Forbidden();
      const target =
        b.action === "usage"
          ? "web_service_item_usage"
          : "web_service_item_cost";
      const old = (
        await c.query(
          `SELECT * FROM ${target} WHERE schedule_id=$1 AND item_id=$2 AND item_company=$3 AND item_order=$4 FOR UPDATE`,
          [schedule.id, b.itemId, itemCompany, itemOrder],
        )
      ).rows[0];
      if ((old?.version ?? null) !== b.version)
        throw new ScheduleConflict("Item alterado. Atualize a página.");
      if (b.action === "usage" && !admin && old?.operation_id && Number(old.withdrawn || 0) > 0 && amount(b.withdrawn) !== Number(old.withdrawn))
        throw new ScheduleInputError("Esta peça está retirada em uma operação. Faça a devolução pela conferência de peças da operação de origem.");
      if (b.action === "usage" && Array.isArray(old?.allocations) && amount(b.withdrawn) !== Number(old.withdrawn))
        throw new ScheduleInputError("As retiradas são controladas por operação. Ajuste ou devolva a quantidade na conferência da operação de origem.");
      let result;
      if (b.action === "usage")
        result = (
          await c.query(
            "INSERT INTO web_service_item_usage(schedule_id,item_id,withdrawn,used,updated_by,item_company,item_order) VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(schedule_id,item_company,item_order,item_id) DO UPDATE SET withdrawn=$3,used=$4,updated_by=$5,updated_at=now(),version=web_service_item_usage.version+1 RETURNING *",
            [schedule.id, b.itemId, amount(b.withdrawn), amount(b.used), email,itemCompany,itemOrder],
          )
        ).rows[0];
      else
        result = (
          await c.query(
            "INSERT INTO web_service_item_cost(schedule_id,item_id,cost,updated_by,item_company,item_order) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(schedule_id,item_company,item_order,item_id) DO UPDATE SET cost=$3,updated_by=$4,version=web_service_item_cost.version+1 RETURNING *",
            [schedule.id, b.itemId, amount(b.cost), email,itemCompany,itemOrder],
          )
        ).rows[0];
      await audit(c, email, "service_schedule_" + b.action, {
        schedule_id: schedule.id,
        item_id: b.itemId,
        before: old,
        after: result,
      });
      await c.query("COMMIT");
      return { item: result };
    }
    const operation = (
      await c.query(
        "SELECT * FROM web_service_operations WHERE id=$1 AND schedule_id=$2 FOR UPDATE",
        [uuid(b.operationId), schedule.id],
      )
    ).rows[0];
    if (!operation) throw new ScheduleInputError("Operação não encontrada.");
    if (operation.version !== b.version)
      throw new ScheduleConflict(
        "Operação alterada por outro usuário. Atualize a página.",
      );
    if (operation.status === "completed")
      throw new ScheduleInputError("Operação concluída não pode ser alterada.");
    if(b.action==='material_return'){
      if(!admin)throw new Forbidden();
      let result;
      try{result=await plannerMaterialReturn(c,schedule,operation,b,email);}catch(e){
        if(e instanceof MaterialReturnConflict)throw new ScheduleConflict(e.message);
        if(e instanceof MaterialReturnInputError)throw new ScheduleInputError(e.message);
        throw e;
      }
      await c.query('COMMIT');return result;
    }
    if(b.action==='operation_duration'){
      if(operation.status==='reviewed')throw new ScheduleInputError('Operação revisada não pode ser alterada. Volte para edição antes de modificar os campos.');
      const duration=b.duration;
      if(duration!==null&&(typeof duration!=='number'||!Number.isFinite(duration)||duration<0||duration>10000||Math.abs(Math.round(duration*1000)-duration*1000)>0.000001))throw new ScheduleInputError('Duração inválida. Informe de 0 a 10000 horas, com até três casas decimais.');
      const document={...operation.document,duration};
      let ends;
      try{ends=calendarEnd(document,config.document.calendars.find((calendar:any)=>calendar.id===(document.calendarId||'standard')));}catch(e){throw new ScheduleInputError((e as Error).message);}
      const result=(await c.query("UPDATE web_service_operations SET document=$2,ends_at=$3,version=version+1,updated_at=now(),updated_by=$4 WHERE id=$1 RETURNING *",[operation.id,JSON.stringify(document),ends,email])).rows[0];
      await audit(c,email,'service_schedule_operation_duration',{operation_id:operation.id,before:operation.document.duration,after:duration});
      await c.query('COMMIT');return {operation:result};
    }
    if(b.action==='recall'){
      if(!admin)throw new Forbidden();
      let result;
      try{result=await recallOperation(c,operation,email,b);}catch(e){throw new ScheduleInputError((e as Error).message);}
      await c.query('COMMIT');return {operation:result};
    }
    if(b.action==='report_reopen'){
      let result;
      try{result=await reopenReport(c,operation,email,admin);}catch(e){throw new ScheduleInputError((e as Error).message);}
      await handoffOperation(c,result,schedule,email,result.status==='awaiting_review'?'review':'execution');
      await c.query("UPDATE web_service_schedules SET release_kind=NULL WHERE id=$1",[schedule.id]);
      await c.query('COMMIT');return {operation:result};
    }
    if(b.action==='review_equipment'){
      if(!admin)throw new Forbidden();
      if(operation.status!=='awaiting_review'||operation.document.checklistRun?.reviewApplied)throw new ScheduleInputError('O equipamento só pode ser alterado antes de concluir a revisão.');
      if(pendingTechnicianClosures(operation.document).length)throw new ScheduleInputError('Aguarde o encerramento de todos os técnicos.');
      const equipmentId=b.equipmentId;
      if(typeof equipmentId!=='string'||equipmentId!==''&&!/^[1-9]\d{0,17}$/.test(equipmentId))throw new ScheduleInputError('Selecione um equipamento válido ou a opção sem equipamento específico.');
      const equipment=equipmentId?(await c.query('SELECT equipment_id::text,name,serial FROM m8_equipment_catalog WHERE equipment_id=$1 AND present FOR SHARE',[equipmentId])).rows[0]:null;
      if(equipmentId&&!equipment)throw new ScheduleInputError('Equipamento não encontrado ou indisponível.');
      const document={...operation.document,equipmentId,equipmentUnassigned:!equipmentId,equipment:equipment||undefined};
      if(document.checklistRun)document.checklistRun={...document.checklistRun,equipmentId};
      const result=(await c.query('UPDATE web_service_operations SET document=$2,version=version+1,updated_at=now(),updated_by=$3 WHERE id=$1 RETURNING *',[operation.id,JSON.stringify(document),email])).rows[0];
      await c.query('INSERT INTO web_service_operation_events(operation_id,action,actor,description) VALUES($1,$2,$3,$4)',[operation.id,b.action,email,equipment?`Equipamento corrigido na revisão: ${equipmentId} - ${equipment.name}`:'Revisão definida sem equipamento; horímetro permanece somente no relatório']);
      await audit(c,email,'service_schedule_review_equipment',{operation_id:operation.id,before:{equipmentId:operation.document.equipmentId,equipmentUnassigned:operation.document.equipmentUnassigned},after:{equipmentId,equipmentUnassigned:!equipmentId},meterDate:document.checklistRun?.meterDate});
      await c.query('COMMIT');return {operation:result};
    }
    if(b.action==='checklist_review_save'){
      if(!admin)throw new Forbidden();
      if(!Array.isArray(b.stages)||(!b.stages.length&&b.executorName===undefined)||b.stages.length>100||new Set(b.stages.map((s:any)=>s.stageId)).size!==b.stages.length)throw new ScheduleInputError('Etapas inválidas.');
      if(operation.status!=='awaiting_review')throw new ScheduleInputError('Somente operações aguardando revisão podem ser corrigidas.');
      if(pendingTechnicianClosures(operation.document).length)throw new ScheduleInputError('Aguarde o encerramento da operação por todos os técnicos.');
      if(b.executorName!==undefined&&(typeof b.executorName!=='string'||!b.executorName.trim()||b.executorName.trim().length>160))throw new ScheduleInputError('Informe o nome do técnico executante, com até 160 caracteres.');
      let result=operation;
      if(b.executorName!==undefined){
        if(!operation.document.checklistRun)throw new ScheduleInputError('Relatório não encontrado.');
        const before=operation.document.checklistRun.reportExecutorName||null,after=b.executorName.trim();
        const document={...operation.document,checklistRun:{...operation.document.checklistRun,reportExecutorName:after}};
        result=(await c.query('UPDATE web_service_operations SET document=$2,version=version+1,updated_at=now(),updated_by=$3 WHERE id=$1 RETURNING *',[operation.id,JSON.stringify(document),email])).rows[0];
        await c.query('INSERT INTO web_service_operation_events(operation_id,action,actor,description) VALUES($1,$2,$3,$4)',[operation.id,'review_executor',email,`Nome do executante corrigido na revisão: ${after}`]);
        await audit(c,email,'service_schedule_review_executor',{operation_id:operation.id,before,after});
      }
      try{for(const stage of b.stages)result=await updateChecklist(c,{...stage,action:'checklist_review_save'},result,schedule,config.document,email,true);}
      catch(e){throw new ScheduleInputError((e as Error).message);}
      await c.query('COMMIT');return {operation:result};
    }
    if (b.action.startsWith("checklist_")) {
      let result;
      try {result=await updateChecklist(c,b,operation,schedule,config.document,email,admin);}
      catch(e){throw new ScheduleInputError((e as Error).message);}
      await c.query("COMMIT");return {operation:result};
    }
    if (b.action === "remove_operation") {
      const reason=typeof b.reason==='string'?b.reason.trim():'';
      if(reason.length<3||reason.length>2000)throw new ScheduleInputError('Informe o motivo da exclusão, de 3 a 2000 caracteres.');
      if (!["pending", "planning", "scheduled"].includes(operation.status))
        throw new ScheduleInputError(
          "Não é possível remover uma operação em execução ou revisão.",
        );
      if((await c.query("SELECT 1 FROM web_field_sessions WHERE operation_id=$1 AND state<>'finished'",[operation.id])).rows.length)
        throw new ScheduleInputError('Encerre os apontamentos em aberto antes de excluir a operação.');
      if(!operation.document.checklistReturn && (await c.query("SELECT 1 FROM web_field_events WHERE operation_id=$1 UNION ALL SELECT 1 FROM web_field_sessions WHERE operation_id=$1 UNION ALL SELECT 1 FROM web_field_material_checks WHERE operation_id=$1 UNION ALL SELECT 1 FROM web_field_time_requests WHERE operation_id=$1 UNION ALL SELECT 1 FROM web_service_item_usage WHERE operation_id=$1 LIMIT 1",[operation.id])).rows.length)
        throw new ScheduleInputError('Retorne a operação ao planejamento antes de excluir: existem registros técnicos vinculados.');
      if(operation.document.checklistReturn){
        if(!admin)throw new Forbidden();
        if(outstandingOperationMaterials((await c.query("SELECT * FROM web_service_item_usage WHERE schedule_id=$1",[schedule.id])).rows,operation.id).length)
          throw new ScheduleInputError('Há peças com saldo retirado nesta operação. Abra Revisar operações → Peças e registre as devoluções pendentes, incluindo itens fora da lista atual da OS.');
        if((await c.query("SELECT 1 FROM web_field_time_requests WHERE operation_id=$1 AND status='pending' AND (to_jsonb(web_field_time_requests)->>'applied_at') IS NULL",[operation.id])).rows.length)
          throw new ScheduleInputError('Analise as solicitações de apontamento pendentes antes de excluir a operação.');
        const records:any={};
        for(const table of ['web_field_time_requests','web_field_events','web_field_sessions','web_field_material_checks'])
          records[table]=(await c.query(`SELECT * FROM ${table} WHERE operation_id=$1`,[operation.id])).rows;
        await audit(c,email,'returned_operation_records_archived',{operationId:operation.id,...records});
        for(const table of ['web_field_time_requests','web_field_events','web_field_sessions','web_field_material_checks'])
          await c.query(`DELETE FROM ${table} WHERE operation_id=$1`,[operation.id]);
        await c.query('UPDATE web_service_item_usage SET operation_id=NULL WHERE operation_id=$1',[operation.id]);
      }
      const tasks=(await c.query("SELECT * FROM web_tasks WHERE id IN(SELECT task_id FROM web_service_operation_workflows WHERE operation_id=$1) OR source_key=$2 FOR UPDATE",[operation.id,'manual:schedule-operation:'+operation.id])).rows;
      await audit(c, email, "service_operation_removed", {
        reason, tasks,
        operation,
        events: (
          await c.query(
            "SELECT * FROM web_service_operation_events WHERE operation_id=$1",
            [operation.id],
          )
        ).rows,
      });
      await c.query(
        "DELETE FROM web_service_operation_events WHERE operation_id=$1",
        [operation.id],
      );
      await c.query('DELETE FROM web_service_operation_workflows WHERE operation_id=$1',[operation.id]);
      await c.query("DELETE FROM web_service_operations WHERE id=$1", [
        operation.id,
      ]);
      // Close tasks only after detaching the deleted operation. The review guard
      // must continue blocking premature completion of existing operations.
      for(const task of tasks){
        await c.query("UPDATE web_tasks SET status='completed',source_resolved=true,kanban_column=NULL,completed_at=COALESCE(completed_at,now()),version=version+1,updated_by=$2,updated_at=now() WHERE id=$1",[task.id,email]);
        await c.query("INSERT INTO web_task_notes(task_id,title,description,automatic,created_by,created_name) VALUES($1,'Operação excluída',$2,true,$3,COALESCE((SELECT display_name FROM web_user_access WHERE email=$3),$3))",[task.id,'Tarefa encerrada pela exclusão da operação '+operation.position+'. Motivo: '+reason,email]);
      }
      await c.query("COMMIT");
      return { removed: operation.id };
    }
    let document = operation.document,
      status = operation.status,
      ends = operation.ends_at,
      hours = null;
    const assigned =
      document.responsible === email || document.support?.includes(email);
    if (b.action === "dispatch") {
      if(!admin) throw new Forbidden();
      if(document.vehicleId&&!config.document.vehicles?.some((v:any)=>v.id===document.vehicleId))throw new ScheduleInputError("O veículo selecionado não está mais cadastrado. Selecione outro ou deixe o campo em branco.");
      if(status!=="scheduled" || !document.responsible || !document.date || !document.time) throw new ScheduleInputError("Salve a data, a hora e o responsável antes de enviar a operação.");
      const enabled=(await c.query("SELECT email FROM web_user_access WHERE enabled AND email=$1",[document.responsible])).rows.length;
      if(!enabled)throw new ScheduleInputError("O responsável precisa estar ativo.");
      if(!document.equipmentId&&!document.equipmentLocked&&!document.equipmentUnassigned){
        const initial=await defaultOperation(c,schedule.company_id,schedule.order_id);
        if(initial.equipmentId)document={...document,equipmentId:initial.equipmentId,equipment:initial.equipment};
      }
      document={...document,equipmentLocked:true,firstSentAt:document.firstSentAt || operation.sent_at || new Date().toISOString()};
      if(document.checklistReturn&&!document.checklistId)throw new ScheduleInputError("Selecione o checklist corrigido antes de reenviar.");
      if(!document.checklistId)throw new ScheduleInputError("Selecione um checklist antes de enviar a operação ao técnico.");
      if(!config.document.checklists.some((v:any)=>v.id===document.checklistId))throw new ScheduleInputError("O checklist selecionado não está mais cadastrado. Selecione outro antes de enviar.");
      if(document.checklistId&&!document.checklistRun){
        const template=config.document.checklists.find((v:any)=>v.id===document.checklistId);
        if(!template)throw new ScheduleInputError("Checklist não encontrado.");
        const now=new Date().toISOString();
        document={...document,checklistRun:{template:structuredClone(template),equipmentId:'',meterDate:'',stages:Object.fromEntries(stagesOf(template).map(s=>[s.id,{status:'released',answers:{},releasedAt:now,releasedBy:email}]))}};
      }
      if(document.checklistRun){
        const run=structuredClone(document.checklistRun);
        for(const stage of stagesOf(run.template))if(!run.stages[stage.id]||run.stages[stage.id].status==='pending')run.stages[stage.id]={...run.stages[stage.id],status:'released',answers:run.stages[stage.id]?.answers||{},releasedAt:new Date().toISOString(),releasedBy:email};
        document={...document,checklistRun:run};
      }
      await c.query("UPDATE web_service_operations SET sent_at=now() WHERE id=$1",[operation.id]);
      document={...document};delete document.checklistReturn;
      if(document.checklistRun){document.checklistRun={...document.checklistRun};delete document.checklistRun.reportReturnedAt;}
      status="awaiting_execution";
    } else if (b.action === "operation") {
      try{validateResponsibleChange(operation,b.document,b.confirmResponsibleChange);}catch(e){throw new ScheduleInputError((e as Error).message);}
      if(equipmentSelectionLocked(operation) &&
        ((b.document?.equipmentId||'')!==(operation.document.equipmentId||'') || (b.document?.equipmentUnassigned===true)!==(operation.document.equipmentUnassigned===true)))
        throw new ScheduleInputError('O equipamento não pode ser alterado após o envio ao técnico.');
      if (["awaiting_review", "reviewed"].includes(status))
        throw new ScheduleInputError("A operação está em revisão.");
      const users = (
        await c.query("SELECT email,job_title,enabled FROM web_user_access")
      ).rows;
      try {
        const replacing=!!operation.document.checklistRun && b.document.checklistId !== operation.document.checklistId;
        if(replacing && (!operation.document.checklistReturn || operation.sent_at))throw Error("Devolva a operação ao planejamento antes de substituir o checklist.");
        if(replacing && b.confirmChecklistReplacement!==true)throw Error("A substituição apagará o preenchimento e as fotos do relatório. Confirme para continuar.");
        if(operation.sent_at && (b.document.responsible!==operation.document.responsible || JSON.stringify(b.document.support)!==JSON.stringify(operation.document.support) || b.document.vehicleId!==operation.document.vehicleId) && (await c.query("SELECT 1 FROM web_field_sessions WHERE operation_id=$1 AND state<>'finished'",[operation.id])).rows.length)throw Error("Finalize os apontamentos ativos antes de alterar a equipe ou o veículo.");
        const checked = validateOperation({...b.document, checklistRun: replacing ? undefined : operation.document.checklistRun}, config.document, users);
        const equipmentId=checked.document.equipmentId;
        if(equipmentSelectionLocked(operation) && (equipmentId!==(operation.document.equipmentId||'') || checked.document.equipmentUnassigned!==(operation.document.equipmentUnassigned===true)))
          throw Error('O equipamento não pode ser alterado após o envio ao técnico ou registro de leitura.');
        checked.document.equipmentLocked=equipmentSelectionLocked(operation);
        if(checked.document.checklistRun&&(equipmentId!==(operation.document.equipmentId||'')||checked.document.equipmentUnassigned!==(operation.document.equipmentUnassigned===true))&&operation.document.checklistRun?.equipmentId){
          checked.document.checklistRun={...checked.document.checklistRun,equipmentId};
        }
        if(equipmentId){
          const equipment=(await c.query('SELECT equipment_id::text,name,serial FROM m8_equipment_catalog WHERE equipment_id=$1 AND present FOR SHARE',[equipmentId])).rows[0];
          if(!equipment)throw Error('Selecione um equipamento ativo cadastrado.');
          checked.document.equipment={...equipment,...(equipmentId===operation.document.equipmentId && operation.document.equipment?.label?{label:operation.document.equipment.label}:{})};
        }
        if(replacing)await c.query("DELETE FROM web_service_checklist_photos WHERE operation_id=$1",[operation.id]);
        document = withRescheduling(operation, {...checked.document,requireTechnicianClosure:operation.document.requireTechnicianClosure,technicianClosures:operation.document.technicianClosures,...(operation.document.checklistReturn?{checklistReturn:operation.document.checklistReturn}:{})}, b.rescheduling, email);
        if(operation.sent_at)document=initializeChecklist(document,config.document.checklists,email);
        ends = checked.ends_at;
      } catch (e) {
        throw new ScheduleInputError((e as Error).message);
      }
      if (["pending", "planning", "scheduled"].includes(status))
        status = planningStatus(document);
      if (
        JSON.stringify(document.checked) !==
        JSON.stringify(operation.document.checked)
      ) {
        if (!admin && !assigned) throw new Forbidden();
        status = "executing";
      }
    } else if (b.action === "work_log" || b.action === "activity") {
      if (!admin && !assigned) throw new Forbidden();
      if (["awaiting_review", "reviewed"].includes(status))
        throw new ScheduleInputError("Operação já finalizada.");
      if(reportSubmission(operation.document.checklistRun))throw new ScheduleInputError('Relatório enviado. Devolva o relatório antes de novos apontamentos.');
      if (b.action === "work_log") {
        hours = amount(b.hours, 10000);
        if (!hours)
          throw new ScheduleInputError("Informe horas maiores que zero.");
      }
      status = "executing";
    } else if (["finish_partial", "finish_full"].includes(b.action)) {
      if (!admin && document.responsible !== email) throw new Forbidden();
      if (status !== "executing")
        throw new ScheduleInputError("Inicie a execução antes de finalizar.");
      if(b.action === "finish_full" && document.checklistId) {
        const run=document.checklistRun;
        const template=run?.template || config.document.checklists.find((t:any)=>t.id===document.checklistId);
        if(template?.stages) {
          try { document={...document,checklistRun:prepareChecklistSubmission(run,email,document)}; }
          catch(e){throw new ScheduleInputError((e as Error).message);}
        }
      }
      if(operation.sent_at && (await c.query("SELECT 1 FROM web_field_sessions WHERE operation_id=$1 AND state<>'finished'",[operation.id])).rows.length)throw new ScheduleInputError("Finalize os apontamentos da equipe antes de enviar a operação.");
      if(b.action=== "finish_full" && pendingTechnicianClosures(document).length)throw new ScheduleInputError("Aguarde o encerramento da operação por todos os técnicos.");
      status = b.action === "finish_full" ? "awaiting_review" : "executing";
    } else if (b.action === "review") {
      if(pendingTechnicianClosures(document).length)throw new ScheduleInputError("Aguarde o encerramento da operação por todos os técnicos antes de revisar o relatório.");
      if (!admin) throw new Forbidden();
      if (status !== "awaiting_review")
        throw new ScheduleInputError("A operação ainda não aguarda revisão.");
      try { document=await reviewChecklist(c,operation,schedule,config.document,email,b.confirmLowerMeter); }
      catch(e){throw new ScheduleInputError((e as Error).message);}
      status = "reviewed";
    } else if (b.action === "complete") {
      if (!admin) throw new Forbidden();
      if (status !== "reviewed")
        throw new ScheduleInputError("Revise a operação antes de concluir.");
      status = "completed";
    } else throw new ScheduleInputError("Ação inválida.");
    if(b.action==='operation' && readyForReviewAfterClosures({status,document},false)){
      const active=(await c.query("SELECT 1 FROM web_field_sessions WHERE operation_id=$1 AND state<>'finished' LIMIT 1",[operation.id])).rows.length>0;
      if(!active)status='awaiting_review';
    }
    const result = (
      await c.query(
        "UPDATE web_service_operations SET document=$2,status=$3,ends_at=$4,version=version+1,updated_at=now(),updated_by=$5 WHERE id=$1 RETURNING *",
        [operation.id, JSON.stringify(document), status, ends, email],
      )
    ).rows[0];
    if (
      typeof b.description !== "undefined" &&
      (typeof b.description !== "string" || b.description.length > 2000)
    )
      throw new ScheduleInputError("Observação limitada a 2.000 caracteres.");
    await c.query(
      "INSERT INTO web_service_operation_events(operation_id,action,hours,actor,description) VALUES($1,$2,$3,$4,$5)",
      [operation.id, b.action, hours, email, b.description || ""],
    );
    await audit(c, email, "service_operation_" + b.action, {
      id: operation.id,
      before: operation,
      after: result,
    });
    if(b.action==='operation'){
      if(result.status==='awaiting_review' && operation.status==='executing'){
        await handoffOperation(c,result,schedule,email,'review');
        await c.query('UPDATE web_service_schedules SET release_kind=NULL WHERE id=$1',[schedule.id]);
      }else if(changesDispatchedResponsible(operation,document))
        await handoffOperation(c,result,schedule,email,'execution',undefined,false);
      await notifyOperationTeamChange(c,operation,result,schedule);
    }
    if(['dispatch','finish_full','review'].includes(b.action)){
      await handoffOperation(c,result,schedule,email,b.action==='dispatch'?'execution':b.action==='finish_full'?'review':'reviewed');
      await c.query('UPDATE web_service_schedules SET release_kind=NULL WHERE id=$1',[schedule.id]);
    }
    await c.query(
      `INSERT INTO web_task_notes(task_id,title,description,automatic,created_by,created_name) SELECT id,'Operação da OS atualizada',$3,false,$4,coalesce((SELECT display_name FROM web_user_access WHERE email=$4),'Usuário') FROM web_tasks WHERE order_company=$1 AND order_id=$2 AND status<>'completed'`,
      [
        schedule.company_id,
        schedule.order_id,
        `Operação ${operationNumber(operation.position)}: ${document.description || "Sem descrição"}. Ação: ${b.action}.`,
        email,
      ],
    );
    await c.query(
      "UPDATE web_tasks SET version=version+1,updated_at=now(),updated_by=$3 WHERE order_company=$1 AND order_id=$2 AND status<>'completed'",
      [schedule.company_id, schedule.order_id, email],
    );
    await c.query("COMMIT");
    return { operation: result, ...(b.action === "dispatch" && !document.vehicleId ? {warning:"Operação enviada ao técnico sem veículo programado. O técnico deverá informar o veículo utilizado no atendimento."} : {}) };
  } catch (e) {
    await c.query("ROLLBACK");
    throw e;
  } finally {
    c.release();
  }
}
