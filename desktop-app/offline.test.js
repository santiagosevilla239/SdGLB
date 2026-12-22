const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { openQueue, captureGate } = require('./offline');

test('dos latas con el mismo código tienen IDs distintos, un peso continuo no se duplica', () => {
  const gate = captureGate();
  assert.equal(gate.stable(2, 5, '2000002005000'), undefined);
  gate.empty();
  const a = gate.stable(2, 5, '2000002005000');
  assert.equal(gate.stable(2, 5, a.internal_code).id, a.id);
  gate.empty();
  const b = gate.stable(2, 5, a.internal_code);
  assert.notEqual(a.id, b.id);
  gate.reset();
  assert.equal(gate.stable(2, 5, a.internal_code), undefined);
});

test('sin internet, reinicio, respuesta perdida y confirmación', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bambinos-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const gate = captureGate();
  gate.empty();
  const item = gate.stable(2, 5, '2000002005000');
  let queue = openQueue(dir);
  queue.save(item);
  queue.save(item);
  await assert.rejects(queue.sync(async () => { throw Error('Offline'); }), /Offline/);
  queue = openQueue(dir);
  assert.deepEqual(queue.list(), [{ ...item, synced: false }]);
  const remote = new Set();
  await assert.rejects(queue.sync(async row => { remote.add(row.id); throw Error('Sin confirmación'); }));
  assert.equal(queue.list()[0].synced, false);
  await queue.sync(async row => { remote.add(row.id); return row.id; });
  assert.equal(remote.size, 1);
  assert.equal(openQueue(dir).list()[0].synced, true);
});
