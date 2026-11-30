import { test } from 'node:test';
import assert from 'node:assert/strict';
import { automaticOperation, resolveOperation } from '../lib/equipment-management/automatic-operation';
const readings = [{ date: '2026-01-01', meter: 100 }, { date: '2026-01-11', meter: 180 }];
test('automatic daily hours from the latest two distinct maintenance dates', () => {
  assert.equal(automaticOperation([...readings, readings[1], { date: '2025-01-01', meter: 0 }])?.hoursDay, 8);
  assert.equal(resolveOperation({ hoursDay: 24 }, readings).operationMode, 'automatic');
  assert.equal(resolveOperation({ operationMode: 'manual', hoursDay: 12 }, readings).hoursDay, 12);
  assert.equal(resolveOperation({ hoursDay: 24 }, readings.slice(0, 1)).operationMode, 'manual');
});
test('rejects resets, impossible readings and conflicting readings on the same day', () => {
  assert.equal(automaticOperation([readings[0], { date: '2026-01-11', meter: 90 }]), null);
  assert.equal(automaticOperation([readings[0], { date: '2026-01-11', meter: 999999 }]), null);
  assert.equal(automaticOperation([...readings, { date: '2026-01-11', meter: 181 }]), null);
  assert.equal(automaticOperation(readings, undefined, '2026-01-05'), null);
  assert.equal(automaticOperation([readings[0], { date: '2026-01-11', meter: 100 }])?.hoursDay, 0);
});
test('rental rate uses active days and rejects missing usage evidence', () => {
  assert.equal(automaticOperation(readings, { intervals: [{ start: '2026-01-06', end: '2026-01-11' }], incomplete: false })?.hoursDay, 16);
  assert.equal(automaticOperation(readings, { intervals: [], incomplete: false }), null);
  assert.equal(automaticOperation(readings, { intervals: [], incomplete: true }), null);
});
test('batch history includes imported checklists and recalculates after a new maintenance', async () => {
  const { PGlite } = await import('@electric-sql/pglite');
  const { operationReadings } = await import('../lib/equipment-management/automatic-operation-store');
  const db = new PGlite();
  try {
    await db.exec('CREATE TABLE web_equipment_events(equipment_id bigint,kind text,document jsonb); CREATE TABLE web_equipment_plans(equipment_id bigint,document jsonb);');
    await db.query("INSERT INTO web_equipment_events VALUES(1,'settings',$1)", [JSON.stringify({ source: 'iliot-readings', evidence: { latest: readings[1], previous: [readings[0]] } })]);
    const before = (await operationReadings(['1'], db as any)).get('1')!;
    assert.equal(automaticOperation(before)?.hoursDay, 8);
    await db.query("INSERT INTO web_equipment_events VALUES(1,'maintenance',$1)", [JSON.stringify({ intervention: { date: '2026-01-21', meter: 300 } })]);
    const after = (await operationReadings(['1'], db as any)).get('1')!;
    assert.equal(automaticOperation(after)?.hoursDay, 12);
    assert.equal(resolveOperation({ operationMode: 'manual', hoursDay: 6 }, after).hoursDay, 6);
  } finally { await db.close(); }
});
