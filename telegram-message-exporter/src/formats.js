(function (root, factory) {
  const shared = typeof module === 'object' && module.exports ? require('./shared.js') : root.TGShared;
  const api = factory(shared);
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.TGFormats = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (Shared) {
  'use strict';

  const DEFINITIONS = {
    txt: { extension: 'txt', mime: 'text/plain;charset=utf-8', label: 'Plain text' },
    json: { extension: 'json', mime: 'application/json;charset=utf-8', label: 'JSON' },
    csv: { extension: 'csv', mime: 'text/csv;charset=utf-8', label: 'CSV' },
    html: { extension: 'html', mime: 'text/html;charset=utf-8', label: 'HTML' }
  };

  function exportMessage(message) {
    return {
      id: message.id ?? null,
      domId: message.domId ?? null,
      timestamp: message.timestamp ?? null,
      date: message.date ?? null,
      dateLabel: message.dateLabel ?? null,
      time: message.time ?? null,
      sender: message.sender ?? null,
      text: message.text ?? '',
      links: message.links || [],
      media: message.media || [],
      kind: message.kind || 'empty',
      sourceUrl: message.sourceUrl ?? null,
      client: message.client || null
    };
  }

  function displayTimestamp(message) {
    return message.timestamp || [message.date || message.dateLabel, message.time].filter(Boolean).join(' ') || 'Unknown time';
  }

  function linkText(message) {
    return (message.links || []).map(link => link.url).filter(Boolean).join(' ');
  }

  function mediaText(message) {
    return (message.media || []).map(item => item.type + (item.url ? ': ' + item.url : '')).join(' ');
  }

  function csvCell(value, protect) {
    let text = String(value ?? '');
    if (protect && /^\s*[=+@]/.test(text)) text = "'" + text;
    if (protect && /^\s*-(?!\d+(?:\.\d+)?\s*$)/.test(text)) text = "'" + text;
    return '"' + text.replace(/"/g, '""') + '"';
  }

  function safeLink(url) {
    try {
      const parsed = new URL(String(url));
      return ['http:', 'https:', 'tg:'].includes(parsed.protocol) ? parsed.href : null;
    } catch {
      return null;
    }
  }

  function textWriter() {
    return {
      header(meta) {
        const chat = meta.chat || {};
        return [
          'Telegram Message Exporter',
          'Chat: ' + (chat.title || chat.route || ''),
          'Chat ID: ' + (chat.chatId || ''),
          'Client: Telegram Web ' + String(chat.client || '').toUpperCase(),
          'Exported: ' + meta.exportedAt,
          'Messages: ' + meta.count,
          'History boundary: ' + (meta.complete ? 'beginning reached' : meta.stopReason || 'oldest accessible boundary'),
          '',
          ''
        ].join('\n');
      },
      message(message) {
        const links = linkText(message);
        const media = mediaText(message);
        return [
          '[' + displayTimestamp(message) + '] ' + (message.sender || 'Unknown sender') + ' (ID: ' + (message.id || 'unavailable') + ')',
          message.text || '[No text content]',
          links ? 'Links: ' + links : '',
          media ? 'Media: ' + media : '',
          message.sourceUrl ? 'Source: ' + message.sourceUrl : '',
          '',
          ''
        ].filter((line, index) => line || index < 2 || index >= 5).join('\n');
      },
      footer() {
        return '';
      }
    };
  }

  function jsonWriter() {
    let first = true;
    return {
      header(meta) {
        return '{\n  "formatVersion": 1,\n  "generator": "Telegram Message Exporter",\n  "exportedAt": ' + JSON.stringify(meta.exportedAt) + ',\n  "chat": ' + JSON.stringify(meta.chat || {}) + ',\n  "messageCount": ' + Number(meta.count || 0) + ',\n  "complete": ' + Boolean(meta.complete) + ',\n  "stopReason": ' + JSON.stringify(meta.stopReason || null) + ',\n  "messages": [\n';
      },
      message(message) {
        const prefix = first ? '' : ',\n';
        first = false;
        return prefix + '    ' + JSON.stringify(exportMessage(message));
      },
      footer() {
        return '\n  ]\n}\n';
      }
    };
  }

  function csvWriter() {
    const columns = ['message_id', 'dom_id', 'timestamp', 'date', 'date_label', 'time', 'sender', 'text', 'links', 'media', 'kind', 'source_url', 'client', 'chat_id'];
    return {
      header(meta) {
        return '\uFEFF' + columns.map(column => csvCell(column, false)).join(',') + '\n';
      },
      message(message, index, meta) {
        const values = [
          message.id,
          message.domId,
          message.timestamp,
          message.date,
          message.dateLabel,
          message.time,
          message.sender,
          message.text,
          linkText(message),
          mediaText(message),
          message.kind,
          message.sourceUrl,
          message.client,
          meta.chat?.chatId
        ];
        return values.map((value, columnIndex) => csvCell(value, columnIndex === 6 || columnIndex === 7 || columnIndex === 8 || columnIndex === 9)).join(',') + '\n';
      },
      footer() {
        return '';
      }
    };
  }

  function htmlWriter() {
    return {
      header(meta) {
        const chat = meta.chat || {};
        return '<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width,initial-scale=1">\n<title>' + Shared.escapeHtml(chat.title || 'Telegram export') + '</title>\n<style>\n:root{color-scheme:light dark;--bg:#f7f2fa;--card:#fff;--text:#1d1b20;--muted:#625b71;--accent:#65558f;--line:#e7e0ec}@media(prefers-color-scheme:dark){:root{--bg:#141218;--card:#1d1b20;--text:#e6e0e9;--muted:#cac4d0;--accent:#d0bcff;--line:#49454f}}*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--text);font:15px/1.55 Roboto,Segoe UI,Arial,sans-serif}main{max-width:960px;margin:auto;padding:40px 20px}header{background:var(--card);border:1px solid var(--line);border-radius:28px;padding:28px;margin-bottom:24px}h1{font-size:32px;line-height:1.15;margin:0 0 12px}h2{font-size:18px;margin:0 0 8px}.meta{color:var(--muted)}.message{background:var(--card);border:1px solid var(--line);border-radius:22px;padding:20px;margin:14px 0;box-shadow:0 2px 8px #00000008}.message header{padding:0;border:0;background:transparent;margin:0}.sender{font-weight:700}.time{color:var(--muted);font-size:13px}.text{white-space:pre-wrap;overflow-wrap:anywhere;margin:14px 0}.links{overflow-wrap:anywhere}.links a{color:var(--accent)}.media{color:var(--muted);font-size:13px}.id{font:12px ui-monospace,monospace;color:var(--muted)}footer{color:var(--muted);padding:24px 0}@media(max-width:600px){main{padding:18px 12px}header{border-radius:22px;padding:20px}h1{font-size:26px}}\n</style>\n</head>\n<body>\n<main>\n<header>\n<h1>' + Shared.escapeHtml(chat.title || 'Telegram chat') + '</h1>\n<div class="meta">' + Shared.escapeHtml(chat.chatId || '') + ' · Telegram Web ' + Shared.escapeHtml(String(chat.client || '').toUpperCase()) + '</div>\n<div class="meta">Exported ' + Shared.escapeHtml(meta.exportedAt) + ' · ' + Number(meta.count || 0) + ' messages</div>\n<div class="meta">History boundary: ' + Shared.escapeHtml(meta.complete ? 'beginning reached' : meta.stopReason || 'oldest accessible boundary') + '</div>\n</header>\n<section aria-label="Messages">\n';
      },
      message(message) {
        const links = (message.links || []).map(link => {
          const url = safeLink(link.url);
          return url ? '<div class="links"><a href="' + Shared.escapeHtml(url) + '" rel="noreferrer noopener">' + Shared.escapeHtml(link.text || url) + '</a></div>' : '';
        }).join('');
        const media = mediaText(message);
        return '<article class="message">\n<header><div class="sender">' + Shared.escapeHtml(message.sender || 'Unknown sender') + '</div>\n<div class="time">' + Shared.escapeHtml(displayTimestamp(message)) + '</div>\n<div class="id">Message ID: ' + Shared.escapeHtml(message.id || 'unavailable') + '</div></header>\n<div class="text">' + Shared.escapeHtml(message.text || '[No text content]') + '</div>\n' + links + (media ? '<div class="media">Media: ' + Shared.escapeHtml(media) + '</div>' : '') + (message.sourceUrl ? '<div class="links"><a href="' + Shared.escapeHtml(safeLink(message.sourceUrl) || '#') + '" rel="noreferrer noopener">Original message</a></div>' : '') + '\n</article>\n';
      },
      footer() {
        return '</section>\n<footer>Generated locally by Telegram Message Exporter. No content was uploaded.</footer>\n</main>\n</body>\n</html>\n';
      }
    };
  }

  function createWriter(format) {
    if (format === 'txt') return textWriter();
    if (format === 'json') return jsonWriter();
    if (format === 'csv') return csvWriter();
    if (format === 'html') return htmlWriter();
    throw new Error('Unsupported export format: ' + format);
  }

  return { DEFINITIONS, createWriter, exportMessage, displayTimestamp, csvCell, safeLink };
});
