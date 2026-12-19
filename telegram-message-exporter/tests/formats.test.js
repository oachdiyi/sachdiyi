const test = require('node:test');
const assert = require('node:assert/strict');
const Formats = require('../src/formats.js');

const messages = [
  { id: '2', domId: '2', timestamp: '2024-01-02T03:04:05.000Z', date: '2024-01-02', time: '03:04', sender: 'Alice', text: 'Hello\n"world"', links: [{ text: 'site', url: 'https://example.test?a=1&b=2' }], media: [], kind: 'text', sourceUrl: 'https://t.me/c/1/2', client: 'a' },
  { id: '1', domId: '4294967297', timestamp: null, date: null, dateLabel: 'Unknown day', time: '10:00', sender: null, text: '<script>alert(1)</script>', links: [], media: [{ type: 'photo', url: null }], kind: 'media', sourceUrl: null, client: 'k' }
];
const meta = { chat: { title: 'A <chat>', chatId: 'a:-1001', client: 'a', route: '-1001' }, count: 2, exportedAt: '2024-01-03T00:00:00.000Z', complete: false, stopReason: 'boundary' };

function render(format) {
  const writer = Formats.createWriter(format);
  let output = writer.header(meta);
  messages.forEach((message, index) => { output += writer.message(message, index, meta); });
  return output + writer.footer(meta);
}

test('JSON output is valid streaming JSON with metadata and message fields', () => {
  const value = JSON.parse(render('json'));
  assert.equal(value.messageCount, 2);
  assert.equal(value.messages.length, 2);
  assert.equal(value.messages[0].text, 'Hello\n"world"');
  assert.equal(value.messages[1].domId, '4294967297');
  assert.equal(value.complete, false);
});

test('CSV output quotes newlines, quotes, links, and spreadsheet formulas', () => {
  const output = render('csv');
  assert.ok(output.startsWith('\uFEFF"message_id"'));
  assert.match(output, /"Hello\n""world"""/);
  assert.match(output, /https:\/\/example\.test\?a=1&b=2/);
  const formula = Formats.csvCell('=HYPERLINK("https://bad.test")', true);
  assert.ok(formula.startsWith('"\'='));
});

test('HTML output escapes message content and uses no remote assets', () => {
  const output = render('html');
  assert.doesNotMatch(output, /<script>alert/);
  assert.match(output, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.match(output, /rel="noreferrer noopener"/);
  assert.doesNotMatch(output, /<script src|<link[^>]+href="https:/i);
});

test('TXT output includes timestamps, sender, ID, content, and available links', () => {
  const output = render('txt');
  assert.match(output, /Alice \(ID: 2\)/);
  assert.match(output, /Hello\n"world"/);
  assert.match(output, /Links: https:\/\/example\.test/);
  assert.match(output, /History boundary: oldest accessible boundary|History boundary: boundary/);
});
