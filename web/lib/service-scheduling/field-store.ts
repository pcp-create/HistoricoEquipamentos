import {attachReportLocations} from "./report-location-store";
import {equipmentWarranty} from '../equipment/warranty';
import {materialCheckReplay,canReplayInitialMaterialMovement} from './material-check-replay';
import {pendingTechnicianClosures,technicianTimeChangesLocked} from './execution-locks';
import {occurrencesForEquipment,operationOccurrenceEquipment} from "../equipment-occurrences/store";
import {handoffOperation} from './workflow';
import {beginTeam,syncTeam,teamController,teamSessionsAvailable} from "./team-sessions";
import {validateRunAlertComments} from './checklists';
import { offlineTime } from "./offline-action";
import {requireReportActivity} from './report-activity';
import "server-only";
import { warehouseDeliveryTotals } from "../warehouse/store";
import { randomUUID } from "node:crypto";
import { database } from "../db";
import { Forbidden } from "../auth";
import { combineMultipleOrderItems } from "./linked-items";
import {replayLocation} from "./replay-location";
import { odometer, sessionTotals } from "./field-model";
import { updateChecklist, prepareChecklistSubmission } from "./checklist-store";
import { materialBalance, materialQuantity } from "./material-balance";
import { calendarEnd, planningStatus } from "./model";
import { reportSubmission, stagesOf } from "./checklists";
function estimatedEnd(document: any, settings: any) {
  try {
    return calendarEnd(document, settings.calendars?.find((calendar: any) =>
      calendar.id === (document.calendarId || document.calendar_id || "standard")));
  } catch { return null; }
}
export class FieldError extends Error {}
const assigned =
  "(p.document->>'responsible'=$1 OR p.document->'support' ? $1)";
const key = (i: any) =>
  `${i.item_company}:${i.item_order}:${i.id_m8 ?? i.item_id}`;
async function confirmedVehicle(c:any,operationId:string,actor:string,planned?:string){
  const event=(await c.query("SELECT document->>'vehicleId' vehicle_id FROM web_field_events WHERE operation_id=$1 AND actor=$2 AND action='info_read' ORDER BY created_at DESC,id DESC LIMIT 1",[operationId,actor])).rows[0];
  return event ? event.vehicle_id||null : planned||null;
}
async function user(c: any, email: string) {
  const profile=(await c.query("SELECT display_name,job_title FROM web_user_access WHERE email=$1 AND enabled",[email])).rows[0];
  if(!profile)throw new Forbidden();
  return profile;
}
async function materials(c: any, s: any) {
  const links = (
    await c.query(
      "SELECT linked_company_id,linked_order_id FROM web_order_links WHERE company_id=$1 AND order_id=$2 AND linked_company_id IS NOT NULL AND linked_order_id IS NOT NULL",
      [s.company_id, s.order_id],
    )
  ).rows;
  const origins = [
    { company: s.company_id, order: s.order_id },
    ...links.map((link:any)=>({company:link.linked_company_id,order:link.linked_order_id})),
  ];
  const raw = await Promise.all(
    origins.map(async (v) => ({
      order: {},
      materials: (
        await c.query(
          "SELECT id_m8::text,produto_id::text,produto_nome,quantidade,unidade_nome,esta_excluido,aprovado FROM m8_os_produtos WHERE company_id=$1 AND ordem_servico_id=$2",
          [v.company, v.order],
        )
      ).rows,
    })),
  );
  const items=combineMultipleOrderItems(raw[0],origins.slice(1).map((origin:any,index:number)=>({...origin,detail:raw[index+1]})),"materials",s.company_id,s.order_id);
  const usage = (
    await c.query(
      `SELECT i.*,u.display_name,o.position,
        COALESCE(withdrawal.actor,i.updated_by) AS withdrawn_by,
        COALESCE(withdrawer.display_name,u.display_name) AS withdrawn_name,
        COALESCE(withdrawal.created_at,i.updated_at) AS withdrawn_at
       FROM web_service_item_usage i
       LEFT JOIN web_user_access u ON u.email=i.updated_by
       LEFT JOIN web_service_operations o ON o.id=i.operation_id
       LEFT JOIN LATERAL (
         SELECT e.actor,e.created_at FROM web_field_events e
         WHERE e.operation_id=i.operation_id AND e.action='materials'
         AND EXISTS (SELECT 1 FROM jsonb_array_elements(e.document->'changes') change
           WHERE change->>'item'=concat(i.item_company,':',i.item_order,':',i.item_id)
           AND (change->>'after')::numeric > 0)
         ORDER BY e.created_at DESC LIMIT 1
       ) withdrawal ON true
       LEFT JOIN web_user_access withdrawer ON withdrawer.email=withdrawal.actor
       WHERE i.schedule_id=$1`,
      [s.id],
    )
  ).rows;
  // finalized means a stable Processado OS, not a completed materials import.
  // last_detail_at is written atomically with the complete persisted collections.
  const complete = (
    await Promise.all(
      origins.map(
        async (v) =>
          (
            await c.query(
              "SELECT last_detail_at IS NOT NULL AS collected FROM integracao_m8_os_sync WHERE company_id=$1 AND ordem_servico_id=$2",
              [v.company, v.order],
            )
          ).rows[0]?.collected === true,
      ),
    )
  ).every(Boolean);
  const delivered = await warehouseDeliveryTotals(c,items);
  const received = await warehouseDeliveryTotals(c,items,"receipt");
  const returnedTotals = (await c.query(`SELECT item_company,item_order::text,item_id::text,
    SUM(COALESCE((SELECT SUM(COALESCE((a->>'returned')::numeric,0)) FROM jsonb_array_elements(COALESCE(allocations,'[]')) a),0))::float8 returned
    FROM web_service_item_usage u WHERE EXISTS(SELECT 1 FROM jsonb_to_recordset($1::jsonb) k(company int,ord bigint,item bigint) WHERE k.company=u.item_company AND k.ord=u.item_order AND k.item=u.item_id) GROUP BY item_company,item_order,item_id`,[JSON.stringify(items.map((i:any)=>({company:i.item_company,ord:i.item_order,item:i.id_m8})))])).rows;

  return {
    complete,
    items: items.map((i: any) => ({
      ...i,
      usage: usage.find((v: any) => key(v) === key(i)) || null,
      delivery: delivered.get(key(i)) || null,
      received: received.get(key(i)) || null,
      returnedTotal: Number(returnedTotals.find((r:any)=>key({...r,id_m8:r.item_id})===key(i))?.returned||0),
    })),
  };
}
async function hasReadInformation(c:any,operationId:string,email:string){
 return (await c.query("SELECT 1 FROM web_field_events WHERE operation_id=$1 AND actor=$2 AND action='info_read' LIMIT 1",[operationId,email])).rows.length>0;
}
export async function fieldData(email: string, operationId?: string | null) {
  const c = database();
  const profile = await user(c, email);
  const settings = (
    await c.query(
      "SELECT document FROM web_service_schedule_settings WHERE id=1",
    )
  ).rows[0].document;
  const active =
    (
      await c.query(
        "SELECT * FROM web_field_sessions WHERE actor=$1 AND state<>'finished'",
        [email],
      )
    ).rows[0] || null;
  if(active){
    active.teamController=await teamController(c,active.id);
    if(await teamSessionsAvailable(c))active.teamMembers=(await c.query("SELECT l.actor AS email,u.display_name FROM web_field_session_links l LEFT JOIN web_user_access u ON u.email=l.actor WHERE l.source_session_id=$1 AND l.mode='live'",[active.id])).rows;
  }
  if (!operationId) {
    const rows = (
      await c.query(
        `SELECT p.id,p.schedule_id,p.position,p.status,p.version,COALESCE(p.document->'technicianClosures' ? $1,false) technician_closed,(p.document->>'responsible'=$1) can_report,p.document->>'description' description,p.document->>'date' date,p.document->>'time' time,p.document->'duration' duration,p.document->>'calendarId' calendar_id,
   o.id_m8::text AS order_id,COALESCE(o.numero_sequencia,o.id_m8)::text AS number,o.cliente_nome customer,o.equipamento equipment,CASE WHEN p.document->>'equipmentUnassigned'='true' THEN 'Sem equipamento específico' ELSE COALESCE(NULLIF(p.document->'equipment'->>'label',''),NULLIF(p.document->'equipment'->>'name',''),o.equipamento) END operation_equipment,c.payload->>'municipioNome' city,c.payload->>'ufSigla' state,
   EXISTS(SELECT 1 FROM web_field_material_checks k WHERE k.operation_id=p.id AND k.actor=$1) checked
   FROM web_service_operations p JOIN web_service_schedules s ON s.id=p.schedule_id JOIN m8_ordens_servico o ON o.company_id=s.company_id AND o.id_m8=s.order_id
   LEFT JOIN m8_customer_directory c ON c.company_id=o.company_id AND c.person_id=o.cliente_id
   WHERE s.active AND p.sent_at IS NOT NULL AND ${assigned}
   ORDER BY p.document->>'date' DESC NULLS LAST,p.document->>'time' DESC NULLS LAST,p.position`,
        [email],
      )
    ).rows;
    if(active)active.pause_history_seconds=Number((await c.query("SELECT COALESCE(sum(pause_seconds),0) total FROM web_field_sessions WHERE operation_id=$1 AND id<>$2 AND state='finished'",[active.operation_id,active.id])).rows[0].total);
    return { rows: rows.filter((row:any)=>!row.technician_closed&&!["awaiting_review","reviewed","completed"].includes(row.status)).map((row: any) => ({
      ...row, estimated_end: estimatedEnd(row, settings),calendar_name:settings.calendars?.find((c:any)=>c.id===(row.calendar_id||"standard"))?.name,
    })), calendarRows: rows.map((row:any)=>({...row,estimated_end:estimatedEnd(row,settings),calendar_name:settings.calendars?.find((c:any)=>c.id===(row.calendar_id||"standard"))?.name})), active, email, isTechnician: ["técnico","tecnico"].includes((profile.job_title || "").trim().toLowerCase()), displayName: profile.display_name };
  }
  if (!/^[0-9a-f-]{36}$/i.test(operationId))
    throw new FieldError("Operação inválida.");
  const p = (
    await c.query(
      `SELECT p.*,s.company_id,s.order_id FROM web_service_operations p JOIN web_service_schedules s ON s.id=p.schedule_id WHERE p.id=$2 AND s.active AND p.sent_at IS NOT NULL AND ${assigned}`,
      [email, operationId],
    )
  ).rows[0];
  if (!p) throw new Forbidden();
  const order = (
    await c.query(
      "SELECT equipamento,observacao,produto_equipamento_id,cliente_id,tipo_nome,endereco_entrega_id,endereco_entrega_nome FROM m8_ordens_servico WHERE company_id=$1 AND id_m8=$2",
      [p.company_id, p.order_id],
    )
  ).rows[0];
  const equipment_links = (
    await c.query(
      `SELECT e.equipment_id::text,e.name,e.serial FROM m8_order_equipment_links l JOIN m8_equipment_catalog e USING(equipment_id) WHERE l.company_id=$1 AND l.order_id=$2 AND NOT l.stale AND e.present`,
      [p.company_id, p.order_id],
    )
  ).rows;
  const checked =
    (
      await c.query(
        "SELECT 1 FROM web_field_material_checks WHERE operation_id=$1 AND actor=$2",
        [p.id, email],
      )
    ).rows.length > 0;
  const history = (
    await c.query(
      `SELECT e.action,e.created_at,u.display_name,e.document FROM web_field_events e LEFT JOIN web_user_access u ON u.email=e.actor WHERE e.operation_id=$1 ORDER BY e.created_at DESC LIMIT 50`,
      [p.id],
    )
  ).rows;
  const submission=reportSubmission(p.document.checklistRun);
  if(submission&&!submission.name){
    submission.name=(await c.query('SELECT display_name FROM web_user_access WHERE email=$1',[submission.by])).rows[0]?.display_name||submission.by;
  }
  await attachReportLocations(c, {...p, id:p.schedule_id}, order, [p]);
  const materialData = await materials(c, { ...p, id: p.schedule_id });
  const occurrenceEquipment = await operationOccurrenceEquipment(c,p.id,email);
  const warrantyEquipment=p.document.equipmentUnassigned?'':String(p.document.equipmentId||order?.produto_equipamento_id||'');
  const equipmentWarrantyAlert=warrantyEquipment?await equipmentWarranty(warrantyEquipment,String(p.company_id),String(p.order_id)):null;
  return {
    equipmentWarrantyAlert,
    occurrenceEquipment,
    equipmentOccurrences: await occurrencesForEquipment(c, p.document.equipmentUnassigned ? [] : p.document.equipmentId ? [String(p.document.equipmentId)] : Array.from(new Set([...equipment_links.map((e:any)=>String(e.equipment_id)),...occurrenceEquipment.map((e:any)=>String(e.id))]))),
    teamAvailable:await teamSessionsAvailable(c),
    supportMembers:(await c.query("SELECT email,display_name FROM web_user_access WHERE email=ANY($1::text[]) AND enabled",[p.document.support || []])).rows,
    finishPending: await finishPending(c, p, email, materialData.complete),
    reportSubmission:submission,
    responsibleName:(await c.query("SELECT display_name FROM web_user_access WHERE email=$1",[p.document.responsible])).rows[0]?.display_name||p.document.responsible,
    technicianClosed:!!p.document.technicianClosures?.[email],
    pendingTechnicians:pendingTechnicianClosures(p.document),
    estimated_end: estimatedEnd(p.document, settings),
    calendar_name:settings.calendars?.find((c:any)=>c.id===(p.document.calendarId||"standard"))?.name,
    pause_history_seconds:Number((await c.query("SELECT COALESCE(sum(pause_seconds),0) total FROM web_field_sessions WHERE operation_id=$1 AND state='finished'",[p.id])).rows[0].total),
    operation: p.document.responsible === email ? p : {...p, document: {...p.document, checklistRun: undefined}},
    active,
    email,
    checked,
    infoRead: await hasReadInformation(c,p.id,email),
    actualVehicleId:await confirmedVehicle(c,p.id,email),
    progress: (await c.query(`SELECT
      EXISTS(SELECT 1 FROM web_field_sessions WHERE operation_id=$1 AND actor=$2 AND kind='travel' AND state='finished') AS travel,
      EXISTS(SELECT 1 FROM web_field_sessions WHERE operation_id=$1 AND actor=$2 AND kind='work' AND state='finished') AS work,
      EXISTS(SELECT 1 FROM web_field_events WHERE operation_id=$1 AND action='finish_partial') AS partial
    `,[p.id,email])).rows[0],
    materials: materialData,
    history,
    canEditSettings: false,
    settings: {
      document: {
        checklists: p.document.responsible === email ? settings.checklists : [],
        pauseReasons: settings.pauseReasons || [],
        vehicles: settings.vehicles || [],
      },
    },
    detail: { order: p.document.equipmentUnassigned ? {...order,equipamento:"Sem equipamento específico"} : order, equipment_links: p.document.equipmentId && p.document.equipment
      ? [p.document.equipment] : equipment_links },
  };
}
async function finishPending(c: any, p: any, email: string, materialsComplete: boolean) {
  const progress = (await c.query(`SELECT
    EXISTS(SELECT 1 FROM web_field_events WHERE operation_id=$1 AND actor=$2 AND action='info_read') AS info,
    EXISTS(SELECT 1 FROM web_field_material_checks WHERE operation_id=$1 AND actor=$2) AS checked,
    EXISTS(SELECT 1 FROM web_field_sessions WHERE operation_id=$1 AND kind='work' AND actor=$2) AS worked,
    EXISTS(SELECT 1 FROM web_field_sessions WHERE operation_id=$1 AND actor=$2 AND kind<>'work' AND state<>'finished') AS active
  `, [p.id, email])).rows[0];
  const pending: string[] = [];
  if (!progress.info) pending.push("Informações: leia e confirme as observações internas.");
  if (!materialsComplete || !progress.checked) pending.push("Peças: conclua a conferência dos materiais.");
  if (!progress.worked) pending.push("Atividade: registre e conclua um apontamento de atividade.");
  if (progress.active) pending.push("Apontamentos: finalize seu deslocamento informando o odômetro antes de encerrar.");
  if (p.document.checklistId && p.document.responsible === email) {
    if (!reportSubmission(p.document.checklistRun)) pending.push("Relatório: conclua as etapas obrigatórias e faça o envio completo.");
    else {
      try { prepareChecklistSubmission(p.document.checklistRun, email,p.document); }
      catch { pending.push("Relatório: há etapas obrigatórias pendentes. Solicite a reabertura ao planejamento para corrigir."); }
    }
  }
  return pending;
}
export async function fieldAction(b: any, email: string) {
  const c = await database().connect();
  try {
    await c.query("BEGIN READ WRITE");
    const actor = await user(c, email);
    if(b?.offline&&b.offline.owner!==email)throw new Forbidden();
    await c.query("SELECT pg_advisory_xact_lock(728001)");
    if (
      !b ||
      !/^[0-9a-f-]{36}$/i.test(b.operationId) ||
      !/^[0-9a-f-]{36}$/i.test(b.requestId)
    )
      throw new FieldError("Registro inválido. Atualize a tela.");
    const duplicate = (
      await c.query(
        "SELECT actor,operation_id FROM web_field_events WHERE request_id=$1",
        [b.requestId],
      )
    ).rows[0];
    if (duplicate) {
      if (duplicate.actor !== email || duplicate.operation_id !== b.operationId)
        throw new FieldError("Identificador de registro já utilizado.");
      await c.query("COMMIT");
      return { saved: true };
    }
    const occurredAt = b.offline ? offlineTime(b.offline.capturedAt) : new Date().toISOString();
    const occurredMs = Date.parse(occurredAt);
    const p = (
      await c.query(
        `SELECT p.*,s.company_id,s.order_id FROM web_service_operations p JOIN web_service_schedules s ON s.id=p.schedule_id WHERE p.id=$2 AND s.active AND p.sent_at IS NOT NULL AND ${assigned} FOR UPDATE OF p`,
        [email, b.operationId],
      )
    ).rows[0];
    if (!p) throw new Forbidden();
    if (p.document.responsible !== email &&
        (b.action.startsWith("report_") || b.action.startsWith("checklist_")))
      throw new FieldError("Somente o técnico responsável pode acessar o relatório ou finalizar a operação.");

    if (technicianTimeChangesLocked(p,email))
      throw new FieldError(
        b.action==='materials'?"Operação finalizada. Peças disponíveis somente para consulta; devoluções não são permitidas.":p.document.technicianClosures?.[email]?"Sua participação na operação foi encerrada e não permite novos apontamentos.":"Esta operação já foi enviada para revisão e não permite novos apontamentos.",
      );
    if (b.action === "finish_partial")
      throw new FieldError("A finalização parcial não está mais disponível. Conclua os módulos para encerrar a operação.");
    if (b.offline) {
      let expected = b.offline.baseVersion;
      if (b.offline.previousRequestId) {
        const previous = (await c.query("SELECT document FROM web_field_events WHERE request_id=$1 AND actor=$2 AND operation_id=$3", [b.offline.previousRequestId,email,p.id])).rows[0];
        if (!previous) throw new FieldError("Um registro anterior ainda não foi sincronizado.");
        expected = previous.document?.resultVersion;
      }
      // The offline snapshot is normally older after a period without internet.
      // Apply captured execution/report data to the existing operation, keeping
      // its current planning document. Receipts still enforce order/idempotency.
      if (!Number.isInteger(expected) || expected < 1)
        throw new FieldError("Versão do registro offline inválida. Preserve as pendências para conferência.");
      b.version = p.version;

    }
    const {location,exception:locationException} = replayLocation(b,email,occurredMs);
    const s = {
      id: p.schedule_id,
      company_id: p.company_id,
      order_id: p.order_id,
    };
    const settings = (
      await c.query(
        "SELECT document FROM web_service_schedule_settings WHERE id=1",
      )
    ).rows[0].document;
    const checked =
      (
        await c.query(
          "SELECT 1 FROM web_field_material_checks WHERE operation_id=$1 AND actor=$2",
          [p.id, email],
        )
      ).rows.length > 0;
    if (!["info_read","report_return"].includes(b.action) && !(await hasReadInformation(c,p.id,email)))
      throw new FieldError("Leia e confirme as observações internas antes de continuar.");
    if (!["materials","info_read","report_return"].includes(b.action) && !checked)
      throw new FieldError("Confira as peças antes de iniciar o trabalho.");
    const active = (
      await c.query(
        "SELECT * FROM web_field_sessions WHERE actor=$1 AND state<>'finished' FOR UPDATE",
        [email],
      )
    ).rows[0];
    // Offline events may arrive after newer, independent sessions or after a
    // corrected/deleted session. Audit events are not occupied time intervals.
    if (b.offline && ["start_work", "start_travel", "pause", "resume", "stop"].includes(b.action)) {
      const starting = b.action === "start_work" || b.action === "start_travel";
      const from = starting ? occurredAt : active?.started_at;
      if (from) {
        const conflict = (await c.query(
          `SELECT 1 FROM web_field_sessions
           WHERE actor=$1 AND ($4::uuid IS NULL OR id<>$4::uuid)
             AND started_at <= $3::timestamptz
             AND coalesce(finished_at,'infinity'::timestamptz)>$2::timestamptz
             AND ($2::timestamptz=$3::timestamptz OR started_at<$3::timestamptz)
           LIMIT 1`,
          [email,from,occurredAt,starting ? null : active?.id],
        )).rows.length>0;
        if(conflict) throw new FieldError("Conflito de horários com outro apontamento. Confira os registros antes de sincronizar.");
      }
    }
    let details: any = {};
    let operationUpdated = false;
    if (b.action === "info_read") {
      const vehicleId=b.vehicleId===undefined?p.document.vehicleId:b.vehicleId;
      if(vehicleId&&!settings.vehicles?.some((v:any)=>v.id===vehicleId))throw new FieldError('Selecione o veículo que será utilizado no atendimento.');
      if(active?.operation_id===p.id&&active.kind==='travel'&&vehicleId!==active.vehicle_id)throw new FieldError('Encerre o deslocamento antes de alterar o veículo utilizado.');
      details={internalNote:p.document.internalNote||"",vehicleId:vehicleId||null,plannedVehicleId:p.document.vehicleId||null};
      operationUpdated=true;
    } else if (b.action === "materials") {
      const returnsOnly=!!reportSubmission(p.document.checklistRun);
      if (b.quantityScope !== "operation")
        throw new FieldError("O controle de retiradas mudou. Atualize a página e reabra a conferência.");
      await c.query("SELECT pg_advisory_xact_lock(829201,0)");
      const current = await materials(c, s);
      if (!current.complete)
        throw new FieldError(
          "Aguarde a importação completa dos materiais da OS antes da conferência.",
        );
      let replay;
      try { replay=materialCheckReplay(current.items,b.items,!!b.offline); }
      catch(error) { throw new FieldError((error as Error).message); }
      details.listReconciliation={addedAfterCapture:replay.added,removedWithoutMovement:replay.removed};
      details.changes = [];
      for (const item of current.items) {
        const patch = replay.patches.get(key(item));
        // New lines were not on the device: leave all their quantities untouched.
        if (!patch) continue;
        const balance = materialBalance(item, p.id);
        const grossMode = b.quantityMode === "gross";
        const raw = patch.withdrawn;
        if (raw != null && typeof raw !== "number") throw new FieldError("Quantidade retirada inválida.");
        const gross = raw == null ? balance.ownGross : grossMode ? raw : raw >= balance.own ? balance.ownGross + raw - balance.own : balance.ownGross;
        const returned = grossMode ? (patch.returned ?? balance.ownReturned) : raw == null ? balance.ownReturned : balance.ownReturned + Math.max(0, balance.own - raw);
        if(returnsOnly&&gross!==balance.ownGross)throw new FieldError('Após o envio do relatório, somente devoluções de peças são permitidas.');
        if ([gross,returned].some(v => typeof v !== "number" || !Number.isFinite(v) || v < 0 || v > 1e9 || Math.abs(v - materialQuantity(v)) > 1e-9))
          throw new FieldError("Informe quantidades válidas com até três casas decimais.");
        if (b.offline && balance.ownGross === gross && balance.ownReturned === returned) continue;
        if ((item.usage?.version ?? null) !== patch.version && !canReplayInitialMaterialMovement(!!b.offline,balance,p.id))
          throw new FieldError("Outro técnico atualizou as peças. Reabra a conferência para ver os valores atuais.");
        if (gross < balance.ownGross || returned < balance.returnMinimum)
          throw new FieldError("A retirada registrada e a devolução já recebida pelo almoxarifado não podem ser reduzidas.");
        if (gross > balance.ownGross && materialQuantity(balance.gross-balance.ownGross+gross) > balance.reserved)
          throw new FieldError("A retirada acumulada ultrapassa a quantidade reservada. Solicite o ajuste da reserva antes de continuar.");
        if (returned > gross) throw new FieldError("A devolução não pode ultrapassar a quantidade retirada.");
        const withdrawn = materialQuantity(gross - returned);
        if (balance.ownGross === gross && balance.ownReturned === returned) continue;
        const total = materialQuantity(balance.total - balance.own + withdrawn);
        if (withdrawn > balance.own && total > balance.reserved)
          throw new FieldError(`Saldo insuficiente. Disponível para retirada: ${balance.available}. Outra operação pode ter retirado este material.`);
        if (total < Number(item.usage?.used || 0))
          throw new FieldError("Não é possível devolver uma quantidade já utilizada. Confira a utilização com o planejamento.");
        const allocations = balance.withdrawals.filter(row => row.operationId !== p.id);
        const previous = balance.withdrawals.find(row => row.operationId === p.id);
        allocations.push({ operationId: p.id, position: p.position, quantity: withdrawn,
          gross: materialQuantity(gross), returned: materialQuantity(returned),
          by: previous?.by || email, name: previous?.name || actor.display_name || email,
          at: previous?.at || occurredAt });
        await c.query(
          `INSERT INTO web_service_item_usage(schedule_id,item_company,item_order,item_id,withdrawn,updated_by,operation_id,allocations) VALUES($1,$2,$3,$4,$5,$6,$7,$8::jsonb)
     ON CONFLICT(schedule_id,item_company,item_order,item_id) DO UPDATE SET withdrawn=$5,updated_by=$6,operation_id=$7,allocations=$8::jsonb,updated_at=now(),version=web_service_item_usage.version+1`,
          [
            s.id,
            item.item_company,
            item.item_order,
            item.id_m8,
            total,
            email,
            p.id,
            JSON.stringify(allocations),
          ],
        );
        details.changes.push({
          item: key(item),
          before: balance.total,
          after: total,
          operationBefore: balance.own,
          operationAfter: withdrawn,
          grossBefore: balance.ownGross, grossAfter: gross, returnedBefore: balance.ownReturned, returnedAfter: returned,
          allocations,
        });
      }
      await c.query(
        "INSERT INTO web_field_material_checks(operation_id,actor) VALUES($1,$2) ON CONFLICT(operation_id,actor) DO UPDATE SET confirmed_at=now()",
        [p.id, email],
      );
      details.noWithdrawal = current.items.every((item:any) => (details.changes.find((change:any)=>change.item===key(item))?.operationAfter ?? materialBalance(item,p.id).own) === 0);
    } else if (b.action === "start_work" || b.action === "start_travel") {
      if (active)
        throw new FieldError(
          "Finalize o apontamento em andamento antes de iniciar outro.",
        );
      const confirmedVehicleId=await confirmedVehicle(c,p.id,email,p.document.vehicleId);
      // A queued trip can predate a vehicle assigned by planning. Preserve an
      // explicit technician choice; otherwise use the current planned vehicle
      // only for offline replay when the earlier info_read recorded no vehicle.
      const actualVehicleId=confirmedVehicleId || (b.action==='start_travel' && b.offline
        ? b.vehicleId || p.document.vehicleId || null
        : null);
      if (b.action === "start_travel" && !actualVehicleId)
        throw new FieldError(
          "Confirme nas Informações o veículo que será utilizado no atendimento.",
        );
      if(b.action==='start_travel'&&!settings.vehicles?.some((v:any)=>v.id===actualVehicleId))throw new FieldError('O veículo utilizado não está mais cadastrado. Confirme outro nas Informações.');
      if(b.action==='start_travel'&&b.vehicleId&&b.vehicleId!==actualVehicleId)throw new FieldError('O veículo utilizado mudou. Confirme novamente nas Informações.');
      if(b.teamMembers && (b.action!=="start_work" || b.offline))throw new FieldError("Inicie a atividade em equipe com conexão à internet.");
      const start = b.action === "start_travel" ? odometer(b.odometer) : null;
      const sessionId = b.offline ? b.requestId : randomUUID();
      await c.query(
        `INSERT INTO web_field_sessions(id,operation_id,actor,kind,state,vehicle_id,odometer_start,started_at,segment_at) VALUES($1,$2,$3,$4,'running',$5,$6,$7,$7)`,
        [
          sessionId,
          p.id,
          email,
          b.action === "start_work" ? "work" : "travel",
          actualVehicleId,
          start,
          occurredAt,
        ],
      );
      if(b.teamMembers)await beginTeam(c,p,sessionId,email,b.teamMembers);
      details = {
        sessionId,
        odometer: start,
        vehicleId: actualVehicleId,
      };
    } else if (["pause", "resume", "stop", "pause_ack"].includes(b.action)) {
      if (!active || active.operation_id !== p.id || active.id !== b.sessionId)
        throw new FieldError("O apontamento mudou. Atualize a tela.");
      if (occurredMs < new Date(active.segment_at).getTime()) throw new FieldError("O horário é anterior ao último apontamento.");
      if(await teamController(c,active.id))throw new FieldError("Este apontamento é controlado por quem iniciou a atividade em equipe.");
      const totals = sessionTotals(active, occurredMs);
      if (b.action === "pause_ack") {
        if (active.state !== "paused")
          throw new FieldError("Não há pausa ativa.");
        await c.query(
          "UPDATE web_field_sessions SET pause_alert_at=$2 WHERE id=$1",
          [active.id, occurredAt],
        );
      } else if (b.action === "pause") {
        if (active.kind !== "work" || active.state !== "running")
          throw new FieldError(
            "Somente atividade em andamento pode ser pausada.",
          );
        const reason = settings.pauseReasons?.find(
          (r: any) => r.id === b.reasonId,
        );
        if (!reason) throw new FieldError("Selecione a causa da pausa.");
        await c.query(
          "UPDATE web_field_sessions SET state='paused',active_seconds=$2,segment_at=$4,pause_reason=$3,pause_alert_at=$4 WHERE id=$1",
          [active.id, totals.active, JSON.stringify(reason), occurredAt],
        );
        details.reason = reason;
      } else if (b.action === "resume") {
        if (active.state !== "paused")
          throw new FieldError("A atividade não está pausada.");
        await c.query(
          "UPDATE web_field_sessions SET state='running',pause_seconds=$2,segment_at=$3,pause_reason=NULL,pause_alert_at=NULL WHERE id=$1",
          [active.id, totals.pause, occurredAt],
        );
      } else {
        const end = active.kind === "travel" ? odometer(b.odometer) : null;
        if (end !== null && end < Number(active.odometer_start))
          throw new FieldError(
            "O odômetro final não pode ser menor que o inicial.",
          );
        await c.query(
          "UPDATE web_field_sessions SET state='finished',finished_at=$5,active_seconds=$2,pause_seconds=$3,segment_at=$5,odometer_end=$4 WHERE id=$1",
          [active.id, totals.active, totals.pause, end, occurredAt],
        );
        await c.query(
          "INSERT INTO web_service_operation_events(operation_id,action,hours,actor,description,created_at) VALUES($1,$2,$3,$4,$5,$6)",
          [
            p.id,
            active.kind === "work" ? "work_log" : "travel_log",
            totals.active / 3600,
            email,
            active.kind === "work"
              ? "Apontamento pelo técnico (pausas descontadas)"
              : "Deslocamento do técnico",
            occurredAt,
          ],
        );
        details.odometer = end;
      }
      details = { ...details, sessionId: active.id, seconds: totals };
    } else if (b.action === "report_return") {
      if(reportSubmission(p.document.checklistRun)||p.document.checklistRun?.partialSubmission)throw new FieldError("Após o envio do relatório, a devolução para ajuste do checklist não está disponível.");
      if(p.document.responsible!==email)throw new FieldError('Somente o responsável pode devolver para ajuste do checklist.');
      if(p.version!==b.version)throw new FieldError('A operação foi alterada. Atualize antes de devolver.');
      if(!p.document.checklistId)throw new FieldError('Esta operação não possui checklist.');
      if(b.confirmReturn!==true&&b.confirmDiscard!==true)throw new FieldError('Confirme a devolução do relatório.');
      const reason=typeof b.reason==='string'?b.reason.trim():'';
      if(!reason||reason.length>2000)throw new FieldError('Informe o motivo da devolução (até 2.000 caracteres).');
      if((await c.query("SELECT 1 FROM web_field_sessions WHERE operation_id=$1 AND state<>'finished'",[p.id])).rows.length)throw new FieldError('Finalize os apontamentos ativos da operação antes de devolver.');
      let returned=p;
      if(b.stages!==undefined){
        if(!Array.isArray(b.stages)||b.stages.length>100||new Set(b.stages.map((stage:any)=>stage.stageId)).size!==b.stages.length)throw new FieldError("Etapas inválidas.");
        for(const stage of b.stages)returned=await updateChecklist(c,{...stage,action:"checklist_save"},returned,s,settings,email,false,{returning:true});
      }
      const document={...returned.document,equipmentLocked:false};
      document.checklistReturn={at:occurredAt,by:email,reason,checklistId:p.document.checklistId};
      await c.query('UPDATE web_service_operations SET document=$2,status=$3,sent_at=NULL,version=version+1,updated_at=now(),updated_by=$4 WHERE id=$1',[p.id,JSON.stringify(document),planningStatus(document),email]);
      await c.query('INSERT INTO web_service_operation_events(operation_id,action,actor,description) VALUES($1,$2,$3,$4)',[p.id,b.action,email,'Devolvida para ajuste do checklist. Preenchimento e fotos preservados. Motivo: '+reason]);
      operationUpdated=true;details={reason,checklistId:p.document.checklistId};
    } else if (b.action === "report_save") {
      if(reportSubmission(p.document.checklistRun))throw new FieldError("Relatório enviado. O planejador precisa reabrir a edição.");
      try{await requireReportActivity(c,p.id,email);}catch(e){throw new FieldError((e as Error).message)}
      if(p.version!==b.version)throw new FieldError('O relatório foi atualizado. Reabra para carregar a versão atual.');
      if(!Array.isArray(b.stages)||b.stages.length>100||new Set(b.stages.map((s:any)=>s.stageId)).size!==b.stages.length)throw new FieldError('Etapas inválidas.');
      let current=p;
      for(const stage of b.stages){
        current=await updateChecklist(c,{...stage,action:'checklist_save'},current,s,settings,email,false);
      }
      operationUpdated=true;
      details={stages:b.stages.map((s:any)=>s.stageId)};
    } else if (b.action === "report_send" || b.action === "report_send_partial") {
      if(reportSubmission(p.document.checklistRun))throw new FieldError("Relatório enviado. O planejador precisa reabrir a edição.");
      if(p.document.responsible!==email)throw new FieldError('Somente o responsável pode enviar o relatório.');
      if(b.action==='report_send_partial'&&(await c.query("SELECT 1 FROM web_field_sessions WHERE operation_id=$1 AND state<>'finished'",[p.id])).rows.length)throw new FieldError('Finalize os apontamentos abertos de toda a equipe antes de enviar o relatório.');
      if(p.version!==b.version)throw new FieldError('O checklist foi atualizado. Reabra para carregar a versão atual.');
      if(!p.document.checklistId)throw new FieldError('Esta operação não possui checklist.');
      let current=p;
      if(b.stages!==undefined){
        if(!Array.isArray(b.stages)||b.stages.length>100||new Set(b.stages.map((s:any)=>s.stageId)).size!==b.stages.length)throw new FieldError('Etapas inválidas.');
        for(const stage of b.stages)current=await updateChecklist(c,{...stage,action:'checklist_save'},current,s,settings,email,false,{submittingReport:true});
      }
      const partial=b.action==='report_send_partial';
      if(!current.document.checklistRun)throw new FieldError('Preencha e salve o relatório antes do envio.');
      const checklistRun=partial?structuredClone(current.document.checklistRun):prepareChecklistSubmission(current.document.checklistRun,email,current.document);
      validateRunAlertComments(checklistRun);
      const receipt={at:occurredAt,by:email,name:(await user(c,email)).display_name||email};
      if(partial)checklistRun.partialSubmission=receipt;
      else checklistRun.submission=receipt;
      await c.query("UPDATE web_service_operations SET document=$2,version=version+1,updated_at=now(),updated_by=$3 WHERE id=$1",[p.id,JSON.stringify({...p.document,checklistRun,...(!partial?{requireTechnicianClosure:true,technicianClosures:p.document.technicianClosures||{}}:{})}),email]);
      await c.query('INSERT INTO web_service_operation_events(operation_id,action,actor,description) VALUES($1,$2,$3,$4)',[p.id,b.action,email,partial?'Relatório enviado parcialmente; edição permanece liberada':'Relatório enviado completo pelo técnico']);
      operationUpdated=true;
    } else if (b.action === "finish_full") {
      const materialData = await materials(c, s);
      const pending = await finishPending(c, p, email, materialData.complete);
      if (pending.length) throw new FieldError("Não é possível encerrar a operação. " + pending.join(" "));
      if(active?.operation_id===p.id){
        if(active.kind!=='work')throw new FieldError('Finalize o deslocamento informando o odômetro antes de encerrar a operação.');
        if(await teamController(c,active.id))await c.query("UPDATE web_field_session_links SET mode='copy' WHERE target_session_id=$1 AND mode='live'",[active.id]);
        if(occurredMs<new Date(active.segment_at).getTime())throw new FieldError('O horário é anterior ao último apontamento.');
        const totals=sessionTotals(active,occurredMs),stopDetails={sessionId:active.id,seconds:totals,closedByFinish:true};
        await c.query("UPDATE web_field_sessions SET state='finished',finished_at=$4,active_seconds=$2,pause_seconds=$3,segment_at=$4 WHERE id=$1",[active.id,totals.active,totals.pause,occurredAt]);
        await c.query("INSERT INTO web_service_operation_events(operation_id,action,hours,actor,description,created_at) VALUES($1,'work_log',$2,$3,$4,$5)",[p.id,totals.active/3600,email,'Atividade encerrada na finalização da operação',occurredAt]);
        await c.query("INSERT INTO web_field_events(request_id,operation_id,actor,action,latitude,longitude,accuracy,located_at,document,created_at) VALUES($1,$2,$3,'stop',$4,$5,$6,$7,$8,$9)",[randomUUID(),p.id,email,location.latitude,location.longitude,location.accuracy,location.at,JSON.stringify(stopDetails),occurredAt]);
        await syncTeam(c,active.id,'stop',stopDetails,location,occurredAt,email);
      }
      const document={...p.document,requireTechnicianClosure:true,technicianClosures:{...p.document.technicianClosures,[email]:{at:occurredAt,by:email}}};
      const waiting=pendingTechnicianClosures(document);
      const hasActive=(await c.query("SELECT 1 FROM web_field_sessions WHERE operation_id=$1 AND state<>'finished'",[p.id])).rows.length>0;
      const status=waiting.length||hasActive?'executing':'awaiting_review';
      await c.query("UPDATE web_service_operations SET document=$2,status=$3,version=version+1,updated_at=now(),updated_by=$4 WHERE id=$1",[p.id,JSON.stringify(document),status,email]);
      if(status==='awaiting_review')await handoffOperation(c,p,s,email,'review');
      operationUpdated = true;
      await c.query("INSERT INTO web_service_operation_events(operation_id,action,actor,description) VALUES($1,$2,$3,$4)",[p.id,b.action,email,waiting.length?'Participação encerrada; aguardando encerramento dos demais técnicos':'Operação encerrada pela equipe e enviada para revisão']);
    } else if (["checklist_save", "checklist_submit"].includes(b.action)) {
      if (p.version !== b.version)
        throw new FieldError(
          "O checklist foi atualizado. Reabra para carregar a versão atual.",
        );
      await updateChecklist(c, b, p, s, settings, email, false);
      operationUpdated = true;
      details = { stageId: b.stageId };
    } else throw new FieldError("Ação inválida.");
    if (!operationUpdated && !(b.action==="materials"&&p.status==="completed"))
      await c.query(
        "UPDATE web_service_operations SET status=CASE WHEN status IN('awaiting_review','reviewed','completed') THEN status ELSE 'executing' END,version=version+1,updated_at=now(),updated_by=$2 WHERE id=$1",
        [p.id, email],
      );

    const resultVersion = (await c.query("SELECT version FROM web_service_operations WHERE id=$1", [p.id])).rows[0].version;
    details = {...details, ...(locationException?{locationException}:{}), resultVersion, ...(b.offline ? {offline:true,receivedAt:new Date().toISOString()} : {})};
    await c.query(
      `INSERT INTO web_field_events(request_id,operation_id,actor,action,latitude,longitude,accuracy,located_at,document,created_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [
        b.requestId,
        p.id,
        email,
        b.action,
        location.latitude,
        location.longitude,
        location.accuracy,
        location.at,
        JSON.stringify(details),
        occurredAt,
      ],
    );
    if(details.sessionId && ["start_work","start_travel","pause","resume","stop","pause_ack"].includes(b.action))
      await syncTeam(c,details.sessionId,b.action,details,location,occurredAt,email);
    await c.query("COMMIT");
    return { saved: true };
  } catch (e) {
    await c.query("ROLLBACK");
    if (e instanceof Forbidden || e instanceof FieldError) throw e;
    if (e instanceof Error && !(e as any).code) throw new FieldError(e.message);
    throw e;
  } finally {
    c.release();
  }
}
