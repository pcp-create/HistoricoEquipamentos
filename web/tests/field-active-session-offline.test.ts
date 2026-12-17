import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const { projectField } = createRequire(import.meta.url)('../public/field-offline/project.js');

test('offline start cannot replace an open session from another operation', () => {
  for (const action of ['start_work', 'start_travel']) {
    const active = { id: 'previous-session', operation_id: 'previous-operation', kind: 'work', state: 'running' };
    const home = { email: 'technician', active, rows: [] };
    const detail = { operation: { id: 'new-operation', status: 'executing', document: { responsible: 'technician' } }, settings: { document: {} } };
    assert.throws(
      () => projectField(home, detail, { action, requestId: 'next-session', offline: { capturedAt: '2026-12-16T10:26:37Z' } }),
      /Finalize o apontamento em andamento/,
    );
    assert.equal(home.active, active);
  }
});

test('offline start works after the previous session is finished', () => {
  const home: { email: string; active: { operation_id: string } | null; rows: unknown[] } = { email: 'technician', active: null, rows: [] };
  const detail = { operation: { id: 'new-operation', status: 'executing', document: { responsible: 'technician' } }, settings: { document: {} } };
  projectField(home, detail, { action: 'start_work', requestId: 'next-session', offline: { capturedAt: '2026-12-16T10:26:37Z' } });
  assert.equal(home.active?.operation_id, 'new-operation');
});
