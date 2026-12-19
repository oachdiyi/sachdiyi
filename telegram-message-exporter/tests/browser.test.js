const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require('playwright');

const root = path.resolve(__dirname, '..');
const offset = 4294967296n;
let browser;

before(async () => {
  browser = await chromium.launch({ headless: true });
});

after(async () => {
  await browser?.close();
});

const aMessage = (id, text, extra = '') => `<div class="Message message-list-item" id="message-${id}" data-message-id="${id}"><div class="MessageAuthor">Alice</div><div class="message-content ${extra}"><div class="text-content">${text}<span class="MessageMeta">Edited · <span class="message-time">11:21</span></span></div></div></div>`;
const kMessage = (id, text, timestamp = '1651363200') => `<div class="bubble" data-mid="${offset + BigInt(id)}" data-timestamp="${timestamp}"><div class="message-author">Alice</div><div class="translatable-message">${text}</div><span class="time-inner">17:20</span></div>`;

async function boot(client, hash, body) {
  const context = await browser.newContext({ locale: 'en-US', timezoneId: 'UTC' });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', route => route.fulfill({ contentType: 'text/html; charset=utf-8', body: `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Telegram Web</title></head><body><div class="chat-info"><div class="peer-title">Test Channel</div></div>${body}</body></html>` }));
  await page.goto(`https://web.telegram.org/${client}/#${hash}`);
  for (const file of ['src/shared.js', 'src/extractor.js', 'src/collector.js']) {
    await page.addScriptTag({ path: path.join(root, file) });
  }
  return { context, page, errors };
}

async function scan(page) {
  return page.evaluate(() => {
    const extractor = new window.TGExtractor.DomExtractor({ window, document });
    window.testExtractor = extractor;
    const result = extractor.scan();
    return { chat: result.chat, messages: result.messages };
  });
}

async function startCollector(page, config = {}) {
  await page.evaluate(config => {
    window.events = [];
    window.seen = new Set();
    window.total = 0;
    const extractor = new window.TGExtractor.DomExtractor({ window, document });
    const collector = new window.TGCollector.HistoryCollector({
      extractor,
      config: { scrollDelayMs: 150, emptyDelayMs: 200, maxEmptyPasses: 3, maxStallPasses: 2, maxRetries: 1, ackTimeoutMs: 1000, batchSize: 2, ...config },
      emit: message => {
        window.events.push(JSON.parse(JSON.stringify(message)));
        if (message.type === 'batch') {
          let added = 0;
          for (const item of message.messages) {
            if (!window.seen.has(item.key)) {
              window.seen.add(item.key);
              added += 1;
            }
          }
          window.total += added;
          setTimeout(() => collector.handleMessage({ type: 'ack', runId: message.runId, batchId: message.batchId, added, updated: 0, total: window.total }), 0);
        }
      }
    });
    window.testCollector = collector;
    collector.start({ runId: 'run-browser', config });
  }, config);
}

test('Web A extracts clean text, sender, links, IDs, dates, and ignores hidden chats', async () => {
  const hidden = `<div style="display:none"><div class="MessageList">${aMessage('999', 'Cached other chat')}</div></div>`;
  const visible = `<div class="MessageList custom-scroll" style="height:180px;overflow-y:auto"><div class="message-date-group"><div class="sticky-date">May 1, 2022</div>${aMessage('7101', 'First line<br>Second <a href="https://example.test/source">linked line</a><div class="Reactions">99 likes</div>')}${aMessage('7100', 'Reply body', 'is-forwarded')}</div><div style="height:500px"></div></div>`;
  const fixture = await boot('a', '-1001629147115_42', hidden + visible);
  try {
    const result = await scan(fixture.page);
    assert.equal(result.chat.title, 'Test Channel');
    assert.equal(result.messages.length, 2);
    const first = result.messages.find(message => message.id === '7101');
    assert.equal(first.text, 'First line\nSecond linked line');
    assert.equal(first.sender, 'Alice');
    assert.equal(first.date, '2022-05-01');
    assert.equal(first.time, '11:21');
    assert.equal(first.sourceUrl, 'https://t.me/c/1629147115/7101');
    assert.deepEqual(first.links.map(link => link.url), ['https://example.test/source']);
    assert.equal(result.messages.some(message => message.id === '999'), false);
    assert.deepEqual(fixture.errors, []);
  } finally {
    await fixture.context.close();
  }
});

test('Web K normalizes packed IDs, reads machine timestamps, and expands collapsed posts', async () => {
  const body = `<div class="bubbles"><div class="bubbles-scrollable scrollable-y" style="height:180px;overflow-y:auto"><div class="bubbles-date-group"><div class="bubbles-date-group__title">Today</div>${kMessage('7101', 'Short<button class="show-more">Show more</button>')}</div><div style="height:500px"></div></div></div>`;
  const fixture = await boot('k', '-1629147115', body);
  try {
    await fixture.page.evaluate(() => {
      document.querySelector('.show-more').addEventListener('click', () => {
        document.querySelector('.translatable-message').innerHTML = 'Expanded first line<br>Second <a href="https://example.test/k">link</a>';
      });
    });
    const beforeExpansion = await scan(fixture.page);
    assert.equal(beforeExpansion.messages[0].text, 'Short');
    await fixture.page.evaluate(async () => {
      await window.testExtractor.expandCollapsed(window.testExtractor.findHistoryRoot());
    });
    const result = await scan(fixture.page);
    const message = result.messages[0];
    assert.equal(message.id, '7101');
    assert.equal(message.domId, String(offset + 7101n));
    assert.equal(message.text, 'Expanded first line\nSecond link');
    assert.equal(message.timestamp, '2022-05-01T00:00:00.000Z');
    assert.equal(message.sourceUrl, 'https://t.me/c/1629147115/7101');
    assert.deepEqual(message.links.map(link => link.url), ['https://example.test/k']);
    assert.deepEqual(fixture.errors, []);
  } finally {
    await fixture.context.close();
  }
});

test('collector walks older history, captures virtualized nodes, and suppresses acknowledged duplicates', async () => {
  const body = `<div class="MessageList custom-scroll" style="height:120px;overflow-y:auto"><div class="message-date-group"><div class="sticky-date">May 1, 2022</div>${aMessage('7101', 'Newest body')}</div><div style="height:500px"></div></div>`;
  const fixture = await boot('a', '-1001629147115', body);
  try {
    const olderHtml = `<div class="message-date-group"><div class="sticky-date">April 30, 2022</div>${aMessage('7000', 'Older body')}</div>`;
    await fixture.page.evaluate(olderHtml => {
      const scroll = document.querySelector('.MessageList');
      scroll.scrollTop = 80;
      window.olderAdded = false;
      scroll.addEventListener('scroll', () => {
        if (scroll.scrollTop === 0 && !window.olderAdded) {
          window.olderAdded = true;
          scroll.insertAdjacentHTML('afterbegin', olderHtml);
        }
      });
    }, olderHtml);
    await startCollector(fixture.page);
    await fixture.page.waitForFunction(() => window.events.some(event => event.type === 'complete'), null, { timeout: 10000 });
    const result = await fixture.page.evaluate(() => ({
      events: window.events,
      status: window.testCollector.state.status,
      ids: [...window.seen].map(key => key.split(':id:')[1])
    }));
    assert.equal(result.status, 'complete');
    assert.deepEqual(result.ids.sort(), ['7000', '7101']);
    const batches = result.events.filter(event => event.type === 'batch');
    const batchIds = batches.flatMap(event => event.messages.map(message => message.id));
    assert.equal(batchIds.length, new Set(batchIds).size);
    assert.equal(result.events.find(event => event.type === 'complete').reason, 'boundary');
    assert.deepEqual(fixture.errors, []);
  } finally {
    await fixture.context.close();
  }
});

test('collector captures a node added and removed before the next scheduled scan', async () => {
  const body = `<div class="MessageList custom-scroll" style="height:120px;overflow-y:auto"><div class="message-date-group"><div class="sticky-date">May 1, 2022</div>${aMessage('7101', 'Visible body')}</div><div style="height:500px"></div></div>`;
  const fixture = await boot('a', '-1001629147115', body);
  try {
    await fixture.page.evaluate(() => { document.querySelector('.MessageList').scrollTop = 60; });
    await startCollector(fixture.page, { scrollDelayMs: 5000 });
    await fixture.page.waitForFunction(() => window.events.some(event => event.type === 'batch'), null, { timeout: 5000 });
    const temporaryHtml = aMessage('7099', 'Captured before removal');
    await fixture.page.evaluate(temporaryHtml => {
      const scroll = document.querySelector('.MessageList');
      const temporary = document.createElement('div');
      temporary.innerHTML = temporaryHtml;
      const node = temporary.firstElementChild;
      scroll.append(node);
      node.remove();
    }, temporaryHtml);
    await fixture.page.waitForFunction(() => window.events.some(event => event.type === 'batch' && event.messages.some(message => message.id === '7099')), null, { timeout: 5000 });
    await fixture.page.evaluate(() => window.testCollector.cancel());
    assert.equal(await fixture.page.evaluate(() => window.seen.has('a:-1001629147115:id:7099')), true);
    assert.deepEqual(fixture.errors, []);
  } finally {
    await fixture.context.close();
  }
});

test('pause and resume preserve the collector run and reach a bounded boundary', async () => {
  const body = `<div class="MessageList custom-scroll" style="height:120px;overflow-y:auto"><div class="message-date-group"><div class="sticky-date">May 1, 2022</div>${aMessage('7101', 'Visible body')}</div><div style="height:500px"></div></div>`;
  const fixture = await boot('a', '-1001629147115', body);
  try {
    await startCollector(fixture.page, { scrollDelayMs: 5000 });
    await fixture.page.waitForFunction(() => window.events.some(event => event.type === 'batch'), null, { timeout: 5000 });
    await fixture.page.evaluate(() => window.testCollector.pause());
    await fixture.page.waitForFunction(() => window.testCollector.state.status === 'paused', null, { timeout: 3000 });
    const runId = await fixture.page.evaluate(() => window.testCollector.state.runId);
    await fixture.page.evaluate(() => window.testCollector.resume());
    await fixture.page.waitForFunction(() => window.events.some(event => event.type === 'complete'), null, { timeout: 12000 });
    assert.equal(await fixture.page.evaluate(() => window.testCollector.state.runId), runId);
    assert.deepEqual(fixture.errors, []);
  } finally {
    await fixture.context.close();
  }
});

test('zero-message detection and acknowledgement retries terminate with explicit errors', async () => {
  const empty = await boot('a', '-1001629147115', '<div class="MessageList custom-scroll" style="height:120px;overflow-y:auto"></div>');
  try {
    await startCollector(empty.page, { maxEmptyPasses: 2, emptyDelayMs: 200 });
    await empty.page.waitForFunction(() => window.events.some(event => event.type === 'error'), null, { timeout: 5000 });
    const error = await empty.page.evaluate(() => window.events.find(event => event.type === 'error'));
    assert.equal(error.code, 'NO_MESSAGES');
    assert.deepEqual(empty.errors, []);
  } finally {
    await empty.context.close();
  }
  const stalled = await boot('a', '-1001629147115', `<div class="MessageList custom-scroll" style="height:120px;overflow-y:auto">${aMessage('1', 'No acknowledgement')}</div>`);
  try {
    await stalled.page.evaluate(() => {
      window.events = [];
      const extractor = new window.TGExtractor.DomExtractor({ window, document });
      const collector = new window.TGCollector.HistoryCollector({ extractor, config: { ackTimeoutMs: 1000, maxRetries: 0, scrollDelayMs: 150, maxStallPasses: 2 }, emit: message => window.events.push(message) });
      window.testCollector = collector;
      collector.start({ runId: 'run-stalled' });
    });
    await stalled.page.waitForFunction(() => window.events.some(event => event.type === 'error'), null, { timeout: 6000 });
    const result = await stalled.page.evaluate(() => ({ events: window.events, status: window.testCollector.state.status }));
    assert.equal(result.status, 'error');
    assert.ok(result.events.filter(event => event.type === 'batch').length <= 2);
    assert.deepEqual(stalled.errors, []);
  } finally {
    await stalled.context.close();
  }
});

test('a fresh run is isolated from an older unacknowledged cancelled batch', async () => {
  const fixture = await boot('a', '-1001629147115', `<div class="MessageList custom-scroll" style="height:120px;overflow-y:auto">${aMessage('1', 'Generation isolation')}</div>`);
  try {
    await fixture.page.evaluate(() => {
      window.events = [];
      const extractor = new window.TGExtractor.DomExtractor({ window, document });
      const collector = new window.TGCollector.HistoryCollector({
        extractor,
        config: { ackTimeoutMs: 1000, maxRetries: 0, scrollDelayMs: 150, maxStallPasses: 2 },
        emit: message => {
          window.events.push(message);
          if (message.type === 'batch' && message.runId === 'run-new') {
            setTimeout(() => collector.handleMessage({ type: 'ack', runId: 'run-new', batchId: message.batchId, added: message.messages.length, updated: 0, total: message.messages.length }), 0);
          }
        }
      });
      window.testCollector = collector;
      collector.start({ runId: 'run-old' });
    });
    await fixture.page.waitForFunction(() => window.events.some(event => event.type === 'batch' && event.runId === 'run-old'), null, { timeout: 3000 });
    await fixture.page.evaluate(() => {
      window.testCollector.cancel();
      window.testCollector.start({ runId: 'run-new' });
    });
    await fixture.page.waitForFunction(() => window.events.some(event => event.type === 'complete' && event.runId === 'run-new'), null, { timeout: 5000 });
    const result = await fixture.page.evaluate(() => ({ status: window.testCollector.state.status, runId: window.testCollector.state.runId, generation: window.testCollector.state.generation }));
    assert.equal(result.status, 'complete');
    assert.equal(result.runId, 'run-new');
    assert.ok(result.generation >= 2);
    assert.deepEqual(fixture.errors, []);
  } finally {
    await fixture.context.close();
  }
});
