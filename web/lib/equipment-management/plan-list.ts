import "server-only";
import { database } from "../db";
import { resolveEquipmentOperations } from "./automatic-operation-store";
import { rentalUsage } from "./rental-usage";
import { emptyOperating } from "./planning";

export async function preventivePlanList() {
  const db = database();
  const rows = (
    await db.query(`SELECT p.id,p.equipment_id::text equipment,p.document,p.version,p.archived,
 e.name equipment_name,s.document settings,s.version settings_version,
 coalesce((SELECT string_agg(DISTINCT l.person_name,' / ' ORDER BY l.person_name) FROM web_effective_person_equipment l WHERE l.equipment_id=p.equipment_id AND l.present),'') customer,
 coalesce(e.payload->>'familiaId'='3',false) rental
 FROM web_equipment_plans p JOIN m8_equipment_catalog e ON e.equipment_id=p.equipment_id
 LEFT JOIN web_equipment_settings s ON s.equipment_id=p.equipment_id
 ORDER BY e.name,p.document->>'name',p.id`)
  ).rows;
  const equipment = Array.from(
    new Map(
      rows.map((r) => [
        r.equipment,
        {
          id: r.equipment,
          settings: { ...emptyOperating, ...r.settings },
          rental: r.rental,
        },
      ]),
    ).values(),
  );
  await resolveEquipmentOperations(
    equipment,
    await rentalUsage(equipment.filter((e) => e.rental).map((e) => e.id)),
  );
  const resolved = new Map(equipment.map((e) => [e.id, e.settings]));
  return {
    rows: rows.map((r) => ({ ...r, settings: resolved.get(r.equipment) })),
    attendanceTypes: (
      await db.query(
        "SELECT DISTINCT name FROM service_order_registries WHERE kind='service-types' AND active AND NULLIF(trim(name),'') IS NOT NULL ORDER BY name",
      )
    ).rows.map((r) => r.name),
  };
}
