'use strict';

const CONTENT_FILES = ['src/shared.js', 'src/extractor.js', 'src/collector.js', 'src/content.js'];
const DASHBOARD_PATH = 'index.html';

chrome.action.onClicked.addListener(async () => {
  const dashboardUrl = chrome.runtime.getURL(DASHBOARD_PATH);
  const tabs = await chrome.tabs.query({});
  const existing = tabs.find(tab => tab.url === dashboardUrl);
  if (existing) {
    await chrome.tabs.update(existing.id, { active: true });
    if (existing.windowId !== undefined) await chrome.windows.update(existing.windowId, { focused: true });
    return;
  }
  await chrome.tabs.create({ url: dashboardUrl });
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || message.type !== 'ensure-content-script') return false;
  (async () => {
    const tabId = Number(message.tabId);
    if (!Number.isInteger(tabId)) throw new Error('A valid Telegram tab is required.');
    try {
      const response = await chrome.tabs.sendMessage(tabId, { type: 'ping' });
      if (response?.ok) return { ok: true, alreadyInjected: true, chat: response.chat };
    } catch {
      void 0;
    }
    await chrome.scripting.executeScript({ target: { tabId }, files: CONTENT_FILES });
    const response = await chrome.tabs.sendMessage(tabId, { type: 'ping' });
    return { ok: Boolean(response?.ok), alreadyInjected: false, chat: response?.chat };
  })().then(sendResponse).catch(error => sendResponse({ ok: false, error: error.message || String(error) }));
  return true;
});
