import { operationReadings, resolveEquipmentOperations } from "./automatic-operation-store";
import { resolveOperation } from "./automatic-operation";
import {equipmentRelationshipStates,annotateEquipmentClients} from '../equipment/relationship-state';

import { matchesSearch } from "@/lib/filters";
import {equipmentWorkshopStatus} from "../workshop/equipment-status";
import { predictPlans } from "./preventive-hierarchy";
import { planItemUnit } from "./plan-items";
import { planClients } from "./plan-clients";
import { planCatalog } from "./plan-catalog";
import { rentalUsage } from "./rental-usage";
import { approvedMaterialSql } from "../material-approval";
import { rentalStatuses } from "./rental-status";
import "server-only";
import { randomUUID } from "node:crypto";
import { database } from "../db";
import {
  cascadeIntervention,
  preventiveMonths,
  emptyOperating,
  validDate,
  brazilToday,
  parseOperating,
  parsePlan,
  parseIntervention,
  predict,
  EquipmentInputError,
} from "./planning";
import { userDisplayName, type AuthUser } from "../user-display-name";
export class EquipmentConflict extends Error {}
const idOf = (v: unknown) => {
  if (typeof v !== "string" || !/^[1-9]\d{0,17}$/.test(v))
    throw new EquipmentInputError("Equipamento inválido.");
  return v;
};
const uuid = (v: unknown) =>
  typeof v === "string" && /^[0-9a-f-]{36}$/i.test(v);
const fold = (v: string) =>
  v
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
// Equipment is the primary source; product copies fill missing internal IDs.
const internalCodeSql = `COALESCE(NULLIF(trim(e.payload->>'codigoIdentificacaoInterno'),''),
 (SELECT NULLIF(trim(p.payload->>'codigoIdentificacaoInterno'),'') FROM m8_product_catalog p
 WHERE p.product_id=e.equipment_id AND p.company_id IN(1,2,27404,29164,29165)
 AND NULLIF(trim(p.payload->>'codigoIdentificacaoInterno'),'') IS NOT NULL
 ORDER BY (p.company_id=1) DESC,p.collected_at DESC NULLS LAST,p.company_id LIMIT 1))`;
export async function equipmentList(params: URLSearchParams) {
  const q = fold((params.get("q") || "").trim().slice(0, 160));
  const ownership = params.get("ownership") || "";
  const rentalOnly = params.get("rental") === "1";
  const state = params.get("state") || "";
  const requested = Number(params.get("page") || 1);
  if (!Number.isSafeInteger(requested) || requested < 1)
    throw new EquipmentInputError("Página inválida.");
  const db = database();
  const rows = (
    await db.query(`SELECT e.equipment_id::text AS id,e.name,e.brand,COALESCE(NULLIF(e.model,''),array_to_string(e.models,' / ')) AS model,COALESCE(NULLIF(s.document->>'serialOverride',''),e.serial) AS serial,e.blocked,
 (COALESCE(e.payload->>'familiaId'='3',false) AND COALESCE(s.document->>'fleetOwnership','own')<>'customer') AS rental,
 NULLIF(btrim(e.payload->>'localizacao'),'') AS location,
 ${internalCodeSql} AS internal_code,
 COALESCE(s.document,'{}') AS settings,
 COALESCE(c.clients,'[]') AS clients
 FROM m8_equipment_catalog e LEFT JOIN web_equipment_settings s USING(equipment_id)
 LEFT JOIN LATERAL (SELECT jsonb_agg(jsonb_build_object('id',p.person_id::text,'name',p.name,'city',p.city,'state',p.state,'document',p.document) ORDER BY p.name) AS clients FROM (
 SELECT l.person_id,max(l.person_name) AS name,
 max(NULLIF(d.payload->>'municipioNome','')) AS city,
 max(NULLIF(d.payload->>'ufSigla','')) AS state,
 max(NULLIF(d.document,'')) AS document
 FROM m8_person_equipment l LEFT JOIN m8_customer_directory d ON d.company_id=l.company_id AND d.person_id=l.person_id
 WHERE l.equipment_id=e.equipment_id AND l.present GROUP BY l.person_id) p) c ON true
 WHERE e.present ORDER BY e.name,e.equipment_id`)
  ).rows;
  const relationships=await equipmentRelationshipStates(db,rows.map(e=>e.id));
  for(const row of rows)row.clients=annotateEquipmentClients(row.clients,relationships.get(row.id));
  const workshops = await equipmentWorkshopStatus(rows.map(e => e.id));
  for (const row of rows) row.workshop = workshops.get(row.id) || null;
  const plans = (
    await db.query(
      "SELECT p.id,p.equipment_id::text,p.document,p.updated_at,COALESCE(NULLIF(u.display_name,''),p.updated_by) AS updated_by_name FROM web_equipment_plans p LEFT JOIN web_user_access u ON u.email=p.updated_by WHERE NOT p.archived",
    )
  ).rows;
  const byEquipment = new Map<string, any[]>();
  for (const p of plans)
    byEquipment.set(p.equipment_id, [
      ...(byEquipment.get(p.equipment_id) || []),
      { ...p.document, id: p.id, updatedAt: p.updated_at, updatedByName: p.updated_by_name },
    ]);
  const priority: Record<string, number> = {
    overdue: 0,
    due: 1,
    soon: 2,
    incomplete: 3,
    scheduled: 4,
    none: 5,
  };
  const usage = await rentalUsage(
    rows.filter((e) => e.rental).map((e) => e.id),
  );
  const rentalStates = await rentalStatuses(
    rows.filter((e) => e.rental).map((e) => e.id),
  );
  await resolveEquipmentOperations(rows, usage);
  const all = rows
    .map((e) => {
      const planned = predictPlans(byEquipment.get(e.id) || [], { ...emptyOperating, ...e.settings }, undefined, usage.get(e.id));
      const forecasts = planned.filter(p => !p.coveredBy).map(p => p.forecast);
      const urgent = [...forecasts].sort(
        (a, b) =>
          priority[a.status] - priority[b.status] ||
          (a.due || "9999").localeCompare(b.due || "9999"),
      )[0];
      const lastModifiedPlan = [...(byEquipment.get(e.id) || [])].filter(p => p.updatedAt).sort((a,b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime() || String(a.id).localeCompare(String(b.id)))[0];
      return {
        ...e,
        inactivation:e.settings.inactivation&&e.settings.inactivation.erpStatus!=='confirmed'?e.settings.inactivation:relationships.get(e.id)?.inactivation||null,
        ownership: e.rental ? "own" : e.settings.ownership || "unknown",
        rentalStatus: e.workshop && !e.rental ? {key:"in_workshop",label:"Em Oficina",order:null,company:null,customer:null} : rentalStates.get(e.id) || null,
        plans: planned.length,
        plansUpdatedAt: lastModifiedPlan ? new Date(lastModifiedPlan.updatedAt).toISOString() : null,
        plansUpdatedBy: lastModifiedPlan?.updatedByName || null,
        lastModifiedPlanName: lastModifiedPlan?.name || null,
        forecast: urgent || null,
      };
    })
    .filter(
      (e) =>
        (!q ||
          matchesSearch(fold(
            [
              e.id,
              e.rental ? e.internal_code : "",
              e.name,
              e.model,
              e.serial,
              e.brand,
              e.rentalStatus?.customer,
              e.rentalStatus?.label,
              e.rentalStatus?.contract?.label,
              e.rentalStatus?.stockNote,
              ...e.clients.map((c: any) => c.name || c.id),
            ].join(" "),
          ), q)) &&
        (!ownership || e.ownership === ownership) &&
        (!rentalOnly || e.rental),
    );
  const counts = {
    equipment: all.length,
    overdue: all.filter((e) => ["overdue", "due"].includes(e.forecast?.status))
      .length,
    soon: all.filter((e) => e.forecast?.status === "soon").length,
    unplanned: all.filter((e) => !e.plans).length,
  };
  const filtered = all.filter(
    (e) =>
      !state || (state === "none" ? !e.plans : e.forecast?.status === state),
  );
  const page = Math.min(
    requested,
    Math.max(1, Math.ceil(filtered.length / 30)),
  );
  const selected =
    params.get("all") === "1"
      ? filtered
      : filtered.slice((page - 1) * 30, page * 30);
  if (selected.length) {
    const latest = (
      await db.query(
        `WITH links AS (
 SELECT equipment_id,company_id,order_id FROM m8_equipment_linked WHERE equipment_id=ANY($1::bigint[])
 UNION
 SELECT produto_id,company_id,ordem_servico_id FROM m8_os_produtos WHERE produto_id=ANY($1::bigint[])
 )
 SELECT DISTINCT ON(l.equipment_id) l.equipment_id::text,o.id_m8::text AS order_id,o.company_id,COALESCE(o.emissao,o.data_abertura) AS date,o.cliente_nome,o.tipo_nome,o.status
 FROM links l JOIN m8_ordens_servico o ON o.company_id=l.company_id AND o.id_m8=l.order_id
 WHERE o.company_id IN(1,2,27404,29164,29165) AND lower(trim(COALESCE(o.status,''))) NOT IN ('cancelado','cancelada')
 AND (NOT EXISTS (SELECT 1 FROM m8_os_produtos p WHERE p.company_id=l.company_id AND p.ordem_servico_id=l.order_id AND p.produto_id=l.equipment_id)
 OR EXISTS (SELECT 1 FROM m8_os_produtos p WHERE p.company_id=l.company_id AND p.ordem_servico_id=l.order_id AND p.produto_id=l.equipment_id AND p.esta_excluido IS NOT TRUE AND ${approvedMaterialSql("p")}))
 ORDER BY l.equipment_id,COALESCE(o.emissao,o.data_abertura) DESC NULLS LAST,o.id_m8 DESC,o.company_id DESC`,
        [selected.map((e) => e.id)],
      )
    ).rows;
    for (const e of selected)
      e.latest = latest.find((r) => r.equipment_id === e.id) || null;
  }
  return {
    rows: selected,
    total: filtered.length,
    page,
    pages: Math.max(1, Math.ceil(filtered.length / 30)),
    counts,
  };
}
export async function equipmentDetail(raw: string) {
  const id = idOf(raw),
    db = database();
  const equipment = (
    await db.query(
      `SELECT equipment_id::text AS id,name,brand,COALESCE(NULLIF(model,''),array_to_string(models,' / ')) AS model,COALESCE(NULLIF((SELECT document->>'serialOverride' FROM web_equipment_settings WHERE equipment_id=e.equipment_id),''),serial) AS serial,blocked,collected_at,present,(COALESCE(payload->>'familiaId'='3',false) AND COALESCE((SELECT document->>'fleetOwnership' FROM web_equipment_settings WHERE equipment_id=e.equipment_id),'own')<>'customer') AS rental,NULLIF(btrim(payload->>'localizacao'),'') AS location,${internalCodeSql} AS internal_code FROM m8_equipment_catalog e WHERE equipment_id=$1`,
      [id],
    )
  ).rows[0];
  if (!equipment) throw new EquipmentInputError("Equipamento não encontrado.");
  equipment.rentalStatus = equipment.rental
    ? (await rentalStatuses([id])).get(id)
    : null;
  equipment.workshop = (await equipmentWorkshopStatus([id])).get(id) || null;
  if (equipment.workshop && !equipment.rental) equipment.rentalStatus = {key:"in_workshop",label:"Em Oficina",order:null,company:null,customer:null};
  equipment.usage = equipment.rental
    ? (await rentalUsage([id])).get(id)
    : undefined;
  const clients = (
    await db.query(
      `SELECT l.person_id::text AS id,max(l.person_name) AS name,max(d.document) AS document,
 max(d.payload->>'municipioNome') AS city,max(d.payload->>'ufSigla') AS state
 FROM m8_person_equipment l LEFT JOIN m8_customer_directory d ON d.company_id=l.company_id AND d.person_id=l.person_id
 WHERE l.equipment_id=$1 AND l.present GROUP BY l.person_id ORDER BY name`,
      [id],
    )
  ).rows;
  const settings = (
    await db.query(
      "SELECT document,version,updated_at,updated_by FROM web_equipment_settings WHERE equipment_id=$1",
      [id],
    )
  ).rows[0] || { document: emptyOperating, version: null };
  settings.document = resolveOperation(settings.document, (await operationReadings([id])).get(id) || [], equipment.usage);
  const relationship=(await equipmentRelationshipStates(db,[id])).get(id);
  const annotated=annotateEquipmentClients(clients,relationship);clients.splice(0,clients.length,...annotated);
  if(!settings.document.inactivation||settings.document.inactivation.erpStatus==='confirmed'){settings.document={...settings.document};if(relationship?.inactivation)settings.document.inactivation=relationship.inactivation;else delete settings.document.inactivation;}
  const plans = (
    await db.query(
      "SELECT id,document,version,updated_at,updated_by FROM web_equipment_plans WHERE equipment_id=$1 AND NOT archived ORDER BY NULLIF(document->>'hours', '')::numeric ASC NULLS LAST, document->>'name', id",
      [id],
    )
  ).rows.map((p) => ({
    ...p,
    forecast: predict(
      p.document,
      settings.document,
      undefined,
      equipment.usage,
    ),
  }));
  const grouped = predictPlans(plans.map(p => ({ ...p.document, id: p.id })), settings.document, undefined, equipment.usage);
  for (const p of plans) {
    const row = grouped.find(g => g.id === p.id);
    if (row) Object.assign(p.forecast, row.forecast, { coveredBy: row.coveredBy });
  }
  const history = (
    await db.query(
      `SELECT o.id_m8::text AS id,o.company_id,COALESCE(o.emissao,o.data_abertura) AS date,o.cliente_nome,o.tipo_nome,o.tipo_atendimento_nome,o.status,o.total_geral::text AS total,l.method
 FROM m8_equipment_linked l JOIN m8_ordens_servico o ON o.company_id=l.company_id AND o.id_m8=l.order_id
 WHERE l.equipment_id=$1 ORDER BY COALESCE(o.emissao,o.data_abertura) DESC NULLS LAST,o.id_m8 DESC LIMIT 30`,
      [id],
    )
  ).rows;
  const events = (
    await db.query(
      `SELECT e.id::text,e.plan_id,e.kind,e.document,e.created_at,e.created_by,e.display_name, (SELECT q.document->>'deletedAt' FROM web_quotes q WHERE q.id::text=e.document->>'quoteId') AS quote_deleted_at,
       COALESCE(e.document->>'operationPosition',op.position::text) AS source_operation_position,
       COALESCE(e.document->>'orderNumber',os.numero_sequencia::text,e.document->>'orderId') AS source_order_number
       FROM web_equipment_events e
       LEFT JOIN web_service_operations op ON op.id::text=e.document->>'operationId' AND e.document->>'source'='checklist_review'
       LEFT JOIN web_service_schedules schedule ON schedule.id=op.schedule_id
       LEFT JOIN m8_ordens_servico os ON os.company_id=schedule.company_id AND os.id_m8=schedule.order_id
       WHERE e.equipment_id=$1 ORDER BY e.created_at DESC,e.id DESC LIMIT 50`,
      [id],
    )
  ).rows;
  if (equipment.rental)
    settings.document = { ...settings.document, ownership: "own" };
  return {
    equipment,
    clients,
    attendanceTypes: (await db.query("SELECT DISTINCT name FROM service_order_registries WHERE kind='service-types' AND active AND NULLIF(trim(name),'') IS NOT NULL ORDER BY name")).rows.map(r=>r.name),
    quoteClients: await planClients(db, id),
    settings,
    plans,
    archivedPlans: (await db.query("SELECT id,document,version FROM web_equipment_plans WHERE equipment_id=$1 AND archived ORDER BY updated_at DESC",[id])).rows,
    history,
    events,
  };
}
export async function saveEquipment(input: any, user: AuthUser) {
  const equipment = idOf(input?.equipment);
  if (!["settings", "plan", "maintenance", "archive", "restore", "inactivate", "reactivate", "meter_correction"].includes(input?.action))
    throw new EquipmentInputError("Ação inválida.");
  if (
    input.version !== null &&
    (!Number.isSafeInteger(input.version) || input.version < 1)
  )
    throw new EquipmentInputError("Versão inválida.");
  const c = await database().connect();
  try {
    await c.query("BEGIN READ WRITE");
    const exists = (
      await c.query(
        "SELECT equipment_id,COALESCE(payload->>'familiaId'='3',false) AS rental FROM m8_equipment_catalog WHERE equipment_id=$1 FOR UPDATE",
        [equipment],
      )
    ).rows[0];
    if (!exists) throw new EquipmentInputError("Equipamento não encontrado.");
    if(input.action==='meter_correction'){
      const current=(await c.query('SELECT document,version FROM web_equipment_settings WHERE equipment_id=$1 FOR UPDATE',[equipment])).rows[0];
      if(!current || current.version!==input.version)throw new EquipmentConflict('Leitura alterada por outra pessoa. Reabra o equipamento.');
      const previous=Number(input.document?.previousMeter),meter=Number(input.document?.meter);
      const meterDate=input.document?.meterDate,reason=typeof input.document?.reason==='string'?input.document.reason.trim():'';
      if(!Number.isFinite(previous)||current.document.meter!==previous)throw new EquipmentConflict('O horímetro anterior mudou. Reabra o equipamento.');
      if(!Number.isFinite(meter)||meter<0||meter>100000000||meter===previous||!validDate(meterDate)||meterDate>brazilToday()||reason.length<5||reason.length>2000)
        throw new EquipmentInputError('Informe a leitura correta, a data válida e uma justificativa de 5 a 2.000 caracteres.');
      const plans=(await c.query('SELECT id,document FROM web_equipment_plans WHERE equipment_id=$1 AND NOT archived FOR UPDATE',[equipment])).rows;
      const conflicting=plans.filter((p:any)=>p.document.lastMeter!=null&&Number(p.document.lastMeter)>meter&&p.document.lastDate<=meterDate&&Number(p.document.lastMeter)!==previous);
      if(conflicting.length)throw new EquipmentInputError('Há outra intervenção com horímetro superior à leitura corrigida. Confira os planos antes de continuar.');
      const after={...current.document,meter,meterDate};
      await c.query('UPDATE web_equipment_settings SET document=$2,version=version+1,updated_at=now(),updated_by=$3 WHERE equipment_id=$1',[equipment,JSON.stringify(after),user.email]);
      await c.query("INSERT INTO web_equipment_events(equipment_id,kind,document,created_by,display_name) VALUES($1,'settings',$2,$3,$4)",[equipment,JSON.stringify({action:'meter_correction',reason,before:current.document,after}),user.email,userDisplayName(user)]);
      for(const plan of plans){
        if(plan.document.lastMeter==null||Number(plan.document.lastMeter)!==previous||plan.document.lastDate>meterDate)continue;
        const corrected={...plan.document,lastMeter:meter};
        await c.query('UPDATE web_equipment_plans SET document=$2,version=version+1,updated_at=now(),updated_by=$3 WHERE id=$1',[plan.id,JSON.stringify(corrected),user.email]);
        await c.query("INSERT INTO web_equipment_events(equipment_id,plan_id,kind,document,created_by,display_name) VALUES($1,$2,'plan',$3,$4,$5)",[equipment,plan.id,JSON.stringify({action:'meter_correction',reason,before:plan.document,after:corrected}),user.email,userDisplayName(user)]);
      }
      await c.query('COMMIT');return {saved:true,correctedPlans:plans.filter((p:any)=>p.document.lastMeter!=null&&Number(p.document.lastMeter)===previous&&p.document.lastDate<=meterDate).length};
    }
    if(input.action==='inactivate'||input.action==='reactivate'){
      const current=(await c.query('SELECT document,version FROM web_equipment_settings WHERE equipment_id=$1',[equipment])).rows[0]||null;
      if((current?.version??null)!==input.version)throw new EquipmentConflict('Configuração alterada por outra pessoa. Reabra o equipamento.');
      const reason=typeof input.document?.reason==='string'?input.document.reason.trim():'';
      if(input.action==='inactivate'&&(!reason||reason.length>2000))throw new EquipmentInputError('Informe o motivo da inativação (até 2.000 caracteres).');
      const after={...(current?.document||{})};
      if(input.action==='inactivate')after.inactivation={reason,at:new Date().toISOString(),by:user.email,erpStatus:'not_sent'};else delete after.inactivation;
      after.erpActivity={active:input.action==='reactivate',reason:input.action==='inactivate'?reason:'',at:new Date().toISOString(),by:user.email,erpStatus:'pending'};
      if(input.action==='reactivate')await c.query('UPDATE web_visit_equipment_inactivations SET reactivated_at=now() WHERE equipment_key=$1 AND reactivated_at IS NULL',[equipment]);
      else await c.query("UPDATE web_visit_equipment_inactivations SET integration_status='superseded' WHERE equipment_key=$1 AND reactivated_at IS NULL",[equipment]);
      await c.query(`INSERT INTO web_equipment_settings(equipment_id,document,updated_by) VALUES($1,$2,$3) ON CONFLICT(equipment_id) DO UPDATE SET document=$2,updated_by=$3,updated_at=now(),version=web_equipment_settings.version+1`,[equipment,JSON.stringify(after),user.email]);
      await c.query("INSERT INTO web_equipment_events(equipment_id,kind,document,created_by,display_name) VALUES($1,'settings',$2,$3,$4)",[equipment,JSON.stringify({action:input.action,before:current?.document||null,after}),user.email,userDisplayName(user)]);
      await c.query('COMMIT');return {saved:true};
    }
    let intervention: ReturnType<typeof parseIntervention> | null = null;
    let before: any = null,
      after: any = null,
      planId: string | null = null;
    if (input.action === "settings") {
      after = parseOperating(input.document);
      if (after.operationMode === "automatic") {
        const resolved = resolveOperation(after, (await operationReadings([equipment], c)).get(equipment) || [], exists.rental && after.ownership!=="customer" ? (await rentalUsage([equipment])).get(equipment) : undefined);
        if (resolved.operationMode !== "automatic") throw new EquipmentInputError("São necessárias duas leituras de manutenção consistentes para o cálculo automático.");
        after.hoursDay = resolved.hoursDay; after.daysYear = 365;
      }
      if (exists.rental) {
        if(after.ownership==="unknown")after.ownership="own";
        after={...after,fleetOwnership:after.ownership};
      }
      before =
        (
          await c.query(
            "SELECT document,version FROM web_equipment_settings WHERE equipment_id=$1",
            [equipment],
          )
        ).rows[0] || null;
      if ((before?.version ?? null) !== input.version)
        throw new EquipmentConflict(
          "Configuração alterada por outra pessoa. Reabra o equipamento.",
        );
      if(before?.document?.inactivation)after={...after,inactivation:before.document.inactivation};
      if(before?.document?.erpActivity)after={...after,erpActivity:before.document.erpActivity};
      const baselines = (
        await c.query(
          "SELECT document FROM web_equipment_plans WHERE equipment_id=$1 AND NOT archived",
          [equipment],
        )
      ).rows;
      if (
        after.meter != null &&
        baselines.some(
          (r) =>
            r.document.lastDate <= after.meterDate &&
            r.document.lastMeter != null &&
            r.document.lastMeter > after.meter,
        )
      )
        throw new EquipmentInputError(
          "Leitura menor que o horímetro de uma intervenção. Confira os valores.",
        );
      await c.query(
        `INSERT INTO web_equipment_settings(equipment_id,document,updated_by) VALUES($1,$2,$3)
 ON CONFLICT(equipment_id) DO UPDATE SET document=$2,updated_by=$3,updated_at=now(),version=web_equipment_settings.version+1`,
        [equipment, JSON.stringify(after), user.email],
      );
    } else {
      if (input.id != null && !uuid(input.id))
        throw new EquipmentInputError("Plano inválido.");
      if (input.id)
        before = (
          await c.query(
            "SELECT * FROM web_equipment_plans WHERE id=$1 AND equipment_id=$2 AND archived=$3 FOR UPDATE",
            [input.id, equipment, input.action === "restore"],
          )
        ).rows[0];
      if (input.id && !before)
        throw new EquipmentInputError(
          "Plano não encontrado neste equipamento.",
        );
      if ((before?.version ?? null) !== input.version)
        throw new EquipmentConflict(
          "Plano alterado por outra pessoa. Reabra o equipamento.",
        );
      if (input.action !== "plan" && !before)
        throw new EquipmentInputError("Selecione um plano existente.");
      planId = before?.id || randomUUID();
      if (input.action === "plan") {
        after = parsePlan(input.document);
        if(after.m8Identifier && (await c.query("SELECT 1 FROM web_equipment_plans WHERE equipment_id=$1 AND NOT archived AND id<>$2 AND document->>'m8Identifier'=$3 LIMIT 1",[equipment,planId,after.m8Identifier])).rows.length)
          throw new EquipmentInputError("Já existe uma preventiva vinculada a este Identificador M8 no equipamento.");
        const catalog = await planCatalog(c, after.items || []);
        after.items = (after.items || []).map((i: any) => ({
          ...i,
          name: catalog.get(`${i.kind}:${i.code}`)!.name,
          ...planItemUnit(i, catalog.get(`${i.kind}:${i.code}`)!.unit),
        }));
        after.months ??= preventiveMonths(after.hours);
      }
      if (input.action === "maintenance") {
        const event = parseIntervention(input.document);
        if (before.document.lastDate && event.date < before.document.lastDate)
          throw new EquipmentInputError(
            "A intervenção não pode ser anterior à última registrada no plano.",
          );
        if (before.document.hours && event.meter == null)
          throw new EquipmentInputError(
            "Informe o horímetro para o plano por horas.",
          );
        if (
          event.meter != null &&
          before.document.lastMeter != null &&
          event.meter < before.document.lastMeter
        )
          throw new EquipmentInputError("O horímetro não pode diminuir.");
        after = {
          ...before.document,
          lastDate: event.date,
          lastMeter: event.meter,
          lastOrder: event.order,
        };
        intervention = event;
      }
      if (input.action === "archive" || input.action === "restore") after = before.document;
      if (input.action === "restore" && after.m8Identifier && (await c.query("SELECT 1 FROM web_equipment_plans WHERE equipment_id=$1 AND NOT archived AND id<>$2 AND document->>'m8Identifier'=$3 LIMIT 1",[equipment,planId,after.m8Identifier])).rows.length)
        throw new EquipmentInputError("Já existe uma preventiva ativa vinculada a este Identificador M8 no equipamento.");
      if (after.lastOrder && !["archive","restore"].includes(input.action)) {
        const linked = (
          await c.query(
            `SELECT 1 FROM m8_equipment_linked WHERE equipment_id=$1 AND order_id=$2 LIMIT 1`,
            [equipment, after.lastOrder],
          )
        ).rowCount;
        if (!linked)
          throw new EquipmentInputError(
            "A OS informada não está vinculada a este equipamento. Deixe em branco se não houver OS na base.",
          );
      }
      const setting = (
        await c.query(
          "SELECT document FROM web_equipment_settings WHERE equipment_id=$1",
          [equipment],
        )
      ).rows[0]?.document;
      if (
        !["archive","restore"].includes(input.action) &&
        setting?.meter != null &&
        after.lastMeter != null &&
        setting.meterDate >= after.lastDate &&
        setting.meter < after.lastMeter
      )
        throw new EquipmentInputError(
          "A leitura do equipamento é menor que o horímetro desta intervenção. Atualize a leitura antes de salvar.",
        );
      if (before)
        await c.query(
          "UPDATE web_equipment_plans SET document=$3,archived=$4,version=version+1,updated_at=now(),updated_by=$5 WHERE id=$1 AND equipment_id=$2",
          [
            planId,
            equipment,
            JSON.stringify(after),
            input.action === "archive",
            user.email,
          ],
        );
      else
        await c.query(
          "INSERT INTO web_equipment_plans(id,equipment_id,document,updated_by) VALUES($1,$2,$3,$4)",
          [planId, equipment, JSON.stringify(after), user.email],
        );
    }
    if (input.action === "maintenance") {
      const smaller = (
        await c.query(
          "SELECT id,document FROM web_equipment_plans WHERE equipment_id=$1 AND NOT archived AND id<>$2 FOR UPDATE",
          [equipment, planId],
        )
      ).rows;
      for (const row of smaller) {
        const cascaded = cascadeIntervention(row.document, after);
        if (!cascaded) continue;
        await c.query(
          "UPDATE web_equipment_plans SET document=$2,version=version+1,updated_at=now(),updated_by=$3 WHERE id=$1",
          [row.id, JSON.stringify(cascaded), user.email],
        );
        await c.query(
          "INSERT INTO web_equipment_events(equipment_id,plan_id,kind,document,created_by,display_name) VALUES($1,$2,'maintenance',$3,$4,$5)",
          [
            equipment,
            row.id,
            JSON.stringify({
              before: row.document,
              after: cascaded,
              intervention,
              sourcePlan: planId,
              cascade: true,
            }),
            user.email,
            userDisplayName(user),
          ],
        );
      }
    }
    await c.query(
      "INSERT INTO web_equipment_events(equipment_id,plan_id,kind,document,created_by,display_name) VALUES($1,$2,$3,$4,$5,$6)",
      [
        equipment,
        planId,
        input.action === "restore" ? "plan" : input.action,
        JSON.stringify({
          ...(input.action === "restore" ? {action:"restore"} : {}),
          before: before?.document || null,
          after,
          intervention,
        }),
        user.email,
        userDisplayName(user),
      ],
    );
    await c.query("COMMIT");
    return { saved: true };
  } catch (e) {
    await c.query("ROLLBACK");
    throw e;
  } finally {
    c.release();
  }
}
