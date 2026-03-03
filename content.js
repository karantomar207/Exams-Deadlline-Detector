/**
 * content.js
 * Detection pipeline for Deadline Intelligence.
 */

'use strict';

(function bootstrap() {
  if (window.__diInjected) return;
  window.__diInjected = true;

  const state = {
    initialized: false,
    modules: null,
    scanTimer: null,
    lastUrl: '',
    runCountForUrl: 0
  };

  async function loadModules() {
    if (state.modules) return state.modules;

    const [dateParser, contextDetector, classifier, storageManager] = await Promise.all([
      import(chrome.runtime.getURL('utils/dateParser.js')),
      import(chrome.runtime.getURL('utils/contextDetector.js')),
      import(chrome.runtime.getURL('utils/classifier.js')),
      import(chrome.runtime.getURL('utils/storageManager.js'))
    ]);

    state.modules = {
      parseDatesFromPage: dateParser.parseDatesFromPage,
      detectContext: contextDetector.detectContext,
      classifyDate: classifier.classifyDate,
      getCachedDetections: storageManager.getCachedDetections,
      setCachedDetections: storageManager.setCachedDetections
    };

    return state.modules;
  }

  function updateFloatingBadge(count) {
    const existing = document.getElementById('di-floating-badge');
    if (count <= 0) {
      if (existing) existing.remove();
      return;
    }

    if (existing) {
      const countEl = existing.querySelector('.di-badge-count');
      if (countEl) countEl.textContent = String(count);
      return;
    }

    const badge = document.createElement('button');
    badge.id = 'di-floating-badge';
    badge.type = 'button';
    badge.innerHTML = '<span class="di-badge-icon">\ud83d\uddd3</span><span class="di-badge-count"></span>';
    const countEl = badge.querySelector('.di-badge-count');
    if (countEl) countEl.textContent = String(count);

    badge.style.cssText = [
      'position:fixed',
      'bottom:20px',
      'right:20px',
      'z-index:2147483647',
      'display:flex',
      'align-items:center',
      'gap:6px',
      'padding:10px 14px',
      'border:none',
      'border-radius:999px',
      'cursor:pointer',
      'font-weight:700',
      'font-size:13px',
      'color:#fff',
      'background:linear-gradient(135deg,#2563eb,#1d4ed8)',
      'box-shadow:0 8px 24px rgba(37,99,235,0.35)'
    ].join(';');

    badge.addEventListener('click', () => {
      chrome.runtime.sendMessage({ type: 'OPEN_SIDE_PANEL' }, () => void chrome.runtime.lastError);
    });

    document.body.appendChild(badge);
  }

  function stripToSerializable(deadline) {
    return {
      ...deadline,
      parsedDate: deadline.parsedDate instanceof Date ? deadline.parsedDate.toISOString() : deadline.parsedDate,
      startDate: deadline.startDate instanceof Date ? deadline.startDate.toISOString() : deadline.startDate,
      endDate: deadline.endDate instanceof Date ? deadline.endDate.toISOString() : deadline.endDate
    };
  }

  function normalizeText(text) {
    return (text || '').toLowerCase().replace(/\s+/g, ' ').trim();
  }

  function scoreEventHintQuality(hint) {
    const text = normalizeText(hint);
    if (!text) return 0;
    if (['event', 'events', 'important dates', 'dates', 'schedule', 'details'].includes(text)) return 1;
    return text.length >= 10 ? 3 : 2;
  }

  function hashString(input) {
    let hash = 0;
    for (let i = 0; i < input.length; i += 1) {
      hash = ((hash << 5) - hash) + input.charCodeAt(i);
      hash |= 0;
    }
    return Math.abs(hash).toString(36);
  }

  function buildStableId({ type, startDate, endDate, processStage, pageUrl, eventHint }) {
    const key = [
      type || '',
      (startDate || '').slice(0, 10),
      (endDate || '').slice(0, 10),
      processStage || '',
      pageUrl || '',
      (eventHint || '').toLowerCase().replace(/\s+/g, ' ').trim()
    ].join('|');
    return `di_${hashString(key)}`;
  }

  function shouldSkipUrl(url) {
    return !/^https?:/i.test(url || '');
  }

  async function detectDeadlines(forceFresh = false) {
    const url = window.location.href;
    if (shouldSkipUrl(url)) return [];

    const modules = await loadModules();

    if (state.lastUrl !== url) {
      state.lastUrl = url;
      state.runCountForUrl = 0;
    }

    if (!forceFresh && state.runCountForUrl > 0) {
      const cached = await modules.getCachedDetections(url);
      if (cached && Array.isArray(cached)) return cached;
    }

    const candidates = modules.parseDatesFromPage();
    const acceptedByKey = new Map();

    for (const candidate of candidates) {
      if (candidate.dateRole === 'end' && candidate.rangeStartDate) {
        continue;
      }

      const context = modules.detectContext(candidate.contextSnippet, candidate.sourceNode);
      if (!context) continue;

      const startDate = candidate.rangeStartDate || candidate.parsedDate;
      const endDate = candidate.rangeEndDate || null;
      const parsedDate = candidate.parsedDate;

      const classification = modules.classifyDate(parsedDate, context, {
        startDate,
        endDate,
        dateRole: candidate.dateRole,
        isMonthOnly: candidate.isMonthOnly
      });

      const normalizedHint = normalizeText(context.eventHint);
      const dedupeKey = [
        context.type,
        startDate.toISOString().slice(0, 10),
        endDate ? endDate.toISOString().slice(0, 10) : 'none',
        normalizedHint || 'untitled',
        window.location.hostname
      ].join('|');

      const stableId = buildStableId({
        type: context.type,
        startDate: startDate.toISOString(),
        endDate: endDate ? endDate.toISOString() : '',
        processStage: context.processStage,
        pageUrl: url,
        eventHint: context.eventHint
      });

      const candidateResult = stripToSerializable({
        ...classification,
        id: stableId,
        type: context.type,
        eventCategory: context.eventCategory || 'General',
        processStage: context.processStage || 'Important Date',
        processOrder: typeof context.processOrder === 'number' ? context.processOrder : 99,
        rawString: candidate.rawString,
        parsedDate,
        startDate,
        endDate,
        reminderBaseDate: endDate || parsedDate,
        contextSnippet: candidate.contextSnippet,
        contextSummary: context.contextSummary || '',
        keyPhrases: context.keyPhrases || [],
        eventHint: context.eventHint,
        relevanceScore: context.relevanceScore,
        pageUrl: url,
        pageTitle: document.title,
        detectedAt: Date.now()
      });

      const existing = acceptedByKey.get(dedupeKey);
      if (!existing) {
        acceptedByKey.set(dedupeKey, candidateResult);
      } else {
        const existingScore = (existing.relevanceScore || 0) + scoreEventHintQuality(existing.eventHint);
        const currentScore = (candidateResult.relevanceScore || 0) + scoreEventHintQuality(candidateResult.eventHint);
        if (currentScore > existingScore) {
          acceptedByKey.set(dedupeKey, candidateResult);
        }
      }
    }

    const accepted = Array.from(acceptedByKey.values());
    accepted.sort((a, b) => {
      if (a.status === 'past' && b.status !== 'past') return 1;
      if (a.status !== 'past' && b.status === 'past') return -1;
      return a.countdown_days - b.countdown_days;
    });

    await modules.setCachedDetections(url, accepted);
    state.runCountForUrl += 1;

    return accepted;
  }

  function reportDeadlines(deadlines) {
    updateFloatingBadge(deadlines.length);

    chrome.runtime.sendMessage(
      {
        type: 'DEADLINES_DETECTED',
        deadlines,
        url: window.location.href
      },
      () => {
        void chrome.runtime.lastError;
      }
    );
  }

  async function runDetectionOnce(forceFresh = false) {
    try {
      const deadlines = await detectDeadlines(forceFresh);
      reportDeadlines(deadlines);
    } catch {
      // Keep page clean; failures should not affect host page.
    }
  }

  function scheduleDetection() {
    clearTimeout(state.scanTimer);
    state.scanTimer = setTimeout(() => runDetectionOnce(false), 250);
  }

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.type !== 'FORCE_DETECTION') return false;
    runDetectionOnce(true).then(() => sendResponse({ ok: true })).catch(() => sendResponse({ ok: false }));
    return true;
  });

  function setupSpaListeners() {
    const originalPushState = history.pushState.bind(history);
    const originalReplaceState = history.replaceState.bind(history);

    history.pushState = function pushStateProxy(...args) {
      originalPushState(...args);
      scheduleDetection();
    };

    history.replaceState = function replaceStateProxy(...args) {
      originalReplaceState(...args);
      scheduleDetection();
    };

    window.addEventListener('popstate', scheduleDetection);
  }

  function init() {
    if (state.initialized) return;
    state.initialized = true;

    setupSpaListeners();

    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', scheduleDetection, { once: true });
    } else {
      scheduleDetection();
    }
  }

  init();
})();
