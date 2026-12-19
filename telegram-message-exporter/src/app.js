(function () {
  'use strict';

  const Shared = window.TGShared;
  const Formats = window.TGFormats;
  const DB = window.TGDB;
  const PORT_NAME = 'telegram-message-exporter';
  const CIRCUMFERENCE = 326.73;
  const $ = id => document.getElementById(id);
  const state = {
    db: new DB.CheckpointDB(),
    tabs: [],
    tab: null,
    port: null,
    chat: null,
    run: null,
    settings: {
      theme: 'system',
      seed: '#2481cc',
      format: 'txt',
      config: { batchSize: 100, scrollDelayMs: 450, maxStallPasses: 6 }
    },
    fileHandle: null,
    fileName: null,
    activeSink: null,
    sessionStartedAt: 0,
    sessionAdded: 0,
    speedEvents: [],
    batchChain: Promise.resolve(),
    reconnectAttempts: 0,
    reconnectTimer: null,
    readyTimer: null,
    intentionalDisconnect: false,
    resumeAfterReconnect: false,
    toastTimer: null,
    extractionStatus: null
  };

  function selectedFormat() {
    return document.querySelector('input[name="format"]:checked')?.value || state.settings.format;
  }

  function isWriting() {
    return state.run?.status === 'writing';
  }

  function isRunning() {
    if (['paused', 'interrupted', 'cancelled', 'error', 'writing', 'complete'].includes(state.run?.status)) return false;
    return state.extractionStatus ? state.extractionStatus.status === 'running' : state.run?.status === 'running';
  }

  function isBusy() {
    return isRunning() || isWriting();
  }

  function toast(message, kind) {
    const element = $('toast');
    clearTimeout(state.toastTimer);
    element.textContent = message;
    element.dataset.kind = kind || 'info';
    element.hidden = false;
    state.toastTimer = setTimeout(() => {
      element.hidden = true;
    }, kind === 'error' ? 7000 : 4000);
  }

  function hexToHsl(hex) {
    const value = /^#?([0-9a-f]{6})$/i.exec(hex || '');
    if (!value) return { h: 215, s: 55, l: 50 };
    const number = parseInt(value[1], 16);
    const red = ((number >> 16) & 255) / 255;
    const green = ((number >> 8) & 255) / 255;
    const blue = (number & 255) / 255;
    const maximum = Math.max(red, green, blue);
    const minimum = Math.min(red, green, blue);
    const delta = maximum - minimum;
    let hue = 0;
    if (delta) {
      if (maximum === red) hue = ((green - blue) / delta) % 6;
      else if (maximum === green) hue = (blue - red) / delta + 2;
      else hue = (red - green) / delta + 4;
      hue *= 60;
      if (hue < 0) hue += 360;
    }
    const lightness = (maximum + minimum) / 2;
    const saturation = delta ? delta / (1 - Math.abs(2 * lightness - 1)) : 0;
    return { h: hue, s: saturation * 100, l: lightness * 100 };
  }

  function hslToHex(hue, saturation, lightness) {
    const h = ((hue % 360) + 360) % 360;
    const s = Math.max(0, Math.min(100, saturation)) / 100;
    const l = Math.max(0, Math.min(100, lightness)) / 100;
    const chroma = (1 - Math.abs(2 * l - 1)) * s;
    const section = h / 60;
    const x = chroma * (1 - Math.abs((section % 2) - 1));
    const values = section < 1 ? [chroma, x, 0] : section < 2 ? [x, chroma, 0] : section < 3 ? [0, chroma, x] : section < 4 ? [0, x, chroma] : section < 5 ? [x, 0, chroma] : [chroma, 0, x];
    const match = l - chroma / 2;
    return '#' + values.map(value => Math.round((value + match) * 255).toString(16).padStart(2, '0')).join('');
  }

  function applyPalette(seed) {
    const source = hexToHsl(seed);
    const dark = document.documentElement.dataset.theme === 'dark';
    const roles = {
      '--md-primary': hslToHex(source.h, Math.max(35, source.s), dark ? 80 : 38),
      '--md-on-primary': hslToHex(source.h, 30, dark ? 20 : 100),
      '--md-primary-container': hslToHex(source.h, Math.max(30, source.s * .75), dark ? 30 : 90),
      '--md-on-primary-container': hslToHex(source.h, Math.max(30, source.s * .7), dark ? 90 : 15),
      '--md-secondary': hslToHex(source.h + 24, Math.min(35, source.s * .55), dark ? 78 : 40),
      '--md-on-secondary': hslToHex(source.h + 24, 25, dark ? 20 : 100),
      '--md-secondary-container': hslToHex(source.h + 24, Math.min(40, source.s * .55), dark ? 30 : 90),
      '--md-on-secondary-container': hslToHex(source.h + 24, 30, dark ? 90 : 15),
      '--md-tertiary': hslToHex(source.h + 68, Math.max(25, source.s * .65), dark ? 80 : 42),
      '--md-tertiary-container': hslToHex(source.h + 68, Math.max(30, source.s * .6), dark ? 30 : 90),
      '--md-on-tertiary-container': hslToHex(source.h + 68, 35, dark ? 90 : 16),
      '--md-surface': hslToHex(source.h, Math.min(22, source.s * .25), dark ? 10 : 98),
      '--md-surface-dim': hslToHex(source.h, Math.min(18, source.s * .2), dark ? 10 : 87),
      '--md-surface-container-lowest': hslToHex(source.h, Math.min(20, source.s * .2), dark ? 7 : 100),
      '--md-surface-container-low': hslToHex(source.h, Math.min(20, source.s * .22), dark ? 14 : 96),
      '--md-surface-container': hslToHex(source.h, Math.min(20, source.s * .22), dark ? 18 : 93),
      '--md-surface-container-high': hslToHex(source.h, Math.min(20, source.s * .22), dark ? 24 : 90),
      '--md-on-surface': hslToHex(source.h, Math.min(16, source.s * .18), dark ? 90 : 12),
      '--md-on-surface-variant': hslToHex(source.h, Math.min(18, source.s * .2), dark ? 78 : 38),
      '--md-outline': hslToHex(source.h, Math.min(16, source.s * .18), dark ? 60 : 48),
      '--md-outline-variant': hslToHex(source.h, Math.min(18, source.s * .2), dark ? 32 : 82),
      '--md-error': dark ? '#ffb4ab' : '#ba1a1a',
      '--md-error-container': dark ? '#93000a' : '#ffdad6',
      '--md-on-error-container': dark ? '#ffdad6' : '#410002'
    };
    Object.entries(roles).forEach(([name, value]) => document.documentElement.style.setProperty(name, value));
    document.querySelectorAll('.swatch').forEach(button => button.classList.toggle('active', button.dataset.color.toLowerCase() === seed.toLowerCase()));
  }

  function applyTheme() {
    const theme = state.settings.theme;
    const dark = theme === 'dark' || (theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    document.documentElement.dataset.themePreference = theme;
    applyPalette(state.settings.seed);
    $('theme-toggle').setAttribute('aria-label', 'Theme: ' + theme + '. Change color theme');
  }

  async function saveSettings() {
    try {
      await chrome.storage.local.set({ settings: state.settings });
    } catch {
      toast('Settings could not be saved locally.', 'error');
    }
  }

  async function loadSettings() {
    try {
      const result = await chrome.storage.local.get('settings');
      if (result.settings) {
        state.settings = {
          ...state.settings,
          ...result.settings,
          config: { ...state.settings.config, ...(result.settings.config || {}) }
        };
      }
    } catch {
      void 0;
    }
    const formatInput = document.querySelector('input[name="format"][value="' + state.settings.format + '"]');
    if (formatInput) formatInput.checked = true;
    $('seed-color').value = state.settings.seed;
    $('config-batch').value = state.settings.config.batchSize;
    $('config-delay').value = state.settings.config.scrollDelayMs;
    $('config-stalls').value = state.settings.config.maxStallPasses;
    applyTheme();
  }

  function setConnection(mode, label) {
    $('connection-pill').dataset.state = mode;
    $('connection-label').textContent = label;
  }

  function formatElapsed(milliseconds) {
    const totalSeconds = Math.max(0, Math.floor((Number(milliseconds) || 0) / 1000));
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;
    return hours
      ? String(hours).padStart(2, '0') + ':' + String(minutes).padStart(2, '0') + ':' + String(seconds).padStart(2, '0')
      : String(minutes).padStart(2, '0') + ':' + String(seconds).padStart(2, '0');
  }

  function currentElapsed() {
    const saved = Number(state.run?.elapsedMs) || 0;
    return saved + (state.sessionStartedAt ? Date.now() - state.sessionStartedAt : 0);
  }

  function currentSpeed() {
    const cutoff = Date.now() - 6000;
    state.speedEvents = state.speedEvents.filter(event => event.time >= cutoff);
    const count = state.speedEvents.reduce((total, event) => total + event.count, 0);
    const seconds = Math.min(6, Math.max(1, (Date.now() - (state.speedEvents[0]?.time || Date.now())) / 1000));
    return count / seconds;
  }

  function renderStats() {
    $('message-count').textContent = Number(state.run?.count || 0).toLocaleString();
    $('export-speed').textContent = currentSpeed().toFixed(1);
    $('elapsed-time').textContent = formatElapsed(currentElapsed());
  }

  function renderChat() {
    const summary = $('chat-summary');
    summary.hidden = !state.chat;
    $('open-telegram').disabled = !state.tab;
    if (!state.chat) return;
    $('chat-title').textContent = state.chat.title || state.chat.route;
    $('chat-meta').textContent = 'Web ' + state.chat.client.toUpperCase() + ' · ' + state.chat.route;
    $('chat-avatar').textContent = (state.chat.title || 'T').trim().charAt(0) || 'T';
  }

  function renderCheckpoint() {
    const run = state.run;
    $('checkpoint-status').textContent = run ? run.status.replace(/^./, letter => letter.toUpperCase()) : 'No checkpoint';
    $('checkpoint-time').textContent = run?.updatedAt ? new Date(run.updatedAt).toLocaleString() : '—';
    $('checkpoint-boundary').textContent = run?.complete ? 'Beginning reached' : run?.stopReason === 'boundary' ? 'Oldest accessible' : 'Not reached';
    $('checkpoint-percent').textContent = Number(run?.count || 0).toLocaleString();
    $('checkpoint-percent').nextElementSibling.textContent = 'messages';
    $('clear-checkpoint').disabled = !run || isBusy();
  }

  function setProgress(mode, title, description, percent) {
    const orbit = $('progress-orbit');
    const linear = $('linear-progress');
    orbit.dataset.mode = mode;
    linear.dataset.mode = mode;
    $('progress-title').textContent = title;
    $('progress-description').textContent = description;
    const value = Math.max(0, Math.min(100, Number(percent) || 0));
    if (mode === 'determinate' || mode === 'complete') {
      $('progress-circle').style.strokeDashoffset = String(CIRCUMFERENCE * (1 - value / 100));
      $('linear-progress-value').style.width = value + '%';
      linear.setAttribute('aria-valuenow', String(Math.round(value)));
      linear.setAttribute('aria-valuetext', Math.round(value) + '% written');
    } else {
      $('progress-circle').style.strokeDashoffset = '';
      $('linear-progress-value').style.width = '';
      linear.removeAttribute('aria-valuenow');
      linear.setAttribute('aria-valuetext', title);
    }
  }

  function renderControls() {
    const status = state.run?.status || 'idle';
    const running = isRunning();
    const writing = isWriting();
    const chip = $('state-chip');
    chip.textContent = writing ? 'WRITING' : running ? 'EXTRACTING' : status.replace(/^./, letter => letter.toUpperCase());
    chip.dataset.state = writing ? 'writing' : running ? 'running' : status;
    const primary = $('primary-action');
    primary.disabled = !state.chat || !state.port || running || writing;
    $('primary-action-label').textContent = writing ? 'Writing archive…' : running ? 'Export in progress' : status === 'paused' || status === 'error' || status === 'interrupted' || status === 'cancelled' ? 'Resume export' : status === 'complete' ? 'Export again' : 'Start export';
    $('pause-action').disabled = !running || writing;
    $('pause-action').textContent = status === 'paused' ? 'Paused' : 'Pause';
    $('cancel-action').disabled = (!running && !writing && status !== 'paused') || !state.port;
    $('clear-checkpoint').disabled = !state.run || isBusy();
    renderCheckpoint();
    renderStats();
  }

  function renderAll() {
    renderChat();
    renderControls();
  }

  function addPreviews(messages) {
    const container = $('recent-messages');
    container.querySelector('.empty-activity')?.remove();
    for (const message of messages.slice(-3).reverse()) {
      const article = document.createElement('article');
      article.className = 'message-preview';
      const header = document.createElement('header');
      const sender = document.createElement('strong');
      sender.textContent = message.sender || 'Unknown sender';
      const time = document.createElement('time');
      time.textContent = message.time || message.date || '';
      header.append(sender, time);
      const text = document.createElement('p');
      text.textContent = message.text || '[' + (message.kind || 'message') + ']';
      article.append(header, text);
      container.prepend(article);
    }
    while (container.children.length > 6) container.lastElementChild.remove();
  }

  function resetActivity() {
    state.speedEvents = [];
    state.sessionAdded = 0;
    state.sessionStartedAt = 0;
    $('recent-messages').innerHTML = '<div class="empty-activity"><span class="empty-icon">☁</span><p>Your latest captured messages will appear here.</p><small>Text stays in this tab and your local checkpoint.</small></div>';
    setProgress('idle', 'Ready when you are', 'Select a chat and choose a format to begin.', 0);
    renderStats();
  }

  async function refreshTabs() {
    try {
      const tabs = await chrome.tabs.query({ url: ['https://web.telegram.org/a/*', 'https://web.telegram.org/k/*'] });
      state.tabs = tabs.filter(tab => tab.id !== undefined);
      const select = $('telegram-tabs');
      select.innerHTML = '';
      if (!state.tabs.length) {
        const option = document.createElement('option');
        option.value = '';
        option.textContent = 'No Telegram Web tabs found';
        select.append(option);
        select.disabled = true;
        disconnectPort();
        state.tab = null;
        state.chat = null;
        state.run = null;
        setConnection('offline', 'Not connected');
        renderAll();
        return;
      }
      select.disabled = false;
      for (const tab of state.tabs) {
        const option = document.createElement('option');
        option.value = String(tab.id);
        option.textContent = (tab.title || 'Telegram Web') + ' · Web ' + (tab.url.includes('/a/') ? 'A' : 'K');
        select.append(option);
      }
      const preferred = state.tab && state.tabs.find(tab => tab.id === state.tab.id) ? state.tab.id : state.tabs[0].id;
      select.value = String(preferred);
      await connectTab(preferred);
    } catch (error) {
      setConnection('error', 'Connection failed');
      toast(error.message || String(error), 'error');
    }
  }

  function disconnectPort(preserveRecovery) {
    state.intentionalDisconnect = true;
    if (!preserveRecovery) state.resumeAfterReconnect = false;
    clearTimeout(state.readyTimer);
    if (state.port) {
      try {
        state.port.disconnect();
      } catch {
        void 0;
      }
    }
    state.port = null;
  }

  async function connectTab(tabId, reconnect) {
    clearTimeout(state.reconnectTimer);
    disconnectPort(reconnect);
    state.intentionalDisconnect = false;
    if (!reconnect) state.resumeAfterReconnect = false;
    state.tab = state.tabs.find(tab => tab.id === tabId) || await chrome.tabs.get(tabId);
    state.chat = null;
    state.run = null;
    state.extractionStatus = null;
    setConnection('offline', reconnect ? 'Reconnecting…' : 'Connecting…');
    renderAll();
    try {
      const response = await chrome.runtime.sendMessage({ type: 'ensure-content-script', tabId });
      if (!response?.ok) throw new Error(response?.error || 'The Telegram content script could not be loaded. Refresh the Telegram tab and try again.');
      const port = chrome.tabs.connect(tabId, { name: PORT_NAME });
      state.port = port;
      port.onMessage.addListener(message => {
        if (state.port === port) handlePortMessage(message);
      });
      port.onDisconnect.addListener(() => {
        if (state.port === port) handleDisconnect(port);
      });
      state.readyTimer = setTimeout(() => {
        if (state.port === port && !state.chat) {
          setConnection('error', 'No response');
          toast('Telegram did not respond. Refresh the chat and reconnect.', 'error');
        }
      }, 10000);
    } catch (error) {
      setConnection('error', 'Connection failed');
      toast(error.message || String(error), 'error');
      renderAll();
    }
  }

  function scheduleReconnect() {
    if (!state.tab || state.reconnectAttempts >= 5 || state.intentionalDisconnect) return;
    state.reconnectAttempts += 1;
    const delay = Math.min(10000, 500 * (2 ** (state.reconnectAttempts - 1)));
    setConnection('offline', 'Reconnecting ' + state.reconnectAttempts + '/5');
    state.reconnectTimer = setTimeout(() => connectTab(state.tab.id, true), delay);
  }

  function handleDisconnect(port) {
    if (state.port !== port) return;
    state.resumeAfterReconnect = state.run?.status === 'running' || state.extractionStatus?.status === 'running';
    state.port = null;
    clearTimeout(state.readyTimer);
    if (state.intentionalDisconnect) return;
    setConnection('offline', 'Disconnected');
    if (state.run && ['running', 'paused'].includes(state.run.status)) {
      state.db.updateRun(state.run.chatId, { status: 'interrupted' }).then(run => {
        state.run = run || state.run;
        renderAll();
      }).catch(() => void 0);
    }
    toast('Telegram disconnected. Recovery will retry automatically.', 'error');
    scheduleReconnect();
  }

  async function handleReady(message) {
    clearTimeout(state.readyTimer);
    state.reconnectAttempts = 0;
    state.chat = message.chat || null;
    state.extractionStatus = message.status || null;
    setConnection(state.chat ? 'connected' : 'error', state.chat ? 'Connected locally' : 'Open a chat');
    if (state.chat) {
      state.run = await state.db.getRun(state.chat.chatId);
      if (state.run?.status === 'running' && message.status?.status !== 'running') {
        state.run = await state.db.updateRun(state.chat.chatId, { status: 'interrupted' });
        state.resumeAfterReconnect = true;
      }
      if (state.run?.format) {
        state.settings.format = state.run.format;
        const input = document.querySelector('input[name="format"][value="' + state.run.format + '"]');
        if (input) input.checked = true;
      }
    }
    renderAll();
    if (state.run && state.chat) {
      setProgress(state.run.status === 'complete' ? 'complete' : 'idle', state.run.status === 'complete' ? 'Archive ready' : 'Checkpoint found', state.run.status === 'complete' ? 'Export this history again or clear the checkpoint.' : Number(state.run.count || 0).toLocaleString() + ' messages are safely stored on this device.', state.run.status === 'complete' ? 100 : 0);
    } else {
      resetActivity();
    }
    state.port?.postMessage({ type: 'recover', runId: state.run?.runId });
    if (state.resumeAfterReconnect && state.run && state.run.status !== 'complete') {
      state.resumeAfterReconnect = false;
      state.run = await state.db.updateRun(state.run.chatId, { status: 'running', error: null });
      state.sessionStartedAt = Date.now();
      state.extractionStatus = { status: 'running', runId: state.run.runId };
      setConnection('busy', 'Recovering locally');
      setProgress('indeterminate', 'Recovering your history', 'Reconnecting to the last acknowledged batch.', 0);
      renderAll();
      state.port?.postMessage({ type: 'start', runId: state.run.runId, config: state.run.config, resume: true });
    }
  }

  function handleStatus(message) {
    state.extractionStatus = message;
    if (message.status === 'running') {
      setConnection('busy', 'Extracting locally');
      setProgress('indeterminate', message.retry ? 'Recovering the stream' : 'Collecting your history', message.message || 'Reading rendered messages and saving each batch.', 0);
    } else if (message.status === 'paused') {
      setConnection('connected', 'Paused');
      setProgress('idle', 'Export paused', 'Your checkpoint is safe. Resume whenever you are ready.', 0);
    }
    renderControls();
  }

  async function processBatch(message) {
    if (!state.run || state.run.runId !== message.runId || !state.chat || state.chat.chatId !== message.chatId) {
      state.port?.postMessage({ type: 'nack', runId: message.runId, batchId: message.batchId, reason: 'The active chat or run changed' });
      return;
    }
    try {
      const result = await state.db.commitBatch(message);
      state.run = result.run;
      state.sessionAdded += result.added;
      if (result.added || result.updated) state.speedEvents.push({ time: Date.now(), count: result.added + result.updated });
      state.port?.postMessage({ type: 'ack', runId: message.runId, batchId: message.batchId, added: result.added, updated: result.updated, total: result.total });
      addPreviews(message.messages);
      renderAll();
    } catch (error) {
      state.port?.postMessage({ type: 'nack', runId: message.runId, batchId: message.batchId, reason: error.message });
      throw error;
    }
  }

  async function handleExtractionError(message) {
    if (state.run && state.run.runId === message.runId) {
      state.run = await state.db.updateRun(state.run.chatId, { status: 'error', error: { code: message.code, message: message.message } });
    }
    state.extractionStatus = { status: 'error', error: message };
    setConnection('error', 'Export needs attention');
    setProgress('idle', 'Export interrupted', message.message || 'The extraction stopped. You can resume from the checkpoint.', 0);
    renderAll();
    toast(message.message || 'Export interrupted.', 'error');
  }

  function handlePortMessage(message) {
    if (!message || !message.type) return;
    if (message.type === 'ready') {
      handleReady(message).catch(error => toast(error.message || String(error), 'error'));
    } else if (message.type === 'status') {
      handleStatus(message);
    } else if (message.type === 'batch') {
      state.batchChain = state.batchChain.then(() => processBatch(message)).catch(error => {
        handleExtractionError({ runId: message.runId, code: 'CHECKPOINT_ERROR', message: error.message || String(error) }).catch(() => void 0);
      });
    } else if (message.type === 'complete') {
      state.batchChain = state.batchChain.then(() => handleComplete(message)).catch(error => {
        handleExportError(error).catch(() => void 0);
      });
    } else if (message.type === 'error') {
      handleExtractionError(message).catch(error => toast(error.message || String(error), 'error'));
    } else if (message.type === 'replaced') {
      toast('Another exporter tab took over this Telegram connection.');
    }
  }

  async function requestFile(format) {
    const definition = Formats.DEFINITIONS[format];
    const suggestedName = Shared.formatFileName(state.chat?.title || state.chat?.route, definition.extension);
    if (typeof window.showSaveFilePicker === 'function') {
      const handle = await window.showSaveFilePicker({
        suggestedName,
        types: [{ description: definition.label, accept: { [definition.mime.split(';')[0]]: ['.' + definition.extension] } }]
      });
      return { handle, fileName: handle.name };
    }
    return { handle: null, fileName: suggestedName };
  }

  class ExportSink {
    constructor(handle, fileName, mime) {
      this.handle = handle;
      this.fileName = fileName;
      this.mime = mime;
      this.buffer = '';
      this.parts = [];
      this.writable = null;
      this.aborted = false;
    }

    async write(chunk) {
      if (this.aborted) throw new DOMException('Export cancelled', 'AbortError');
      this.buffer += chunk;
      if (this.buffer.length >= 262144) await this.flush();
    }

    async flush() {
      if (!this.buffer) return;
      const chunk = this.buffer;
      this.buffer = '';
      if (this.handle) {
        if (!this.writable) this.writable = await this.handle.createWritable();
        await this.writable.write(chunk);
      } else {
        this.parts.push(chunk);
      }
    }

    async close() {
      await this.flush();
      if (this.handle) {
        if (this.writable) await this.writable.close();
      } else {
        const blob = new Blob(this.parts, { type: this.mime });
        const url = URL.createObjectURL(blob);
        const anchor = document.createElement('a');
        anchor.href = url;
        anchor.download = this.fileName;
        document.body.append(anchor);
        anchor.click();
        anchor.remove();
        setTimeout(() => URL.revokeObjectURL(url), 30000);
      }
      return this.fileName;
    }

    async abort() {
      this.aborted = true;
      this.buffer = '';
      this.parts = [];
      if (this.writable) await this.writable.abort();
    }
  }

  async function finalizeExport(completion) {
    if (!state.run || !state.chat) throw new Error('No checkpoint is available to write.');
    const elapsedBeforeWriting = currentElapsed();
    state.extractionStatus = { status: 'writing', runId: state.run.runId };
    const run = await state.db.updateRun(state.run.chatId, {
      status: 'writing',
      format: state.run.format,
      stopReason: completion?.reason || state.run.stopReason || 'boundary',
      complete: Boolean(completion?.complete ?? state.run.complete),
      frontier: completion?.frontier || state.run.frontier,
      elapsedMs: elapsedBeforeWriting
    });
    state.run = run;
    state.sessionStartedAt = 0;
    renderAll();
    const total = await state.db.count(run.chatId);
    if (!total) throw new Error('No messages were checkpointed. Open a chat with rendered messages and try again.');
    const meta = {
      chat: run.chat || state.chat,
      count: total,
      exportedAt: new Date().toISOString(),
      complete: Boolean(run.complete),
      stopReason: run.stopReason,
      format: run.format
    };
    const definition = Formats.DEFINITIONS[run.format];
    const writer = Formats.createWriter(run.format);
    const sink = new ExportSink(state.fileHandle, state.fileName || Shared.formatFileName(state.chat.title, definition.extension), definition.mime);
    state.activeSink = sink;
    setProgress('determinate', 'Writing your archive', '0 of ' + total.toLocaleString() + ' messages written.', total ? 0 : 100);
    try {
      await sink.write(writer.header(meta));
      let processed = 0;
      for await (const message of state.db.iterateMessages(run.chatId, 200)) {
        await sink.write(writer.message(message, processed, meta));
        processed += 1;
        if (processed % 20 === 0 || processed === total) {
          const percent = total ? processed / total * 100 : 100;
          setProgress('determinate', 'Writing your archive', processed.toLocaleString() + ' of ' + total.toLocaleString() + ' messages written.', percent);
        }
      }
      await sink.write(writer.footer(meta));
      const fileName = await sink.close();
      state.run = await state.db.updateRun(run.chatId, {
        status: 'complete',
        count: processed,
        exportedAt: meta.exportedAt,
        fileName,
        elapsedMs: currentElapsed(),
        error: null
      });
      state.fileHandle = null;
      state.fileName = null;
      state.activeSink = null;
      state.extractionStatus = { status: 'complete', runId: state.run.runId };
      setConnection('connected', 'Export complete');
      setProgress('complete', 'Beautifully archived', processed.toLocaleString() + ' messages written to ' + fileName + (run.complete ? '.' : ' · oldest accessible boundary reached.'), 100);
      renderAll();
      toast('Export complete: ' + fileName);
    } catch (error) {
      state.activeSink = null;
      if (error.name === 'AbortError') {
        state.run = await state.db.updateRun(run.chatId, { status: 'cancelled', elapsedMs: currentElapsed() });
        state.extractionStatus = { status: 'cancelled', runId: state.run.runId };
        setProgress('idle', 'Export cancelled', 'The checkpoint is still available.', 0);
      } else {
        throw error;
      }
    } finally {
      state.sessionStartedAt = 0;
      renderAll();
    }
  }

  async function handleComplete(message) {
    if (!state.run || state.run.runId !== message.runId) return;
    await finalizeExport(message);
  }

  async function handleExportError(error) {
    if (state.run) state.run = await state.db.updateRun(state.run.chatId, { status: 'error', error: { code: 'EXPORT_ERROR', message: error.message || String(error) } });
    state.extractionStatus = { status: 'error', runId: state.run?.runId, error };
    setConnection('error', 'Export failed');
    setProgress('idle', 'Could not write the archive', error.message || String(error), 0);
    renderAll();
    toast(error.message || String(error), 'error');
  }

  async function primaryAction() {
    if (!state.chat || !state.port || isBusy()) return;
    const format = selectedFormat();
    const resumable = state.run && state.run.status !== 'complete' && Number(state.run.count || 0) > 0;
    const exportingAgain = state.run?.status === 'complete';
    try {
      if (!state.fileHandle || exportingAgain || state.run?.format !== format) {
        const file = await requestFile(format);
        state.fileHandle = file.handle;
        state.fileName = file.fileName;
      }
    } catch (error) {
      if (error.name !== 'AbortError') toast(error.message || String(error), 'error');
      return;
    }
    if (exportingAgain) {
      state.run.format = format;
      await finalizeExport({ reason: state.run.stopReason, complete: state.run.complete, frontier: state.run.frontier });
      return;
    }
    const runId = resumable ? state.run.runId : (crypto.randomUUID ? crypto.randomUUID() : 'run-' + Date.now());
    const now = Date.now();
    const run = {
      ...(resumable ? state.run : {}),
      runId,
      chatId: state.chat.chatId,
      chat: state.chat,
      format,
      config: { ...state.settings.config },
      status: 'running',
      count: resumable ? Number(state.run.count) || 0 : 0,
      updatedCount: resumable ? Number(state.run.updatedCount) || 0 : 0,
      createdAt: resumable ? state.run.createdAt : now,
      updatedAt: now,
      elapsedMs: resumable ? Number(state.run.elapsedMs) || 0 : 0,
      stopReason: null,
      complete: false,
      error: null
    };
    state.run = await state.db.saveRun(run);
    state.sessionStartedAt = Date.now();
    state.sessionAdded = 0;
    state.speedEvents = [];
    state.extractionStatus = { status: 'running', runId };
    setConnection('busy', 'Extracting locally');
    setProgress('indeterminate', resumable ? 'Resuming your history' : 'Collecting your history', 'Reading rendered messages and saving each batch.', 0);
    renderAll();
    state.port.postMessage({ type: 'start', runId, config: run.config, resume: Boolean(resumable) });
  }

  async function pauseAction() {
    if (!state.port || !isRunning()) return;
    state.port.postMessage({ type: 'pause', runId: state.run?.runId });
    state.extractionStatus = { status: 'paused', runId: state.run?.runId };
    state.run = await state.db.updateRun(state.run.chatId, { status: 'paused', elapsedMs: currentElapsed() });
    state.sessionStartedAt = 0;
    setConnection('connected', 'Paused');
    setProgress('idle', 'Export paused', 'Your checkpoint is safe. Resume whenever you are ready.', 0);
    renderAll();
  }

  async function cancelAction() {
    if (isWriting() && state.activeSink) {
      await state.activeSink.abort();
      return;
    }
    if (!state.port || !state.run) return;
    state.port.postMessage({ type: 'cancel', runId: state.run.runId });
    state.extractionStatus = { status: 'cancelled', runId: state.run.runId };
    state.run = await state.db.updateRun(state.run.chatId, { status: 'cancelled', elapsedMs: currentElapsed() });
    state.sessionStartedAt = 0;
    state.fileHandle = null;
    state.fileName = null;
    setConnection('connected', 'Cancelled');
    setProgress('idle', 'Export cancelled', 'The local checkpoint is kept for a later resume.', 0);
    renderAll();
    toast('Export cancelled. Your checkpoint is still saved.');
  }

  async function clearCheckpoint() {
    if (!state.run || isBusy()) return;
    if (!window.confirm('Delete the locally saved messages and checkpoint for this chat?')) return;
    await state.db.clearChat(state.run.chatId);
    state.run = null;
    state.fileHandle = null;
    state.fileName = null;
    resetActivity();
    renderAll();
    toast('Local checkpoint cleared.');
  }

  function bindEvents() {
    $('refresh-tabs').addEventListener('click', refreshTabs);
    $('telegram-tabs').addEventListener('change', event => connectTab(Number(event.target.value)));
    $('open-telegram').addEventListener('click', async () => {
      if (!state.tab) return;
      await chrome.tabs.update(state.tab.id, { active: true });
      if (state.tab.windowId !== undefined) await chrome.windows.update(state.tab.windowId, { focused: true });
    });
    $('theme-toggle').addEventListener('click', () => {
      const order = ['system', 'light', 'dark'];
      state.settings.theme = order[(order.indexOf(state.settings.theme) + 1) % order.length];
      applyTheme();
      saveSettings();
      toast('Theme: ' + state.settings.theme);
    });
    window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
      if (state.settings.theme === 'system') applyTheme();
    });
    document.querySelectorAll('input[name="format"]').forEach(input => input.addEventListener('change', () => {
      if (isBusy()) {
        input.checked = false;
        document.querySelector('input[name="format"][value="' + state.settings.format + '"]').checked = true;
        toast('Finish or cancel the current export before changing its format.', 'error');
        return;
      }
      state.settings.format = selectedFormat();
      saveSettings();
    }));
    document.querySelectorAll('.swatch').forEach(button => button.addEventListener('click', () => {
      state.settings.seed = button.dataset.color;
      $('seed-color').value = state.settings.seed;
      applyPalette(state.settings.seed);
      saveSettings();
    }));
    $('seed-color').addEventListener('input', event => {
      state.settings.seed = event.target.value;
      applyPalette(state.settings.seed);
      saveSettings();
    });
    [['config-batch', 'batchSize'], ['config-delay', 'scrollDelayMs'], ['config-stalls', 'maxStallPasses']].forEach(([id, key]) => {
      $(id).addEventListener('change', event => {
        state.settings.config[key] = Number(event.target.value);
        saveSettings();
      });
    });
    $('primary-action').addEventListener('click', () => primaryAction().catch(error => handleExportError(error)));
    $('pause-action').addEventListener('click', () => pauseAction().catch(error => toast(error.message || String(error), 'error')));
    $('cancel-action').addEventListener('click', () => cancelAction().catch(error => toast(error.message || String(error), 'error')));
    $('clear-checkpoint').addEventListener('click', () => clearCheckpoint().catch(error => toast(error.message || String(error), 'error')));
    window.addEventListener('beforeunload', () => {
      if (state.port && isRunning()) state.port.postMessage({ type: 'pause', runId: state.run?.runId });
    });
  }

  async function init() {
    bindEvents();
    await state.db.open();
    await loadSettings();
    applyTheme();
    renderAll();
    setInterval(renderStats, 500);
    await refreshTabs();
  }

  init().catch(error => {
    setConnection('error', 'Initialization failed');
    toast(error.message || String(error), 'error');
  });
})();
