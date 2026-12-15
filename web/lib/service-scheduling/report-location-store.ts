import 'server-only';
import type {PoolClient} from 'pg';
import {salesMapBranches} from '../sales-projection/branches';
import {chooseLocality, localityText} from './map-model';
import {reportSubmission} from './checklists';

/** Use the selected machine and the visit covering execution, including visits already closed. */
export async function attachReportLocations(db: Pick<PoolClient, 'query'>, schedule: any, order: any, operations: any[]) {
  if (!order || !operations.length) return;
  // The ERP customer directory is shared; company 1 is its canonical source.
  const localities = order.cliente_id ? (await db.query(`SELECT address_id::text,person_id::text,address_type,street,number,letter,complement,district,city,state,postal_code,country
    FROM m8_customer_localities WHERE company_id=1 AND person_id=$1 AND present`, [order.cliente_id])).rows : [];
  const choice = order.cliente_id ? (await db.query(`SELECT address_id::text FROM web_schedule_map_choices WHERE schedule_id=$1 AND person_id=$2`, [schedule.id || schedule.schedule_id, order.cliente_id])).rows[0] : null;
  const selected = chooseLocality(localities, order.endereco_entrega_id ? String(order.endereco_entrega_id) : null, choice?.address_id);
  const customerAddress = (selected.address && localityText(selected.address)) || order.endereco_entrega_nome || null;
  const hasVisits = (await db.query("SELECT to_regclass('public.web_workshop_visits') IS NOT NULL AS available")).rows[0]?.available;
  for (const operation of operations) {
    const document = operation.document || {};
    const internal = /^interno$/i.test(String(document.serviceType || order.tipo_nome || '').trim());
    operation.reportLocation = internal ? null : customerAddress;
    if (!internal || !hasVisits || document.equipmentUnassigned) continue;
    const equipmentId = String(document.equipmentId || order.produto_equipamento_id || '');
    if (!/^[1-9]\d{0,17}$/.test(equipmentId)) continue;
    const visit = (await db.query(`WITH execution AS (
      SELECT COALESCE(min(started_at) FILTER (WHERE kind='work'),min(started_at),$3::timestamptz,now()) AS at
      FROM web_field_sessions WHERE operation_id=$1
    ) SELECT w.name FROM web_workshop_visits v JOIN web_workshops w ON w.id=v.workshop_id CROSS JOIN execution e
      WHERE v.equipment_id=$2 AND v.entered_at<=e.at
      AND (v.exited_at IS NULL OR v.exited_at>e.at)
      AND (v.reconciled_out_at IS NULL OR v.reconciled_out_at>e.at)
      AND COALESCE(v.source->>'entryKind','equipment')='equipment'
      ORDER BY v.entered_at DESC,v.id DESC LIMIT 1`, [operation.id, equipmentId, reportSubmission(document.checklistRun)?.at || null])).rows[0];
    if (!visit) continue;
    const name = String(visit.name);
    const branchId = /serrana/i.test(name) ? '2' : /crici[uú]ma/i.test(name) ? '29164' : /oeste/i.test(name) ? '29165' : /^(rj compressores|rj industria|rio do sul)$/i.test(name) ? '1' : null;
    const address = salesMapBranches.find(branch => branch.id === branchId)?.address;
    operation.reportLocation = [name, address].filter(Boolean).join(' · ');
  }
}
