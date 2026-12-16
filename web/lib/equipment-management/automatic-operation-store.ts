import 'server-only';
import { database } from '../db';
import { resolveOperation, type OperationReading } from './automatic-operation';
import type { RentalUsage } from './planning';
/** Read actual intervention history in one batch, including imported checklist evidence. */
export async function operationReadings(ids: string[], db: Pick<ReturnType<typeof database>, 'query'> = database()) {
  const result = new Map<string, OperationReading[]>();
  if (!ids.length) return result;
  const rows = (await db.query(`SELECT equipment_id::text AS id,
      jsonb_build_object(
        'intervention',document->'intervention',
        'evidence',CASE WHEN document ? 'evidence' THEN jsonb_build_object('latest',document#>'{evidence,latest}','previous',document#>'{evidence,previous}') END,
        'before',CASE WHEN document ? 'before' THEN jsonb_build_object('lastDate',document#>'{before,lastDate}','lastMeter',document#>'{before,lastMeter}') END,
        'after',CASE WHEN document ? 'after' THEN jsonb_build_object('lastDate',document#>'{after,lastDate}','lastMeter',document#>'{after,lastMeter}') END
      ) AS document FROM web_equipment_events
    WHERE equipment_id=ANY($1::bigint[]) AND (kind='maintenance' OR document->>'source'='iliot-readings')
    UNION ALL SELECT equipment_id::text AS id,
      jsonb_build_object('after',jsonb_build_object('lastDate',document->'lastDate','lastMeter',document->'lastMeter'))
      FROM web_equipment_plans
    WHERE equipment_id=ANY($1::bigint[])`, [ids])).rows;
  for (const row of rows) {
    const d = row.document;
    const entries = [d.intervention, d.evidence?.latest, ...(d.evidence?.previous || []),
      ...[d.before, d.after].filter(Boolean).map(p => ({ date: p.lastDate, meter: p.lastMeter }))];
    const readings = result.get(row.id) || [];
    for (const r of entries) if (r) readings.push({ date: r.date, meter: r.meter });
    result.set(row.id, readings);
  }
  return result;
}
export async function resolveEquipmentOperations(rows: { id: string; settings: any }[], usage: Map<string, RentalUsage>) {
  const readings = await operationReadings(rows.map(e => e.id));
  for (const e of rows) e.settings = resolveOperation(e.settings, readings.get(e.id) || [], usage.get(e.id));
}
