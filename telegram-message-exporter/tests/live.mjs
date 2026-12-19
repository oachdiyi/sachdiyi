import { chromium } from 'playwright';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const profile = process.env.TELEGRAM_PROFILE_DIR;
const target = process.env.TELEGRAM_TEST_URL;
const timeout = Number(process.env.TELEGRAM_TEST_TIMEOUT_MS || 600000);

if (!profile || !target) {
  console.error('Set TELEGRAM_PROFILE_DIR to an existing authenticated Chromium profile and TELEGRAM_TEST_URL to one open Web A or Web K chat URL.');
  process.exit(2);
}
if (!/^https:\/\/web\.telegram\.org\/[ak]\//.test(target)) {
  throw new Error('TELEGRAM_TEST_URL must be an https://web.telegram.org/a/ or /k/ chat URL.');
}

const context = await chromium.launchPersistentContext(profile, {
  channel: 'chromium',
  headless: false,
  args: [`--disable-extensions-except=${root}`, `--load-extension=${root}`]
});

try {
  let worker = context.serviceWorkers()[0];
  if (!worker) worker = await context.waitForEvent('serviceworker');
  const page = context.pages()[0] || await context.newPage();
  await page.goto(target);
  await page.waitForFunction(() => document.querySelector('.Message[data-message-id], .Message[id^="message-"], .bubble[data-mid]'), null, { timeout: 180000 });
  const result = await worker.evaluate(async ({ target, timeout }) => {
    const tabs = await chrome.tabs.query({ url: ['https://web.telegram.org/a/*', 'https://web.telegram.org/k/*'] });
    const tab = tabs.find(candidate => candidate.url === target);
    if (!tab) throw new Error('The exact test chat tab was not found. Close other Telegram tabs or check TELEGRAM_TEST_URL.');
    try {
      await chrome.tabs.sendMessage(tab.id, { type: 'ping' });
    } catch {
      await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['src/shared.js', 'src/extractor.js', 'src/collector.js', 'src/content.js'] });
    }
    const port = chrome.tabs.connect(tab.id, { name: 'telegram-message-exporter' });
    return new Promise((resolve, reject) => {
      const messages = new Map();
      const runId = crypto.randomUUID();
      const timer = setTimeout(() => {
        try { port.postMessage({ type: 'cancel', runId }); } catch {}
        port.disconnect();
        reject(new Error('Live extraction timed out.'));
      }, timeout);
      port.onMessage.addListener(message => {
        if (message.type === 'ready') {
          if (!message.chat) {
            clearTimeout(timer);
            reject(new Error('Open a chat before running the live test.'));
            return;
          }
          port.postMessage({ type: 'start', runId, config: { scrollDelayMs: 500, maxStallPasses: 6, batchSize: 100 } });
        } else if (message.type === 'batch' && message.runId === runId) {
          let added = 0;
          for (const item of message.messages) {
            if (!messages.has(item.key)) added += 1;
            messages.set(item.key, item);
          }
          port.postMessage({ type: 'ack', runId, batchId: message.batchId, added, updated: 0, total: messages.size });
        } else if (message.type === 'complete' && message.runId === runId) {
          clearTimeout(timer);
          const values = [...messages.values()];
          port.disconnect();
          resolve({
            client: message.chatId.split(':')[0],
            chatId: message.chatId,
            count: values.length,
            uniqueIds: new Set(values.map(item => item.id || item.key)).size,
            missingSender: values.filter(item => !item.sender).length,
            missingTimestamp: values.filter(item => !item.timestamp && !item.time && !item.dateLabel).length,
            withLinks: values.filter(item => item.links?.length).length,
            reason: message.reason,
            complete: message.complete
          });
        } else if (message.type === 'error' && message.runId === runId) {
          clearTimeout(timer);
          port.disconnect();
          reject(new Error(message.code + ': ' + message.message));
        }
      });
    });
  }, { target, timeout });
  if (!result.count || result.count !== result.uniqueIds) throw new Error('Live extraction returned zero messages or duplicate identities.');
  console.log(JSON.stringify(result, null, 2));
} finally {
  await context.close();
}
