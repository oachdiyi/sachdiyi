(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.TGShared = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const MESSAGE_ID_OFFSET = 4294967296n;
  const dateLabelCache = new Map();
  const MONTH_ALIASES = {
    ru: ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'],
    uk: ['січня', 'лютого', 'березня', 'квітня', 'травня', 'червня', 'липня', 'серпня', 'вересня', 'жовтня', 'листопада', 'грудня']
  };

  function normalizeMessageId(value, client) {
    const domId = String(value ?? '').trim();
    if (!/^\d+$/.test(domId)) return { id: null, domId: domId || null };
    let numeric = BigInt(domId);
    if (client === 'k' && numeric > MESSAGE_ID_OFFSET && numeric < MESSAGE_ID_OFFSET * 2n) {
      numeric -= MESSAGE_ID_OFFSET;
    }
    if (numeric <= 0n || numeric >= MESSAGE_ID_OFFSET * 2n) {
      return { id: null, domId };
    }
    return { id: numeric.toString(), domId };
  }

  function detectClient(pathname) {
    const match = /^\/(a|k)(?:\/|$)/.exec(String(pathname || ''));
    return match ? match[1] : null;
  }

  function getChatIdentity(locationLike, title) {
    const pathname = String(locationLike.pathname || '');
    const client = detectClient(pathname);
    if (!client) return null;
    const route = String(locationLike.hash || '')
      .replace(/^#\/?/, '')
      .split(/[?&]/)[0]
      .trim();
    if (!route) return null;
    return {
      chatId: client + ':' + route,
      route,
      client,
      title: String(title || '').trim() || route,
      url: String(locationLike.href || 'https://web.telegram.org/' + client + '/#' + route)
    };
  }

  function getSourceUrl(chat, messageId, domId) {
    if (!chat || !messageId) return null;
    const route = String(chat.route || '');
    const publicMatch = /^@?([A-Za-z0-9_]{4,32})(?:_|$)/.exec(route);
    if (publicMatch && route.startsWith('@')) {
      return 'https://t.me/' + publicMatch[1] + '/' + messageId;
    }
    const peer = route.split('_')[0];
    if (!/^-\d+$/.test(peer)) return null;
    if (peer.startsWith('-100')) {
      const channelId = peer.slice(4);
      return channelId ? 'https://t.me/c/' + channelId + '/' + messageId : null;
    }
    if (chat.client === 'k' && domId && /^\d+$/.test(String(domId))) {
      try {
        if (BigInt(domId) > MESSAGE_ID_OFFSET) {
          return 'https://t.me/c/' + peer.slice(1) + '/' + messageId;
        }
      } catch {
        return null;
      }
    }
    return null;
  }

  function normalizeText(value) {
    return String(value ?? '')
      .replace(/\r\n?/g, '\n')
      .replace(/\u00a0/g, ' ')
      .replace(/[ \t]+\n/g, '\n')
      .replace(/\n[ \t]+/g, '\n')
      .replace(/[ \t]{2,}/g, ' ')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  function normalizeLabel(value) {
    return String(value || '')
      .toLocaleLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .trim();
  }

  function localDateKey(date) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return year + '-' + month + '-' + day;
  }

  function parseMachineTimestamp(value) {
    if (value === null || value === undefined || value === '') return null;
    const numeric = Number(value);
    if (Number.isFinite(numeric) && numeric > 0) {
      const milliseconds = numeric > 100000000000 ? numeric : numeric * 1000;
      const date = new Date(milliseconds);
      return Number.isNaN(date.getTime()) ? null : date.getTime();
    }
    if (typeof value === 'string' && !/^\d+(?:\.\d+)?$/.test(value.trim())) {
      const parsed = Date.parse(value);
      return Number.isNaN(parsed) ? null : parsed;
    }
    return null;
  }

  function parseTimeLabel(value) {
    const match = /(\d{1,2}):(\d{2})(?:\s*([AP]M))?/i.exec(String(value || ''));
    if (!match) return null;
    let hours = Number(match[1]);
    const minutes = Number(match[2]);
    const meridiem = match[3] ? match[3].toUpperCase() : null;
    if (minutes > 59 || hours > 23 || (meridiem && (hours < 1 || hours > 12))) return null;
    if (meridiem === 'AM' && hours === 12) hours = 0;
    if (meridiem === 'PM' && hours !== 12) hours += 12;
    return { hours, minutes };
  }

  function combineDateAndTime(dateKey, timeValue) {
    if (!dateKey) return null;
    const dateParts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey);
    const time = parseTimeLabel(timeValue);
    if (!dateParts || !time) return null;
    const date = new Date(
      Number(dateParts[1]),
      Number(dateParts[2]) - 1,
      Number(dateParts[3]),
      time.hours,
      time.minutes,
      0,
      0
    );
    return Number.isNaN(date.getTime()) ? null : date.getTime();
  }

  function parseDateLabel(label, locale, nowValue) {
    const original = String(label || '').trim();
    if (!original) return null;
    const now = nowValue ? new Date(nowValue) : new Date();
    const cacheKey = locale + '|' + localDateKey(now) + '|' + original;
    if (dateLabelCache.has(cacheKey)) return dateLabelCache.get(cacheKey);
    const target = normalizeLabel(original);
    let result = null;
    const isoMatch = /\b(\d{4})-(\d{1,2})-(\d{1,2})\b/.exec(original);
    if (isoMatch) {
      const candidate = new Date(Number(isoMatch[1]), Number(isoMatch[2]) - 1, Number(isoMatch[3]), 12);
      if (candidate.getFullYear() === Number(isoMatch[1]) && candidate.getMonth() === Number(isoMatch[2]) - 1 && candidate.getDate() === Number(isoMatch[3])) {
        result = localDateKey(candidate);
      }
    }
    const relativeDays = new Map([
      ['today', 0], ['сегодня', 0], ['hoy', 0], ['aujourd hui', 0], ['heute', 0], ['oggi', 0], ['hoje', 0],
      ['yesterday', -1], ['вчера', -1], ['ayer', -1], ['hier', -1], ['gestern', -1], ['ieri', -1], ['ontem', -1]
    ]);
    if (!result && relativeDays.has(target)) {
      const candidate = new Date(now);
      candidate.setDate(candidate.getDate() + relativeDays.get(target));
      result = localDateKey(candidate);
    }
    if (!result) {
      try {
        const weekdayFormatter = new Intl.DateTimeFormat(locale, { weekday: 'long' });
        for (let back = 0; back < 7; back += 1) {
          const candidate = new Date(now);
          candidate.setDate(candidate.getDate() - back);
          if (normalizeLabel(weekdayFormatter.format(candidate)) === target) {
            result = localDateKey(candidate);
            break;
          }
        }
      } catch {
        result = null;
      }
    }
    if (!result) {
      try {
        const yearMatch = /\b((?:19|20)\d{2})\b/.exec(target);
        const explicitYear = yearMatch ? Number(yearMatch[1]) : null;
        const years = explicitYear ? [explicitYear] : [now.getFullYear(), now.getFullYear() - 1];
        const numbers = (target.match(/\b\d{1,4}\b/g) || []).filter(value => !explicitYear || Number(value) !== explicitYear);
        const dayNumber = numbers.map(Number).find(value => value >= 1 && value <= 31);
        const locales = [locale, 'en'].filter(Boolean);
        for (const currentLocale of locales) {
          if (result) break;
          const monthFormatter = new Intl.DateTimeFormat(currentLocale, { month: 'long' });
          let monthNumber = null;
          let aliasMonth = null;
          const aliases = MONTH_ALIASES[String(currentLocale).split('-')[0]] || [];
          for (let month = 0; month < 12; month += 1) {
            const monthName = normalizeLabel(monthFormatter.format(new Date(2020, month, 1)));
            if (monthName && target.includes(monthName)) {
              monthNumber = month;
              break;
            }
            if (aliases[month] && target.includes(normalizeLabel(aliases[month]))) aliasMonth = month;
          }
          if (aliasMonth !== null && dayNumber !== undefined) {
            for (const year of years) {
              const candidate = new Date(year, aliasMonth, dayNumber, 12);
              if (candidate.getFullYear() === year && candidate.getMonth() === aliasMonth && candidate.getDate() === dayNumber) {
                result = localDateKey(candidate);
                break;
              }
            }
          }
          for (const year of years) {
            if (result) break;
            const formatters = [
              new Intl.DateTimeFormat(currentLocale, { day: 'numeric', month: 'long', ...(explicitYear ? { year: 'numeric' } : {}) }),
              new Intl.DateTimeFormat(currentLocale, { weekday: 'long', day: 'numeric', month: 'long', ...(explicitYear ? { year: 'numeric' } : {}) })
            ];
            const months = monthNumber === null ? Array.from({ length: 12 }, (_, index) => index) : [monthNumber];
            for (const month of months) {
              if (result) break;
              const days = monthNumber === null && dayNumber === undefined ? 31 : 32;
              for (let day = 1; day < days; day += 1) {
                if (dayNumber !== undefined && day !== dayNumber) continue;
                const candidate = new Date(year, month, day, 12);
                if (candidate.getMonth() !== month || candidate.getDate() !== day) continue;
                if (formatters.some(formatter => normalizeLabel(formatter.format(candidate)) === target)) {
                  result = localDateKey(candidate);
                  break;
                }
              }
            }
          }
        }
      } catch {
        result = null;
      }
    }
    if (!result && /\b(?:19|20)\d{2}\b/.test(original) && /\p{L}/u.test(original)) {
      const parsed = Date.parse(original);
      if (!Number.isNaN(parsed)) result = localDateKey(new Date(parsed));
    }
    if (dateLabelCache.size > 500) dateLabelCache.clear();
    dateLabelCache.set(cacheKey, result);
    return result;
  }

  function hashString(value) {
    const input = String(value ?? '');
    let first = 0xdeadbeef;
    let second = 0x41c6ce57;
    for (let index = 0; index < input.length; index += 1) {
      const code = input.charCodeAt(index);
      first = Math.imul(first ^ code, 2654435761);
      second = Math.imul(second ^ code, 1597334677);
    }
    first = Math.imul(first ^ (first >>> 16), 2246822507) ^ Math.imul(second ^ (second >>> 13), 3266489909);
    second = Math.imul(second ^ (second >>> 16), 2246822507) ^ Math.imul(first ^ (first >>> 13), 3266489909);
    return (second >>> 0).toString(16).padStart(8, '0') + (first >>> 0).toString(16).padStart(8, '0');
  }

  function messageSortKey(message) {
    if (message.id && /^\d+$/.test(message.id)) return message.id.padStart(20, '0');
    const timestamp = message.timestamp ? Date.parse(message.timestamp) : 0;
    const safeTimestamp = Number.isFinite(timestamp) && timestamp > 0 ? timestamp : 0;
    return String(safeTimestamp).padStart(15, '0') + ':' + (message.fallbackKey || message.contentHash || hashString(message.text));
  }

  function createMessageKey(chatId, message) {
    const identity = message.id ? 'id:' + message.id : 'fp:' + (message.fallbackKey || message.contentHash || hashString([
      message.timestamp,
      message.date,
      message.time,
      message.sender,
      message.text
    ].join('|')));
    return chatId + ':' + identity;
  }

  function unionBy(items, keyFunction) {
    const result = new Map();
    for (const item of items || []) {
      if (!item) continue;
      const key = keyFunction(item);
      if (!result.has(key)) result.set(key, item);
    }
    return [...result.values()];
  }

  function mergeMessages(existing, incoming) {
    const record = { ...existing };
    let changed = false;
    const existingText = String(record.text || '');
    const incomingText = String(incoming.text || '');
    const hashChanged = Boolean(incoming.contentHash && incoming.contentHash !== record.contentHash);
    const scalarFields = ['timestamp', 'date', 'dateLabel', 'time', 'sender', 'sourceUrl', 'domId', 'kind'];
    for (const field of scalarFields) {
      const missing = record[field] === null || record[field] === undefined || record[field] === '';
      const present = incoming[field] !== null && incoming[field] !== undefined && incoming[field] !== '';
      if (present && (missing || (hashChanged && incoming[field] !== record[field] && incomingText.length >= existingText.length))) {
        record[field] = incoming[field];
        changed = true;
      }
    }
    if (incomingText.length > existingText.length || (hashChanged && incomingText.length === existingText.length && incomingText !== existingText)) {
      record.text = incomingText;
      changed = true;
    }
    const links = unionBy([...(record.links || []), ...(incoming.links || [])], link => link.url);
    if (links.length !== (record.links || []).length) changed = true;
    record.links = links;
    const media = unionBy([...(record.media || []), ...(incoming.media || [])], item => item.type + '|' + (item.url || ''));
    if (media.length !== (record.media || []).length) changed = true;
    record.media = media;
    if (changed && incoming.contentHash && incomingText.length >= existingText.length) record.contentHash = incoming.contentHash;
    if (changed) record.revision = (Number(record.revision) || 1) + 1;
    return { record, changed };
  }

  function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, character => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;'
    })[character]);
  }

  function safeFilePart(value) {
    const cleaned = String(value || 'telegram-chat')
      .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '-')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 80);
    return cleaned || 'telegram-chat';
  }

  function formatFileName(chatTitle, extension, dateValue) {
    const date = dateValue ? new Date(dateValue) : new Date();
    const stamp = Number.isNaN(date.getTime()) ? 'export' : date.toISOString().slice(0, 19).replace(/[:T]/g, '-');
    return safeFilePart(chatTitle) + '-' + stamp + '.' + extension;
  }

  function clampNumber(value, minimum, maximum, fallback) {
    const numeric = Number(value);
    if (!Number.isFinite(numeric)) return fallback;
    return Math.min(maximum, Math.max(minimum, Math.round(numeric)));
  }

  return {
    MESSAGE_ID_OFFSET,
    normalizeMessageId,
    detectClient,
    getChatIdentity,
    getSourceUrl,
    normalizeText,
    normalizeLabel,
    localDateKey,
    parseMachineTimestamp,
    parseTimeLabel,
    combineDateAndTime,
    parseDateLabel,
    hashString,
    messageSortKey,
    createMessageKey,
    mergeMessages,
    escapeHtml,
    safeFilePart,
    formatFileName,
    clampNumber
  };
});
