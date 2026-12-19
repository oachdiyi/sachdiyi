(function (root, factory) {
  const shared = typeof module === 'object' && module.exports ? require('./shared.js') : root.TGShared;
  const api = factory(shared);
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.TGCollector = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (Shared) {
  'use strict';

  const DEFAULT_CONFIG = {
    batchSize: 100,
    scrollDelayMs: 450,
    emptyDelayMs: 750,
    maxEmptyPasses: 10,
    maxStallPasses: 6,
    maxRetries: 5,
    ackTimeoutMs: 30000,
    maxBatchChars: 600000,
    ackCacheSize: 5000
  };

  const FATAL_CODES = new Set(['CHAT_CHANGED', 'NO_CHAT']);

  function normalizeConfig(value) {
    const input = value || {};
    return {
      batchSize: Shared.clampNumber(input.batchSize, 1, 500, DEFAULT_CONFIG.batchSize),
      scrollDelayMs: Shared.clampNumber(input.scrollDelayMs, 150, 5000, DEFAULT_CONFIG.scrollDelayMs),
      emptyDelayMs: Shared.clampNumber(input.emptyDelayMs, 200, 5000, DEFAULT_CONFIG.emptyDelayMs),
      maxEmptyPasses: Shared.clampNumber(input.maxEmptyPasses, 1, 40, DEFAULT_CONFIG.maxEmptyPasses),
      maxStallPasses: Shared.clampNumber(input.maxStallPasses, 2, 30, DEFAULT_CONFIG.maxStallPasses),
      maxRetries: Shared.clampNumber(input.maxRetries, 0, 10, DEFAULT_CONFIG.maxRetries),
      ackTimeoutMs: Shared.clampNumber(input.ackTimeoutMs, 1000, 120000, DEFAULT_CONFIG.ackTimeoutMs),
      maxBatchChars: Shared.clampNumber(input.maxBatchChars, 10000, 2000000, DEFAULT_CONFIG.maxBatchChars),
      ackCacheSize: Shared.clampNumber(input.ackCacheSize, 100, 50000, DEFAULT_CONFIG.ackCacheSize)
    };
  }

  class HistoryCollector {
    constructor(options) {
      const settings = options || {};
      this.extractor = settings.extractor;
      this.emit = typeof settings.emit === 'function' ? settings.emit : function () {};
      this.config = normalizeConfig(settings.config);
      this.state = {
        status: 'idle',
        runId: null,
        chatId: null,
        chat: null,
        pending: new Map(),
        acknowledged: new Map(),
        inFlight: null,
        batchId: 0,
        frontier: null,
        activity: 0,
        hasCaptured: false,
        error: null,
        stopReason: null,
        generation: 0
      };
      this.observer = null;
      this.captureTimer = null;
      this.flushPromise = null;
      this.runPromise = null;
      this.delayWaiters = new Set();
      this.lastRoot = null;
      this.lastScrollElement = null;
      this.originalScroll = null;
    }

    getStatus() {
      return {
        status: this.state.status,
        runId: this.state.runId,
        chatId: this.state.chatId,
        pendingCount: this.state.pending.size,
        hasCaptured: this.state.hasCaptured,
        frontier: this.state.frontier,
        error: this.state.error,
        stopReason: this.state.stopReason
      };
    }

    send(message) {
      try {
        this.emit(message);
      } catch {
        return false;
      }
      return true;
    }

    emitStatus(extra) {
      this.send({ type: 'status', ...this.getStatus(), ...(extra || {}) });
    }

    start(options) {
      const settings = options || {};
      const chat = this.extractor.getChat();
      if (!chat) {
        this.send({ type: 'error', code: 'NO_CHAT', message: 'Open a Telegram Web A or Web K chat before starting an export.', recoverable: true });
        return false;
      }
      const previousStatus = this.state.status;
      const sameRun = this.state.runId === settings.runId && this.state.chatId === chat.chatId;
      const preserve = sameRun && ['paused', 'error', 'interrupted'].includes(previousStatus);
      if (this.state.status === 'running' && sameRun) return true;
      if (!preserve) {
        this.state.generation += 1;
        if (this.state.inFlight) this.settleInflight({ cancelled: true });
        this.state.pending = new Map();
        this.state.acknowledged = new Map();
        this.state.inFlight = null;
        this.state.batchId = 0;
        this.state.hasCaptured = false;
        this.originalScroll = null;
        this.flushPromise = null;
      }
      this.config = normalizeConfig({ ...this.config, ...(settings.config || {}) });
      this.state.status = 'running';
      this.state.runId = settings.runId || this.state.runId || this.createRunId();
      this.state.chatId = chat.chatId;
      this.state.chat = chat;
      this.state.error = null;
      this.state.stopReason = null;
      this.state.activity = 0;
      this.observe();
      this.emitStatus();
      if (!this.runPromise || !preserve) {
        const promise = this.run(this.state.generation);
        this.runPromise = promise;
        promise.finally(() => {
          if (this.runPromise === promise) this.runPromise = null;
        });
      }
      return true;
    }

    createRunId() {
      if (this.extractor.window.crypto && typeof this.extractor.window.crypto.randomUUID === 'function') {
        return this.extractor.window.crypto.randomUUID();
      }
      return 'run-' + Date.now().toString(36) + '-' + Shared.hashString(String(Math.random())).slice(0, 12);
    }

    pause() {
      if (this.state.status !== 'running') return;
      this.state.status = 'paused';
      this.emitStatus();
      this.wake();
    }

    resume() {
      if (!this.state.runId) return false;
      return this.start({ runId: this.state.runId, config: this.config, resume: true });
    }

    cancel() {
      this.state.status = 'cancelled';
      this.state.error = null;
      this.stopObserver();
      this.wake();
      this.emitStatus();
      this.restoreScroll();
    }

    recover() {
      if (this.state.inFlight) {
        this.send(this.batchMessage(this.state.inFlight));
      } else if (this.state.pending.size) {
        const generation = this.state.generation;
        this.flushAll().catch(error => this.handleFatal(error, generation));
      }
      this.emitStatus();
    }

    handleMessage(message) {
      if (!message || message.runId !== this.state.runId) return;
      if (message.type === 'ack' && this.state.inFlight && message.batchId === this.state.inFlight.batchId) {
        const current = this.state.inFlight;
        for (const record of current.records) {
          const pending = this.state.pending.get(record.key);
          if (pending && pending.contentHash === record.contentHash) this.state.pending.delete(record.key);
          this.state.acknowledged.delete(record.key);
          this.state.acknowledged.set(record.key, record.contentHash);
          if (this.state.acknowledged.size > this.config.ackCacheSize) {
            this.state.acknowledged.delete(this.state.acknowledged.keys().next().value);
          }
        }
        this.state.activity += (Number(message.added) || 0) + (Number(message.updated) || 0);
        this.settleInflight({ added: Number(message.added) || 0, updated: Number(message.updated) || 0, total: Number(message.total) || 0 });
      }
      if (message.type === 'nack' && this.state.inFlight && message.batchId === this.state.inFlight.batchId) {
        this.settleInflight({ retry: true, reason: message.reason || 'Checkpoint rejected the batch' });
      }
    }

    settleInflight(result) {
      const current = this.state.inFlight;
      if (!current) return;
      clearTimeout(current.timeout);
      this.state.inFlight = null;
      current.resolve(result);
    }

    observe() {
      if (this.observer || !this.extractor.window.MutationObserver) return;
      const Observer = this.extractor.window.MutationObserver;
      this.observer = new Observer(records => {
        if (this.state.status !== 'running') return;
        let scanNeeded = false;
        for (const record of records) {
          if (record.type === 'characterData') scanNeeded = true;
          if (record.addedNodes && record.addedNodes.length) scanNeeded = true;
          for (const node of record.removedNodes || []) {
            if (node.nodeType !== 1 || !this.lastRoot) continue;
            const target = record.target;
            const belongsToActiveHistory = target === this.lastRoot || this.lastRoot.contains(target) || target.contains(this.lastRoot);
            if (!belongsToActiveHistory) continue;
            const messages = this.extractor.extractFromNode(node, this.lastRoot);
            this.captureMessages(messages);
          }
        }
        if (scanNeeded) this.scheduleCapture();
      });
      this.observer.observe(this.extractor.document.body, { childList: true, subtree: true, characterData: true });
    }

    stopObserver() {
      if (this.observer) this.observer.disconnect();
      this.observer = null;
      if (this.captureTimer) clearTimeout(this.captureTimer);
      this.captureTimer = null;
    }

    scheduleCapture() {
      if (this.captureTimer || this.state.status !== 'running') return;
      this.captureTimer = this.extractor.window.setTimeout(() => {
        this.captureTimer = null;
        if (this.state.status !== 'running') return;
        const rootElement = this.extractor.findHistoryRoot();
        if (!rootElement) return;
        this.lastRoot = rootElement;
        const result = this.extractor.scan(rootElement);
        this.captureMessages(result.messages);
        this.state.frontier = this.makeFrontier(rootElement, result.messages);
        const generation = this.state.generation;
        this.flushAll().catch(error => this.handleFatal(error, generation));
      }, 16);
    }

    captureMessages(messages) {
      if (!messages || !messages.length || !this.state.chatId) return;
      for (const message of messages) {
        if (!message || message.chatId !== this.state.chatId) continue;
        const existing = this.state.pending.get(message.key);
        const acknowledgedHash = this.state.acknowledged.get(message.key);
        if (!existing && acknowledgedHash === message.contentHash) continue;
        this.state.hasCaptured = true;
        if (existing) {
          this.state.pending.set(message.key, Shared.mergeMessages(existing, message).record);
        } else {
          this.state.pending.set(message.key, message);
        }
      }
    }

    makeFrontier(rootElement, messages) {
      if (!messages || !messages.length) return this.state.frontier;
      const ordered = [...messages].sort((first, second) => first.sortKey.localeCompare(second.sortKey));
      const scrollElement = this.findScrollElement(rootElement);
      return {
        oldestKey: ordered[0].key,
        newestKey: ordered[ordered.length - 1].key,
        oldestId: ordered[0].id,
        newestId: ordered[ordered.length - 1].id,
        oldestTimestamp: ordered[0].timestamp,
        scrollTop: scrollElement ? scrollElement.scrollTop : 0,
        scrollHeight: scrollElement ? scrollElement.scrollHeight : rootElement.scrollHeight,
        renderedCount: messages.length
      };
    }

    createBatch() {
      const records = [...this.state.pending.values()].sort((first, second) => second.sortKey.localeCompare(first.sortKey));
      const selected = [];
      let characters = 0;
      for (const record of records) {
        const size = JSON.stringify(record).length;
        if (selected.length && (selected.length >= this.config.batchSize || characters + size > this.config.maxBatchChars)) break;
        selected.push(record);
        characters += size;
        if (selected.length >= this.config.batchSize || characters >= this.config.maxBatchChars) break;
      }
      if (!selected.length) return null;
      this.state.batchId += 1;
      return {
        batchId: this.state.batchId,
        runId: this.state.runId,
        chatId: this.state.chatId,
        chat: this.state.chat,
        messages: selected,
        records: selected.map(record => ({ key: record.key, contentHash: record.contentHash })),
        frontier: this.state.frontier,
        stats: { pending: this.state.pending.size }
      };
    }

    batchMessage(batch) {
      return {
        type: 'batch',
        batchId: batch.batchId,
        runId: batch.runId,
        chatId: batch.chatId,
        chat: batch.chat,
        messages: batch.messages,
        frontier: batch.frontier,
        stats: batch.stats
      };
    }

    sendBatch(batch) {
      let resolve;
      const done = new Promise(resolvePromise => {
        resolve = resolvePromise;
      });
      const current = { ...batch, done, resolve, timeout: null };
      current.timeout = this.extractor.window.setTimeout(() => {
        if (this.state.inFlight === current) this.settleInflight({ retry: true, reason: 'Checkpoint acknowledgement timed out' });
      }, this.config.ackTimeoutMs);
      this.state.inFlight = current;
      this.send(this.batchMessage(current));
      return current;
    }

    async flushAll() {
      if (this.flushPromise) return this.flushPromise;
      const generation = this.state.generation;
      const promise = this.performFlush(generation);
      this.flushPromise = promise;
      try {
        await promise;
      } finally {
        if (this.flushPromise === promise) this.flushPromise = null;
      }
    }

    async performFlush(generation) {
      let retries = 0;
      while (generation === this.state.generation && (this.state.pending.size || this.state.inFlight) && !['cancelled', 'complete'].includes(this.state.status)) {
        if (!this.state.inFlight) {
          const batch = this.createBatch();
          if (!batch) break;
          this.sendBatch(batch);
        }
        const current = this.state.inFlight;
        if (!current) continue;
        const result = await current.done;
        if (generation !== this.state.generation) return;
        if (result && result.retry) {
          retries += 1;
          if (retries > this.config.maxRetries) throw new Error(result.reason || 'Checkpoint acknowledgement failed repeatedly');
          this.emitStatus({ retry: retries, message: result.reason });
          await this.delay(Math.min(10000, 500 * (2 ** (retries - 1))));
        } else {
          retries = 0;
        }
      }
    }

    findScrollElement(rootElement) {
      if (!rootElement) return null;
      if (rootElement.scrollHeight > rootElement.clientHeight + 4) return rootElement;
      const candidates = [...rootElement.querySelectorAll('*')].filter(element => {
        if (element.scrollHeight <= element.clientHeight + 4) return false;
        const style = this.extractor.window.getComputedStyle(element);
        return /(auto|scroll|overlay)/.test(style.overflowY);
      });
      candidates.sort((first, second) => second.scrollHeight - first.scrollHeight);
      return candidates[0] || rootElement;
    }

    rememberScroll(rootElement) {
      if (this.originalScroll) return;
      const element = this.findScrollElement(rootElement);
      if (!element) return;
      this.originalScroll = { element, top: element.scrollTop };
      this.lastScrollElement = element;
    }

    scrollOlder(rootElement) {
      const element = this.findScrollElement(rootElement);
      if (!element) return;
      this.rememberScroll(rootElement);
      const previous = element.scrollTop;
      try {
        element.scrollTo({ top: 0, behavior: 'auto' });
      } catch {
        element.scrollTop = 0;
      }
      if (Math.abs(element.scrollTop) > 0 && previous !== 0) element.scrollTop = 0;
      if (previous === 0) element.dispatchEvent(new this.extractor.window.Event('scroll', { bubbles: true }));
    }

    restoreScroll() {
      if (!this.originalScroll) return;
      const { element, top } = this.originalScroll;
      if (element && element.isConnected) {
        try {
          element.scrollTo({ top, behavior: 'auto' });
        } catch {
          element.scrollTop = top;
        }
      }
      this.originalScroll = null;
    }

    consumeActivity() {
      const activity = this.state.activity;
      this.state.activity = 0;
      return activity;
    }

    delay(milliseconds) {
      return new Promise(resolve => {
        let finished = false;
        const finish = () => {
          if (finished) return;
          finished = true;
          clearTimeout(timer);
          this.delayWaiters.delete(finish);
          resolve();
        };
        const timer = this.extractor.window.setTimeout(finish, milliseconds);
        this.delayWaiters.add(finish);
      });
    }

    wake() {
      for (const finish of [...this.delayWaiters]) finish();
    }

    async run(generation = this.state.generation) {
      let stalls = 0;
      let emptyPasses = 0;
      let retries = 0;
      let lastSignature = '';
      let stopReason = 'boundary';
      try {
        while (generation === this.state.generation && this.state.status === 'running') {
          try {
            const chat = this.extractor.getChat();
            if (!chat) throw Object.assign(new Error('Open a Telegram chat before exporting.'), { code: 'NO_CHAT' });
            if (chat.chatId !== this.state.chatId) throw Object.assign(new Error('The open chat changed. Resume the export in the original chat.'), { code: 'CHAT_CHANGED' });
            const rootElement = this.extractor.findHistoryRoot();
            if (!rootElement) {
              if (this.state.hasCaptured) {
                stalls += 1;
                if (stalls >= this.config.maxStallPasses) break;
              } else {
                emptyPasses += 1;
                if (emptyPasses >= this.config.maxEmptyPasses) throw Object.assign(new Error('No accessible messages were detected. Open a chat and wait for its messages to render.'), { code: 'NO_MESSAGES' });
              }
              await this.delay(this.config.emptyDelayMs);
              continue;
            }
            this.lastRoot = rootElement;
            this.rememberScroll(rootElement);
            await this.extractor.expandCollapsed(rootElement);
            if (generation !== this.state.generation) return;
            const result = this.extractor.scan(rootElement);
            this.captureMessages(result.messages);
            this.state.frontier = this.makeFrontier(rootElement, result.messages);
            if (!result.messages.length && !this.state.hasCaptured) {
              emptyPasses += 1;
              await this.flushAll();
              if (emptyPasses >= this.config.maxEmptyPasses) throw Object.assign(new Error('No accessible messages were detected. The chat may be empty or Telegram may still be loading.'), { code: 'NO_MESSAGES' });
              await this.delay(this.config.emptyDelayMs);
              continue;
            }
            emptyPasses = 0;
            await this.flushAll();
            if (generation !== this.state.generation) return;
            if (this.state.status !== 'running') break;
            const activity = this.consumeActivity();
            const scrollElement = this.findScrollElement(rootElement);
            const frontier = this.state.frontier || {};
            const signature = [frontier.oldestKey, frontier.newestKey, frontier.renderedCount, scrollElement?.scrollHeight].join('|');
            const atTop = !scrollElement || scrollElement.scrollTop <= 4;
            if (atTop && !this.extractor.isLoading(rootElement)) {
              if (this.extractor.isBeginning(rootElement)) {
                stopReason = 'beginning';
                break;
              }
              if (signature === lastSignature && activity === 0) stalls += 1;
              else stalls = 0;
              if (stalls >= this.config.maxStallPasses) {
                stopReason = 'boundary';
                break;
              }
            } else {
              stalls = 0;
            }
            lastSignature = signature;
            this.scrollOlder(rootElement);
            await this.delay(this.config.scrollDelayMs);
            retries = 0;
          } catch (error) {
            if (generation !== this.state.generation) return;
            if (this.state.status !== 'running') break;
            if (FATAL_CODES.has(error.code) || error.code === 'NO_MESSAGES') throw error;
            retries += 1;
            if (retries > this.config.maxRetries) throw error;
            this.emitStatus({ retry: retries, message: error.message });
            await this.delay(Math.min(15000, 600 * (2 ** (retries - 1))));
          }
        }
        if (generation !== this.state.generation) return;
        if (this.state.status === 'running') {
          await this.flushAll();
        }
        if (generation !== this.state.generation) return;
        if (this.state.status === 'running') {
          this.state.status = 'complete';
          this.state.stopReason = stopReason;
          this.stopObserver();
          this.send({
            type: 'complete',
            runId: this.state.runId,
            chatId: this.state.chatId,
            reason: stopReason,
            complete: stopReason === 'beginning',
            frontier: this.state.frontier
          });
        }
      } catch (error) {
        if (generation !== this.state.generation || this.state.status === 'cancelled') return;
        this.state.status = 'error';
        this.state.error = { code: error.code || 'EXTRACTION_ERROR', message: error.message || String(error) };
        this.stopObserver();
        this.send({
          type: 'error',
          runId: this.state.runId,
          chatId: this.state.chatId,
          code: error.code || 'EXTRACTION_ERROR',
          message: error.message || String(error),
          recoverable: true
        });
      } finally {
        if (generation === this.state.generation && this.state.status !== 'running') {
          this.stopObserver();
          this.restoreScroll();
        }
      }
    }

    handleFatal(error, generation = this.state.generation) {
      if (generation !== this.state.generation || this.state.status === 'cancelled' || this.state.status === 'complete') return;
      this.state.status = 'error';
      this.state.error = { code: error.code || 'EXTRACTION_ERROR', message: error.message || String(error) };
      this.stopObserver();
      this.send({ type: 'error', runId: this.state.runId, chatId: this.state.chatId, code: error.code || 'EXTRACTION_ERROR', message: error.message || String(error), recoverable: true });
    }

    destroy() {
      this.cancel();
      this.wake();
    }
  }

  return { HistoryCollector, DEFAULT_CONFIG, normalizeConfig };
});
