(function (root, factory) {
  const shared = typeof module === 'object' && module.exports ? require('./shared.js') : root.TGShared;
  const api = factory(shared);
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.TGExtractor = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (Shared) {
  'use strict';

  const ROOT_SELECTORS = {
    a: [
      '.MessageList.custom-scroll',
      '.MessageList',
      '.message-list',
      '.middle-column__content',
      '#middle-column .custom-scroll',
      '[class*="MessageList"]',
      '[class*="message-list"]',
      '[data-message-list]'
    ],
    k: [
      '.bubbles .bubbles-scrollable',
      '.bubbles .scrollable-y',
      '.bubbles-scrollable',
      '.bubbles',
      '.chat-tabs .scrollable',
      '[class*="bubbles-scrollable"]',
      '[class*="message-list"]',
      '[data-message-list]'
    ]
  };

  const MESSAGE_SELECTORS = {
    a: [
      '.Message[data-message-id]',
      '.Message[id^="message-"]',
      '.message[data-message-id]',
      '[data-message-id]'
    ],
    k: [
      '.bubble[data-mid]',
      '.message[data-mid]',
      '[data-mid]'
    ]
  };

  const TEXT_SELECTORS = [
    '.translatable-message',
    '.text-content',
    '.message-text',
    '.message_content',
    '.message-content',
    '.bubble-content',
    '.Message-content',
    '.text'
  ];

  const SENDER_SELECTORS = [
    '[data-sender-name]',
    '[data-author]',
    '[data-from-name]',
    '.message-author',
    '.message-sender',
    '.sender-name',
    '.author-name',
    '.MessageAuthor',
    '.message-header .name',
    '.message-header .author',
    '.bubble-author',
    '.sender'
  ];

  const TIME_SELECTORS = [
    '.message-time',
    '.time-inner',
    '.message-time',
    'time',
    '.time'
  ];

  const DATE_GROUP_SELECTOR = '.bubbles-date-group, .message-date-group, [class*="date-group"], [class*="dateGroup"]';
  const DATE_TITLE_SELECTOR = '.bubbles-date-group__title, .sticky-date, .message-date, .date-title, [class*="date-group__title"]';
  const GROUP_SELECTOR = '.message-group, .MessageGroup, .bubbles-group, .grouped-messages, [class*="message-group"]';
  const NOISE_SELECTOR = [
    '.reply',
    '.bubble-reply',
    '.RepliedMessage',
    '.reply-preview',
    '.web-page-preview',
    '.web-page',
    '.preview',
    '.embed',
    '.forward-name',
    '.forwarded-from',
    '.attribution',
    '.message-comments-wrapper',
    '.message-comments',
    '.bubble-comments',
    '.reactions',
    '.reactions-element',
    '.Reactions',
    '.time',
    '.time-inner',
    '.message-time',
    '.post-views',
    '.message-views',
    '.MessageMeta',
    '.message-meta',
    '.translation-animation',
    '.bubble-controls',
    '.show-more',
    '.show-more-button',
    '.translation-button',
    '.RippleEffect',
    '.ripple-container',
    '.message-author',
    '.message-sender',
    '.sender-name',
    '.author-name',
    '.MessageAuthor',
    '.bubble-author',
    '.sender',
    'script',
    'style',
    'noscript',
    'button',
    'input',
    'textarea',
    'select'
  ].join(',');

  const MEDIA_SELECTORS = [
    ['photo', '.message-photo img, .photo img, img.photo, .media-photo img'],
    ['video', 'video, .message-video, .video-thumbnail'],
    ['audio', 'audio, .message-audio, .audio'],
    ['voice', '.voice, .audio-voice, .message-voice'],
    ['document', '.document, .message-document, .file'],
    ['sticker', '.sticker, .message-sticker'],
    ['gif', '.gif, .message-gif'],
    ['poll', '.poll, .message-poll'],
    ['location', '.location, .message-location'],
    ['contact', '.contact, .message-contact'],
    ['webpage', '.web-page, .web-page-preview'],
    ['album', '[class*="album"]']
  ];

  const SHOW_MORE_SELECTOR = '.show-more, .show-more-button, .btn-show-more, [class*="show-more"], button';
  const SHOW_MORE_TEXT = /(show\s+more|show\s+full|read\s+more|развернуть|показать\s+ещё|показать\s+полностью|Читать\s+далее|Más|Weiterlesen|Afficher\s+plus)/i;
  const SHOW_MORE_SUFFIX = /[\s·…]*(show\s+more|show\s+full|read\s+more|развернуть|показать\s+ещё|показать\s+полностью|читать\s+далее|weiterlesen|afficher\s+plus)\.?$/i;

  class DomExtractor {
    constructor(options) {
      const settings = options || {};
      this.window = settings.window || globalThis.window;
      this.document = settings.document || this.window.document;
      this.locale = settings.locale || this.window.navigator.language || 'en';
      this.client = Shared.detectClient(this.window.location.pathname);
      this.activeRoot = null;
    }

    isVisible(element) {
      if (!element || !element.isConnected) return false;
      if (typeof element.getClientRects === 'function' && element.getClientRects().length === 0) return false;
      const style = this.window.getComputedStyle(element);
      return style.display !== 'none' && style.visibility !== 'hidden' && style.visibility !== 'collapse';
    }

    getChat() {
      if (!this.client) return null;
      const titleSelectors = [
        '.chat-info .peer-title',
        '.middle-header .peer-title',
        '.ChatInfo .peer-title',
        '.chat-header .peer-title',
        '.ChannelInfo .peer-title',
        '.UserInfo .peer-title',
        'header .peer-title',
        'header h1'
      ];
      let title = '';
      for (const selector of titleSelectors) {
        const element = [...this.document.querySelectorAll(selector)].find(candidate => this.isVisible(candidate));
        if (element && Shared.normalizeText(element.textContent)) {
          title = Shared.normalizeText(element.textContent);
          break;
        }
      }
      if (!title && this.document.title && !/^telegram\s+web$/i.test(this.document.title.trim())) {
        title = this.document.title.split(/[•|]/)[0].trim();
      }
      return Shared.getChatIdentity(this.window.location, title);
    }

    findHistoryRoot() {
      if (!this.client) return null;
      const selectors = ROOT_SELECTORS[this.client];
      const candidates = new Set();
      selectors.forEach((selector, index) => {
        this.document.querySelectorAll(selector).forEach(element => {
          if (this.isVisible(element)) candidates.add({ element, bonus: (selectors.length - index) * 4 });
        });
      });
      let best = null;
      let bestScore = 0;
      for (const candidate of candidates) {
        const count = candidate.element.querySelectorAll(MESSAGE_SELECTORS[this.client].join(',')).length;
        const scrollable = candidate.element.scrollHeight > candidate.element.clientHeight + 4 ? 80 : 0;
        const score = candidate.bonus + count * 12 + scrollable + Math.min(40, candidate.element.clientHeight / 20);
        if (score > bestScore) {
          best = candidate.element;
          bestScore = score;
        }
      }
      if (this.activeRoot && this.isVisible(this.activeRoot)) {
        const currentScore = this.activeRoot.querySelectorAll(MESSAGE_SELECTORS[this.client].join(',')).length * 12 + 20;
        if (!best || currentScore >= bestScore - 12) best = this.activeRoot;
      }
      this.activeRoot = best || this.activeRoot;
      return best;
    }

    normalizeMessageElement(element) {
      if (!element || element.nodeType !== 1) return null;
      const known = element.matches('.Message, .message, .bubble')
        ? element
        : element.closest('.Message, .message, .bubble');
      const candidate = known || element;
      if (candidate.closest('.reply, .RepliedMessage, .reply-preview, .bubbles-remover')) return null;
      return candidate;
    }

    findMessageElements(rootElement) {
      if (!rootElement || !this.client) return [];
      const elements = new Set();
      const selector = MESSAGE_SELECTORS[this.client].join(',') + ', [id^="message-"]';
      rootElement.querySelectorAll(selector).forEach(element => {
        const normalized = this.normalizeMessageElement(element);
        if (normalized && rootElement.contains(normalized)) elements.add(normalized);
      });
      return [...elements].filter(element => {
        const rawId = this.extractDomId(element);
        return Boolean(rawId || element.matches('.Message, .message, .bubble'));
      }).sort((first, second) => {
        if (first === second) return 0;
        return first.compareDocumentPosition(second) & 2 ? 1 : -1;
      });
    }

    extractFromNode(node, activeRoot) {
      if (!node || node.nodeType !== 1 || !this.client) return [];
      const elements = new Set();
      const own = this.normalizeMessageElement(node);
      if (own) elements.add(own);
      node.querySelectorAll(MESSAGE_SELECTORS[this.client].join(',') + ', [id^="message-"]').forEach(element => {
        const normalized = this.normalizeMessageElement(element);
        if (normalized) elements.add(normalized);
      });
      const chat = this.getChat();
      if (!chat) return [];
      return this.extractAll([...elements], chat);
    }

    extractAll(elements, chat) {
      const identity = chat || this.getChat();
      if (!identity) return [];
      const messages = [];
      let lastSender = null;
      let lastGroup = null;
      let lastParent = null;
      for (const element of elements) {
        const group = element.closest(GROUP_SELECTOR);
        const ownSender = this.extractSender(element);
        let sender = ownSender;
        const continued = element.matches('.is-grouped, .grouped, .message-grouped, .is-continued') && element.parentElement === lastParent;
        if (!sender && lastSender && ((group && group === lastGroup) || continued)) {
          sender = lastSender;
        }
        const message = this.extractMessage(element, identity, sender);
        if (message) messages.push(message);
        if (ownSender) lastSender = ownSender;
        if (group) lastGroup = group;
        lastParent = element.parentElement;
      }
      return messages;
    }

    scan(rootElement) {
      const rootNode = rootElement || this.findHistoryRoot();
      const chat = this.getChat();
      if (!rootNode || !chat) return { chat, messages: [], root: rootNode };
      return { chat, messages: this.extractAll(this.findMessageElements(rootNode), chat), root: rootNode };
    }

    extractDomId(element) {
      const direct = element.getAttribute('data-mid') || element.getAttribute('data-message-id');
      if (direct) return direct.trim();
      const child = element.querySelector('[data-mid], [data-message-id]');
      if (child) return (child.getAttribute('data-mid') || child.getAttribute('data-message-id') || '').trim();
      const idMatch = /^message-(\d+)$/.exec(element.id || '');
      return idMatch ? idMatch[1] : '';
    }

    extractSender(element) {
      for (const attribute of ['data-sender-name', 'data-author', 'data-from-name']) {
        const value = Shared.normalizeText(element.getAttribute(attribute));
        if (value) return value;
      }
      for (const selector of SENDER_SELECTORS) {
        const target = element.matches(selector) ? element : element.querySelector(selector);
        if (!target) continue;
        const value = Shared.normalizeText(target.getAttribute('data-sender-name') || target.getAttribute('data-author') || target.textContent);
        if (value) return value;
      }
      return null;
    }

    findDateLabel(element, rootElement) {
      const group = element.closest(DATE_GROUP_SELECTOR);
      if (group) {
        const title = group.querySelector(DATE_TITLE_SELECTOR);
        if (title) return Shared.normalizeText(title.textContent);
      }
      let current = element;
      while (current && current !== rootElement) {
        let previous = current.previousElementSibling;
        while (previous) {
          if (previous.matches(DATE_TITLE_SELECTOR)) return Shared.normalizeText(previous.textContent);
          const title = previous.querySelector ? previous.querySelector(DATE_TITLE_SELECTOR) : null;
          if (title) return Shared.normalizeText(title.textContent);
          previous = previous.previousElementSibling;
        }
        current = current.parentElement;
      }
      return '';
    }

    findTextElement(element) {
      let fallback = null;
      let fallbackLength = -1;
      for (const selector of TEXT_SELECTORS) {
        const candidates = [...element.querySelectorAll(selector)];
        if (element.matches(selector)) candidates.unshift(element);
        for (const candidate of candidates) {
          if (candidate.closest('.reply, .RepliedMessage, .reply-preview')) continue;
          const text = this.serializeText(candidate);
          if (text && selector !== '.message-content' && selector !== '.bubble-content' && selector !== '.Message-content' && selector !== '.text') {
            return { element: candidate, text };
          }
          if (text.length > fallbackLength) {
            fallback = { element: candidate, text };
            fallbackLength = text.length;
          }
        }
      }
      if (!fallback) {
        const text = this.serializeText(element);
        if (text) return { element, text };
      }
      return fallback || { element: null, text: '' };
    }

    serializeText(element) {
      const serialize = node => {
        if (node.nodeType === 3) return node.nodeValue || '';
        if (node.nodeType !== 1) return '';
        if (node.matches(NOISE_SELECTOR)) return '';
        if (node.tagName === 'BR') return '\n';
        if (node.tagName === 'IMG' && node.classList.contains('emoji') && node.alt) return node.alt;
        if (node.tagName === 'IMG' || node.tagName === 'VIDEO' || node.tagName === 'AUDIO') return '';
        const content = [...node.childNodes].map(serialize).join('');
        const block = /^(ADDRESS|ARTICLE|ASIDE|BLOCKQUOTE|DIV|DL|FIELDSET|FIGCAPTION|FIGURE|FOOTER|FORM|H[1-6]|HEADER|LI|MAIN|P|PRE|SECTION|TR|UL|OL)$/.test(node.tagName);
        return block && content ? '\n' + content + '\n' : content;
      };
      const raw = serialize(element);
      return Shared.normalizeText(raw).replace(SHOW_MORE_SUFFIX, '').trim();
    }

    extractLinks(element, textElement) {
      const scope = textElement || element;
      const links = new Map();
      const anchors = [];
      if (scope.matches && scope.matches('a[href]')) anchors.push(scope);
      if (scope.querySelectorAll) anchors.push(...scope.querySelectorAll('a[href]'));
      for (const anchor of anchors) {
        if (anchor.closest(NOISE_SELECTOR)) continue;
        const raw = anchor.getAttribute('href');
        if (!raw) continue;
        try {
          const url = new URL(raw, this.window.location.href);
          if (!['http:', 'https:', 'tg:'].includes(url.protocol)) continue;
          const value = url.href;
          if (!links.has(value)) {
            links.set(value, { text: Shared.normalizeText(anchor.textContent), url: value });
          }
        } catch {
          continue;
        }
      }
      return [...links.values()];
    }

    extractMedia(element) {
      const media = new Map();
      for (const [type, selector] of MEDIA_SELECTORS) {
        element.querySelectorAll(selector).forEach(target => {
          if (target.closest('.reply, .RepliedMessage, .reply-preview')) return;
          const source = target.currentSrc || target.src || target.href || target.querySelector?.('[src], [href]')?.src || '';
          let url = null;
          if (source) {
            try {
              const parsed = new URL(source, this.window.location.href);
              if (['http:', 'https:'].includes(parsed.protocol)) url = parsed.href;
            } catch {
              url = null;
            }
          }
          const key = type + '|' + (url || '');
          if (!media.has(key)) media.set(key, { type, url });
        });
      }
      return [...media.values()];
    }

    extractTime(element) {
      for (const selector of TIME_SELECTORS) {
        const target = element.querySelector(selector);
        if (!target) continue;
        const value = Shared.normalizeText(target.textContent);
        const match = /\b\d{1,2}:\d{2}(?:\s*[AP]M)?\b/i.exec(value);
        if (match) return match[0];
      }
      return '';
    }

    extractMessage(element, chat, contextualSender) {
      const rawId = this.extractDomId(element);
      const normalized = Shared.normalizeMessageId(rawId, this.client);
      const textResult = this.findTextElement(element);
      const text = textResult.text;
      const media = this.extractMedia(element);
      const service = element.matches('.service, .ActionMessage, .action-message, .service-message, [class*="service-message"]');
      if (!normalized.id && !text && !media.length && !service) return null;
      const dateLabel = this.findDateLabel(element, this.activeRoot) || '';
      const displayedTime = this.extractTime(element);
      const timeElement = element.querySelector('time[datetime], [datetime]');
      const machineValue = element.getAttribute('data-timestamp') || element.getAttribute('data-time') || timeElement?.getAttribute('datetime');
      let milliseconds = Shared.parseMachineTimestamp(machineValue);
      let date = milliseconds ? Shared.localDateKey(new Date(milliseconds)) : Shared.parseDateLabel(dateLabel, this.locale);
      let time = displayedTime;
      if (milliseconds && !time) {
        time = new Date(milliseconds).toLocaleTimeString(this.locale, { hour: '2-digit', minute: '2-digit' });
      }
      if (!milliseconds) milliseconds = Shared.combineDateAndTime(date, displayedTime);
      const timestamp = milliseconds ? new Date(milliseconds).toISOString() : null;
      const sender = this.extractSender(element) || contextualSender || null;
      const links = this.extractLinks(element, textResult.element);
      const kind = service ? 'service' : text ? (media.length ? 'media+caption' : 'text') : media.length ? 'media' : 'empty';
      const fallbackKey = element.id || Shared.hashString([dateLabel, displayedTime, sender, text.slice(0, 160), rawId].join('|'));
      const contentHash = Shared.hashString(JSON.stringify({ text, links, media, sender, timestamp }));
      const message = {
        id: normalized.id,
        domId: normalized.domId,
        timestamp,
        date: date || null,
        dateLabel: dateLabel || null,
        time: time || null,
        sender,
        text,
        links,
        media,
        kind,
        sourceUrl: Shared.getSourceUrl(chat, normalized.id, normalized.domId),
        client: this.client,
        chatId: chat.chatId,
        fallbackKey,
        contentHash,
        revision: 1
      };
      message.sortKey = Shared.messageSortKey(message);
      message.key = Shared.createMessageKey(chat.chatId, message);
      return message;
    }

    async expandCollapsed(rootElement) {
      if (!rootElement) return 0;
      let expanded = 0;
      const controls = rootElement.querySelectorAll(SHOW_MORE_SELECTOR);
      for (const control of controls) {
        if (!this.isVisible(control)) continue;
        const label = Shared.normalizeText(control.textContent || control.getAttribute('aria-label'));
        if (!control.matches('.show-more, .show-more-button, .btn-show-more, [class*="show-more"]') && !SHOW_MORE_TEXT.test(label)) continue;
        control.click();
        expanded += 1;
      }
      if (expanded) {
        await new Promise(resolve => this.window.requestAnimationFrame(() => this.window.requestAnimationFrame(resolve)));
      }
      return expanded;
    }

    isLoading(rootElement) {
      const scope = rootElement || this.document;
      const selectors = '.history-loading, .bubbles-loading, .loading, .loader, .spinner, [class*="history-loading"], [class*="bubbles-loading"]';
      if ([...scope.querySelectorAll(selectors)].some(element => this.isVisible(element))) return true;
      const alerts = this.document.querySelectorAll('.toast, .alert, .error, [class*="flood"]');
      return [...alerts].some(element => this.isVisible(element) && /FLOOD_WAIT|too many requests|please wait|попробуйте\s+позже/i.test(element.textContent || ''));
    }

    isBeginning(rootElement) {
      if (!rootElement) return false;
      const selectors = '.bubbles-end, .history-end, .message-list-end, .chat-beginning, [class*="beginning"], [class*="history-end"], [class*="chat-end"]';
      if ([...rootElement.querySelectorAll(selectors)].some(element => this.isVisible(element))) return true;
      return /^(no messages here|there are no messages|beginning of (the )?chat|нет сообщений|начало (чата|переписки))/i.test(Shared.normalizeText(rootElement.textContent).slice(0, 300));
    }
  }

  return { DomExtractor, ROOT_SELECTORS, MESSAGE_SELECTORS, TEXT_SELECTORS, NOISE_SELECTOR };
});
