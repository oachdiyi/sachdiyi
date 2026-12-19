(function () {
  'use strict';

  if (window.__telegramMessageExporterLoaded) return;
  window.__telegramMessageExporterLoaded = true;

  const PORT_NAME = 'telegram-message-exporter';
  let activePort = null;
  const extractor = new window.TGExtractor.DomExtractor({ window, document });
  const collector = new window.TGCollector.HistoryCollector({
    extractor,
    emit: message => {
      if (activePort) activePort.postMessage(message);
    }
  });

  function handleCommand(message) {
    if (!message || !message.type) return;
    if (message.type === 'start') {
      collector.start({ runId: message.runId, config: message.config, resume: Boolean(message.resume) });
    } else if (message.type === 'pause') {
      collector.pause();
    } else if (message.type === 'resume') {
      collector.start({ runId: message.runId || collector.state.runId, config: message.config || collector.config, resume: true });
    } else if (message.type === 'cancel') {
      collector.cancel();
    } else if (message.type === 'recover') {
      collector.recover();
    } else if (message.type === 'ack' || message.type === 'nack') {
      collector.handleMessage(message);
    } else if (message.type === 'scan') {
      const result = extractor.scan();
      activePort?.postMessage({ type: 'scan-result', runId: message.runId, chat: result.chat, messages: result.messages });
    }
  }

  chrome.runtime.onConnect.addListener(port => {
    if (port.name !== PORT_NAME) return;
    if (activePort && activePort !== port) {
      try {
        activePort.postMessage({ type: 'replaced' });
        activePort.disconnect();
      } catch {
        activePort = null;
      }
    }
    activePort = port;
    port.onMessage.addListener(handleCommand);
    port.onDisconnect.addListener(() => {
      if (activePort !== port) return;
      activePort = null;
      collector.pause();
    });
    port.postMessage({ type: 'ready', status: collector.getStatus(), chat: extractor.getChat() });
  });

  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (!message || message.type !== 'ping') return false;
    sendResponse({ ok: true, status: collector.getStatus(), chat: extractor.getChat() });
    return false;
  });
})();
