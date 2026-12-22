const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

function openQueue(dir) {
  fs.mkdirSync(dir, { recursive: true });
  const record = id => path.join(dir, id + '.json');
  const ack = id => path.join(dir, id + '.sent');
  function atomic(file, contents) {
    const tmp = file + '.' + randomUUID() + '.tmp';
    try {
      fs.writeFileSync(tmp, contents, { flag: 'wx', flush: true });
      fs.renameSync(tmp, file);
      if (process.platform !== 'win32') {
        const fd = fs.openSync(dir, 'r');
        try { fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
      }
    } finally { fs.rmSync(tmp, { force: true }); }
  }
  return {
    save(item) {
      if (!fs.existsSync(record(item.id))) atomic(record(item.id), JSON.stringify(item));
      return item;
    },
    list() {
      return fs.readdirSync(dir).filter(name => /^[0-9a-f-]{36}\.json$/.test(name))
        .map(name => {
          const item = JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'));
          return { ...item, synced: fs.existsSync(ack(item.id)) };
        }).sort((a, b) => a.weighedAt.localeCompare(b.weighedAt));
    },
    async sync(send, limit = 20) {
      const items = this.list().filter(item => !item.synced).slice(0, limit);
      for (const { synced, ...item } of items) {
        if (await send(item) !== item.id) throw Error('El servidor no confirmó la lata.');
        atomic(ack(item.id), 'OK\n');
      }
    }
  };
}

function captureGate(uuid = randomUUID, clock = () => new Date()) {
  let candidate, armed = false;
  return {
    reset() { armed = false; candidate = undefined; },
    empty() { armed = true; candidate = undefined; },
    stable(plu, peso, internal_code) {
      if (armed && Number.isInteger(plu) && plu > 0 && plu <= 999999 &&
          Number.isFinite(peso) && peso >= 0.2 && peso < 100) {
        candidate = { id: uuid(), plu, peso, internal_code, weighedAt: clock().toISOString() };
        armed = false;
      }
      return candidate;
    },
    current() { return candidate; },
  };
}
module.exports = { openQueue, captureGate };
