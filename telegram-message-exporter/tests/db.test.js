const test = require('node:test');
const assert = require('node:assert/strict');
const { IDBFactory, IDBKeyRange } = require('fake-indexeddb');
const { CheckpointDB } = require('../src/db.js');

async function database() {
  const db = new CheckpointDB({ indexedDB: new IDBFactory(), keyRange: IDBKeyRange });
  await db.open();
  return db;
}

function message(id, text, chatId = 'k:-1001') {
  return {
    key: chatId + ':id:' + id,
    chatId,
    id,
    sortKey: id.padStart(20, '0'),
    text,
    sender: 'Sender',
    timestamp: null,
    links: [],
    media: [],
    contentHash: text,
    revision: 1
  };
}

function batch(messages, chatId = 'k:-1001') {
  return { chatId, chat: { chatId, title: 'Chat', client: 'k', route: '-1001' }, messages, frontier: { oldestKey: messages[0]?.key } };
}

test('checkpoint commits are idempotent and merge richer message captures', async () => {
  const db = await database();
  const first = await db.commitBatch(batch([message('2', 'second'), message('1', 'first')]));
  assert.equal(first.added, 2);
  assert.equal(first.total, 2);
  const duplicate = await db.commitBatch(batch([message('2', 'second'), message('1', 'first')]));
  assert.equal(duplicate.added, 0);
  assert.equal(duplicate.total, 2);
  const richer = await db.commitBatch(batch([message('1', 'first with expanded text')]));
  assert.equal(richer.updated, 1);
  assert.equal(richer.total, 2);
  const stored = [];
  for await (const item of db.iterateMessages('k:-1001', 1)) stored.push(item);
  assert.deepEqual(stored.map(item => item.id), ['1', '2']);
  assert.equal(stored[0].text, 'first with expanded text');
  db.close();
});

test('checkpoint runs resume counts and clear only the selected chat', async () => {
  const db = await database();
  await db.saveRun({ chatId: 'k:-1001', runId: 'run-1', count: 0, status: 'running' });
  await db.commitBatch(batch([message('1', 'one')]));
  await db.commitBatch(batch([message('1', 'other chat', 'a:-1002')], 'a:-1002'));
  const run = await db.updateRun('k:-1001', { status: 'paused', elapsedMs: 1234 });
  assert.equal(run.count, 1);
  assert.equal(run.status, 'paused');
  assert.equal(await db.count('a:-1002'), 1);
  await db.clearChat('k:-1001');
  assert.equal(await db.count('k:-1001'), 0);
  assert.equal(await db.count('a:-1002'), 1);
  assert.equal(await db.getRun('k:-1001'), undefined);
  db.close();
});

test('cursor pagination does not skip records with adjacent sort keys', async () => {
  const db = await database();
  const values = Array.from({ length: 25 }, (_, index) => message(String(index + 1), 'message ' + index));
  await db.commitBatch(batch(values));
  const stored = [];
  for await (const item of db.iterateMessages('k:-1001', 7)) stored.push(item.id);
  assert.equal(stored.length, 25);
  assert.deepEqual(stored, values.map(item => item.id));
  db.close();
});
