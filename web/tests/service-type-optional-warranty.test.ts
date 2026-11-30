import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
import { saveRegistry } from '../lib/service-orders/registries';

test('service types persist and clear optional warranty fields', async () => {
  const db = new PGlite();
  const g = globalThis as any, previous = g.historyPool;
  g.historyPool = { connect: async () => ({ query: db.query.bind(db), release() {} }) };
  try {
    await db.exec(`CREATE TABLE service_order_registries (
      kind text, id integer, name text, active boolean, warranty_id integer,
      warranty_description text, creates_maintenance_plan boolean,
      maintenance_interval_hours numeric, payload jsonb, updated_by text,
      updated_at timestamptz DEFAULT now(), PRIMARY KEY(kind,id)
    )`);
    const base = { id: 17, name: 'BAIXA INTERNA', active: true, creates_maintenance_plan: false };
    await saveRegistry('service-types', { ...base, warranty_id: 4, warranty_description: '90 dias' });
    for (const warranty of [
      { warranty_id: '', warranty_description: '' },
      { warranty_id: null, warranty_description: null },
      {},
    ]) {
      await saveRegistry('service-types', { ...base, ...warranty });
      const { rows } = await db.query('SELECT warranty_id,warranty_description FROM service_order_registries');
      assert.deepEqual(rows, [{ warranty_id: null, warranty_description: null }]);
    }
    await assert.rejects(saveRegistry('service-types', { ...base, warranty_id: -1 }), /garantia/);
    await assert.rejects(saveRegistry('service-types', { ...base, warranty_description: 10 }), /garantia/);
  } finally {
    g.historyPool = previous;
    await db.close();
  }
});
