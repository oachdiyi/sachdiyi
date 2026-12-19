const test = require('node:test');
const assert = require('node:assert/strict');
const Shared = require('../src/shared.js');

test('normalizes Web K channel IDs without losing the raw DOM ID', () => {
  const offset = Shared.MESSAGE_ID_OFFSET;
  assert.deepEqual(Shared.normalizeMessageId(String(offset + 7101n), 'k'), { id: '7101', domId: String(offset + 7101n) });
  assert.deepEqual(Shared.normalizeMessageId('7101', 'a'), { id: '7101', domId: '7101' });
  assert.equal(Shared.normalizeMessageId('1.5', 'a').id, null);
  assert.equal(Shared.normalizeMessageId(String(offset * 2n), 'k').id, null);
});

test('builds private and public source links only when the route identifies them', () => {
  const privateChat = { route: '-1001629147115_42', client: 'a' };
  assert.equal(Shared.getSourceUrl(privateChat, '7101', '7101'), 'https://t.me/c/1629147115/7101');
  assert.equal(Shared.getSourceUrl({ route: '@telegram', client: 'k' }, '42', '42'), 'https://t.me/telegram/42');
  assert.equal(Shared.getSourceUrl({ route: '-123', client: 'a' }, '42', '42'), null);
  assert.equal(Shared.getSourceUrl({ route: '-1629147115', client: 'k' }, '42', String(Shared.MESSAGE_ID_OFFSET + 42n)), 'https://t.me/c/1629147115/42');
});

test('parses machine timestamps and displayed dates without inventing unknown labels', () => {
  const now = new Date(2024, 4, 15, 12, 0, 0);
  assert.equal(Shared.parseMachineTimestamp('1651363200'), 1651363200000);
  assert.equal(Shared.parseMachineTimestamp('2022-05-01T12:00:00Z'), Date.parse('2022-05-01T12:00:00Z'));
  assert.equal(Shared.parseDateLabel('May 1, 2022', 'en', now), '2022-05-01');
  assert.equal(Shared.parseDateLabel('Today', 'en', now), '2024-05-15');
  assert.equal(Shared.parseDateLabel('Yesterday', 'en', now), '2024-05-14');
  assert.equal(Shared.parseDateLabel('1 мая 2022 г.', 'ru', now), '2022-05-01');
  assert.equal(Shared.parseDateLabel('Unknown calendar label', 'en', now), null);
  assert.equal(Shared.combineDateAndTime('2022-05-01', '11:21 PM'), new Date(2022, 4, 1, 23, 21).getTime());
});

test('creates stable keys and merges richer captures idempotently', () => {
  const base = { id: '9', chatId: 'a:-10013', text: 'short', links: [], media: [], revision: 1, contentHash: 'short-hash' };
  const key = Shared.createMessageKey(base.chatId, base);
  assert.equal(key, Shared.createMessageKey(base.chatId, { ...base }));
  const first = Shared.mergeMessages(base, { ...base, text: 'a much longer capture', links: [{ text: 'link', url: 'https://example.test' }] });
  assert.equal(first.changed, true);
  assert.equal(first.record.text, 'a much longer capture');
  const second = Shared.mergeMessages(first.record, { ...base, text: 'short' });
  assert.equal(second.changed, false);
  assert.equal(second.record.text, 'a much longer capture');
  assert.equal(second.record.links.length, 1);
  const edited = Shared.mergeMessages({ ...base, text: 'short', contentHash: 'old' }, { ...base, text: 'other', contentHash: 'new' });
  assert.equal(edited.changed, true);
  assert.equal(edited.record.text, 'other');
  assert.equal(edited.record.contentHash, 'new');
});

test('sanitizes filenames and escapes HTML', () => {
  assert.equal(Shared.safeFilePart('a/b:c*d?'), 'a-b-c-d-');
  assert.equal(Shared.escapeHtml('<img src=x onerror="alert(1)">'), '&lt;img src=x onerror=&quot;alert(1)&quot;&gt;');
  assert.match(Shared.formatFileName('My chat', 'json', '2024-01-02T03:04:05Z'), /^My chat-2024-01-02-03-04-05\.json$/);
});
