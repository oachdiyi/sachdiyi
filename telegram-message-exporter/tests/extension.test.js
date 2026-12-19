const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { chromium } = require('playwright');

const root = path.resolve(__dirname, '..');
const offset = 4294967296n;

async function runPackaged(client) {
  const context = await chromium.launchPersistentContext('', {
    channel: 'chromium',
    headless: true,
    args: [`--disable-extensions-except=${root}`, `--load-extension=${root}`]
  });
  const errors = [];
  try {
    let worker = context.serviceWorkers()[0];
    if (!worker) worker = await context.waitForEvent('serviceworker');
    const extensionId = new URL(worker.url()).host;
    const telegram = await context.newPage();
    telegram.on('pageerror', error => errors.push(error.message));
    const message = client === 'a'
      ? '<div class="Message" id="message-7101" data-message-id="7101"><div class="MessageAuthor">Alice</div><div class="text-content">Packaged Web A message<span class="MessageMeta"><span class="message-time">11:21</span></span></div></div>'
      : `<div class="bubble" data-mid="${offset + 7101n}" data-timestamp="1651363200"><div class="message-author">Alice</div><div class="translatable-message">Packaged Web K message</div><span class="time-inner">17:20</span></div>`;
    const history = client === 'a'
      ? `<div class="MessageList custom-scroll" style="height:180px;overflow-y:auto"><div class="message-date-group"><div class="sticky-date">May 1, 2022</div>${message}<div class="history-end">Beginning of chat</div></div></div>`
      : `<div class="bubbles"><div class="bubbles-scrollable" style="height:180px;overflow-y:auto"><div class="bubbles-date-group"><div class="bubbles-date-group__title">Today</div>${message}<div class="bubbles-end">Beginning of chat</div></div></div></div>`;
    await telegram.route('https://web.telegram.org/**', route => route.fulfill({ contentType: 'text/html; charset=utf-8', body: `<!doctype html><html lang="en"><head><title>Telegram Web</title></head><body><div class="chat-info"><div class="peer-title">Packaged Chat</div></div>${history}</body></html>` }));
    await telegram.goto(`https://web.telegram.org/${client}/#${client === 'a' ? '-1001629147115' : '-1629147115'}`);
    const dashboard = await context.newPage();
    dashboard.on('pageerror', error => errors.push(error.message));
    await dashboard.goto(`chrome-extension://${extensionId}/index.html`);
    await dashboard.waitForFunction(() => document.getElementById('connection-label').textContent === 'Connected locally', null, { timeout: 15000 });
    await dashboard.waitForFunction(() => !document.getElementById('primary-action').disabled, null, { timeout: 5000 });
    await dashboard.evaluate(() => {
      window.showSaveFilePicker = undefined;
      const input = document.querySelector('input[name="format"][value="json"]');
      input.checked = true;
      input.dispatchEvent(new Event('change', { bubbles: true }));
    });
    const downloadPromise = dashboard.waitForEvent('download', { timeout: 20000 });
    await dashboard.click('#primary-action');
    const download = await downloadPromise;
    const filePath = await download.path();
    const exported = JSON.parse(await fs.readFile(filePath, 'utf8'));
    assert.equal(exported.messages.length, 1);
    assert.equal(exported.messages[0].id, '7101');
    assert.equal(exported.messages[0].text, client === 'a' ? 'Packaged Web A message' : 'Packaged Web K message');
    assert.equal(exported.messages[0].sender, 'Alice');
    assert.equal(exported.chat.title, 'Packaged Chat');
    assert.equal(exported.complete, true);
    assert.match(download.suggestedFilename(), /\.json$/);
    await dashboard.waitForFunction(() => document.getElementById('message-count').textContent === '1', null, { timeout: 5000 });
    assert.deepEqual(errors, []);
    return { client, fileName: download.suggestedFilename(), messageCount: exported.messages.length };
  } finally {
    await context.close();
  }
}

test('packaged MV3 extension extracts and downloads a real Web A fixture through the dashboard', async () => {
  const result = await runPackaged('a');
  assert.equal(result.messageCount, 1);
});

test('packaged MV3 extension extracts and downloads a real Web K fixture through the dashboard', async () => {
  const result = await runPackaged('k');
  assert.equal(result.messageCount, 1);
});

test('dashboard restart resumes an interrupted run without duplicate messages', async () => {
  const context = await chromium.launchPersistentContext('', {
    channel: 'chromium',
    headless: true,
    args: [`--disable-extensions-except=${root}`, `--load-extension=${root}`]
  });
  const errors = [];
  try {
    let worker = context.serviceWorkers()[0];
    if (!worker) worker = await context.waitForEvent('serviceworker');
    const extensionId = new URL(worker.url()).host;
    const telegram = await context.newPage();
    const message = '<div class="Message" id="message-7101" data-message-id="7101"><div class="MessageAuthor">Alice</div><div class="text-content">Recovery message<span class="MessageMeta"><span class="message-time">11:21</span></span></div></div>';
    await telegram.route('https://web.telegram.org/**', route => route.fulfill({ contentType: 'text/html; charset=utf-8', body: `<!doctype html><html lang="en"><head><title>Telegram Web</title></head><body><div class="chat-info"><div class="peer-title">Recovery Chat</div></div><div class="MessageList custom-scroll" style="height:120px;overflow-y:auto"><div class="message-date-group"><div class="sticky-date">May 1, 2022</div>${message}</div><div style="height:500px"></div></div></body></html>` }));
    await telegram.goto('https://web.telegram.org/a/#-1001629147115');
    const dashboard = await context.newPage();
    dashboard.on('pageerror', error => errors.push(error.message));
    await dashboard.goto(`chrome-extension://${extensionId}/index.html`);
    await dashboard.waitForFunction(() => document.getElementById('connection-label').textContent === 'Connected locally', null, { timeout: 15000 });
    await dashboard.evaluate(() => {
      window.showSaveFilePicker = undefined;
      const input = document.querySelector('input[name="format"][value="json"]');
      input.checked = true;
      input.dispatchEvent(new Event('change', { bubbles: true }));
      for (const [id, value] of [['config-delay', '150'], ['config-stalls', '30']]) {
        const setting = document.getElementById(id);
        setting.value = value;
        setting.dispatchEvent(new Event('change', { bubbles: true }));
      }
    });
    await dashboard.click('#primary-action');
    await dashboard.waitForFunction(() => document.getElementById('message-count').textContent === '1', null, { timeout: 5000 });
    await dashboard.close();
    const recovered = await context.newPage();
    recovered.on('pageerror', error => errors.push(error.message));
    const downloadPromise = recovered.waitForEvent('download', { timeout: 20000 });
    await recovered.goto(`chrome-extension://${extensionId}/index.html`);
    const download = await downloadPromise;
    const exported = JSON.parse(await fs.readFile(await download.path(), 'utf8'));
    assert.equal(exported.messages.length, 1);
    assert.equal(exported.messages[0].id, '7101');
    assert.equal(exported.messages[0].text, 'Recovery message');
    assert.equal(exported.complete, false);
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});
