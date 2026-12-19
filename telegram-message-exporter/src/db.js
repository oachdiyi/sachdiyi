(function (root, factory) {
  const shared = typeof module === 'object' && module.exports ? require('./shared.js') : root.TGShared;
  const api = factory(shared);
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.TGDB = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (Shared) {
  'use strict';

  const DATABASE_NAME = 'telegram-message-exporter';
  const DATABASE_VERSION = 1;

  function requestResult(request) {
    return new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error('IndexedDB request failed'));
    });
  }

  function transactionResult(transaction) {
    return new Promise((resolve, reject) => {
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error || new Error('IndexedDB transaction failed'));
      transaction.onabort = () => reject(transaction.error || new Error('IndexedDB transaction was aborted'));
    });
  }

  class CheckpointDB {
    constructor(options) {
      const settings = options || {};
      this.indexedDB = settings.indexedDB || globalThis.indexedDB;
      this.keyRange = settings.keyRange || globalThis.IDBKeyRange;
      this.database = null;
    }

    async open() {
      if (this.database) return this.database;
      if (!this.indexedDB) throw new Error('IndexedDB is unavailable in this browser.');
      this.database = await new Promise((resolve, reject) => {
        const request = this.indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
        request.onupgradeneeded = () => {
          const database = request.result;
          if (!database.objectStoreNames.contains('messages')) {
            const messages = database.createObjectStore('messages', { keyPath: 'key' });
            messages.createIndex('chat', 'chatId', { unique: false });
            messages.createIndex('chatOrder', ['chatId', 'sortKey', 'key'], { unique: false });
          }
          if (!database.objectStoreNames.contains('runs')) {
            database.createObjectStore('runs', { keyPath: 'chatId' });
          }
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error || new Error('Unable to open the local checkpoint database.'));
        request.onblocked = () => reject(new Error('Close other exporter tabs before upgrading the local database.'));
      });
      return this.database;
    }

    async getRun(chatId) {
      const database = await this.open();
      const transaction = database.transaction('runs', 'readonly');
      return requestResult(transaction.objectStore('runs').get(chatId));
    }

    async saveRun(run) {
      const database = await this.open();
      const transaction = database.transaction('runs', 'readwrite');
      const value = { ...run, updatedAt: Date.now() };
      transaction.objectStore('runs').put(value);
      await transactionResult(transaction);
      return value;
    }

    async updateRun(chatId, patch) {
      const database = await this.open();
      const transaction = database.transaction('runs', 'readwrite');
      const store = transaction.objectStore('runs');
      const current = await requestResult(store.get(chatId));
      if (!current) return null;
      const value = { ...current, ...patch, chatId, updatedAt: Date.now() };
      store.put(value);
      await transactionResult(transaction);
      return value;
    }

    async commitBatch(batch) {
      if (!batch || !batch.chatId || !Array.isArray(batch.messages)) throw new Error('Invalid extraction batch.');
      const database = await this.open();
      const transaction = database.transaction(['messages', 'runs'], 'readwrite');
      const messages = transaction.objectStore('messages');
      const runs = transaction.objectStore('runs');
      let run = await requestResult(runs.get(batch.chatId));
      if (!run) {
        run = {
          chatId: batch.chatId,
          chat: batch.chat || null,
          count: 0,
          updatedCount: 0,
          status: 'running',
          createdAt: Date.now(),
          updatedAt: Date.now()
        };
      }
      let added = 0;
      let updated = 0;
      for (const incoming of batch.messages) {
        if (!incoming || incoming.chatId !== batch.chatId) continue;
        const key = incoming.key || Shared.createMessageKey(batch.chatId, incoming);
        const record = { ...incoming, key, chatId: batch.chatId };
        if (!record.sortKey) record.sortKey = Shared.messageSortKey(record);
        const existing = await requestResult(messages.get(key));
        if (!existing) {
          messages.put(record);
          added += 1;
        } else {
          const merged = Shared.mergeMessages(existing, record);
          if (merged.changed) {
            messages.put(merged.record);
            updated += 1;
          }
        }
      }
      run.count = (Number(run.count) || 0) + added;
      run.updatedCount = (Number(run.updatedCount) || 0) + updated;
      run.chat = batch.chat || run.chat;
      run.frontier = batch.frontier || run.frontier || null;
      run.lastBatchAt = Date.now();
      run.updatedAt = Date.now();
      if (run.status !== 'paused' && run.status !== 'cancelled') run.status = 'running';
      runs.put(run);
      await transactionResult(transaction);
      return { added, updated, total: run.count, run };
    }

    async count(chatId) {
      const database = await this.open();
      const transaction = database.transaction('messages', 'readonly');
      return requestResult(transaction.objectStore('messages').index('chat').count(chatId));
    }

    async readBatch(chatId, after, limit) {
      const database = await this.open();
      const transaction = database.transaction('messages', 'readonly');
      const index = transaction.objectStore('messages').index('chatOrder');
      const maximum = [chatId, '\uffff', '\uffff'];
      const range = after
        ? this.keyRange.bound([chatId, after.sortKey, after.key], maximum, true, false)
        : this.keyRange.bound([chatId, '', ''], maximum, false, false);
      const request = index.openCursor(range, 'next');
      return new Promise((resolve, reject) => {
        const values = [];
        let last = null;
        request.onsuccess = () => {
          const cursor = request.result;
          if (!cursor) {
            resolve({ messages: values, last });
            return;
          }
          const value = cursor.value;
          if (value.chatId !== chatId) {
            resolve({ messages: values, last });
            return;
          }
          values.push(value);
          last = value;
          if (values.length >= limit) {
            resolve({ messages: values, last });
            return;
          }
          cursor.continue();
        };
        request.onerror = () => reject(request.error || new Error('Unable to read checkpoint messages.'));
      });
    }

    async *iterateMessages(chatId, batchSize) {
      const limit = Math.max(1, Math.min(1000, Number(batchSize) || 200));
      let after = null;
      while (true) {
        const page = await this.readBatch(chatId, after, limit);
        if (!page.messages.length) break;
        for (const message of page.messages) yield message;
        after = page.last;
        if (page.messages.length < limit) break;
      }
    }

    async clearChat(chatId) {
      const database = await this.open();
      const transaction = database.transaction(['messages', 'runs'], 'readwrite');
      const messages = transaction.objectStore('messages');
      const runs = transaction.objectStore('runs');
      const cursorRequest = messages.index('chat').openCursor(chatId);
      cursorRequest.onsuccess = () => {
        const cursor = cursorRequest.result;
        if (!cursor) return;
        cursor.delete();
        cursor.continue();
      };
      runs.delete(chatId);
      await transactionResult(transaction);
    }

    close() {
      if (this.database) this.database.close();
      this.database = null;
    }
  }

  return { CheckpointDB, DATABASE_NAME, DATABASE_VERSION };
});
