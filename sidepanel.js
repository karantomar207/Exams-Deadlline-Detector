/**
 * sidepanel.js
 * Unified side panel with This Page + My Tracker views.
 */

'use strict';

import {
  getDeadlines,
  saveDeadline,
  removeDeadline,
  setReminder,
  cancelReminder,
  getInAppAlerts,
  clearInAppAlert
} from './utils/storageManager.js';

import { classifyDate } from './utils/classifier.js';

const state = {
  detectedById: new Map(),
  activeView: 'page',
  trackerRenderVersion: 0
};

function formatDate(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleDateString('en-US', { day: 'numeric', month: 'short', year: 'numeric' });
}

function escapeHtml(text) {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function processOrder(item) {
  return typeof item.processOrder === 'number' ? item.processOrder : 99;
}

function toTagClass(tag, status) {
  if (tag === 'Today') return 'today';
  if (tag === 'Ongoing') return 'ongoing';
  if (tag === 'Tentative') return 'tentative';
  if (status === 'past') return 'past';
  return 'upcoming';
}

function toTagIcon(tag, status) {
  if (tag === 'Today') return '🔥';
  if (tag === 'Ongoing') return '🟢';
  if (tag === 'Tentative') return '🟡';
  if (status === 'past') return '🕰';
  return '⏳';
}

function customReminderLabel(reminder) {
  if (reminder === null || reminder === undefined || reminder === '') return 'Custom...';
  const days = Number(reminder);
  if (!Number.isInteger(days) || [1, 3, 7].includes(days) || days < 0) return 'Custom...';
  if (days === 0) return 'On due date';
  return `${days} days before`;
}

function recalc(item) {
  const parsedDate = new Date(item.parsedDate || item.startDate);
  const startDate = item.startDate ? new Date(item.startDate) : parsedDate;
  const endDate = item.endDate ? new Date(item.endDate) : null;

  const c = classifyDate(parsedDate, { type: item.type, isTentative: item.isTentative }, {
    startDate,
    endDate,
    dateRole: item.dateRole || (endDate ? 'start' : 'point')
  });

  return {
    ...item,
    status: c.status,
    tag: c.tag,
    countdown_days: c.countdown_days,
    countdownLabel: c.countdownLabel,
    hasDateRange: typeof item.hasDateRange === 'boolean' ? item.hasDateRange : c.hasDateRange
  };
}

function renderCard(item, mode, isSaved) {
  const tag = item.tag || (item.status === 'past' ? 'Past' : 'Upcoming');
  const tClass = toTagClass(tag, item.status);
  const tIcon = toTagIcon(tag, item.status);
  const mainDate = item.startDate || item.parsedDate;
  const eventType = item.processStage || item.typeLabel || 'Important Date';

  const headerRight = mode === 'tracker'
    ? `<button class="di-card-remove" data-remove="${item.id}" title="Remove">×</button>`
    : `<span class="di-badge di-badge-${tClass}">${tIcon} ${escapeHtml(tag)}</span>`;

  const saveButton = mode === 'page'
    ? `<button class="di-btn ${isSaved ? 'di-btn-saved' : 'di-btn-primary'} di-btn-sm" data-save="${item.id}" ${isSaved ? 'disabled' : ''}>${isSaved ? '✓ Saved' : '＋ Save'}</button>`
    : '';

  const reminderDate = item.reminderBaseDate || item.endDate || item.parsedDate || item.startDate;
  const reminderBlock = mode === 'tracker' && item.status !== 'past'
    ? `<div class="di-reminder-wrap"><span class="di-reminder-label">🔔 Reminder</span><select class="di-reminder-select" data-reminder="${item.id}" data-date="${reminderDate}"><option value="">Off</option><option value="1" ${item.reminder === 1 ? 'selected' : ''}>1 day before</option><option value="3" ${item.reminder === 3 ? 'selected' : ''}>3 days before</option><option value="7" ${item.reminder === 7 ? 'selected' : ''}>1 week before</option><option value="custom" ${customReminderLabel(item.reminder) !== 'Custom...' ? 'selected' : ''}>${customReminderLabel(item.reminder)}</option></select></div>`
    : '';

  const card = document.createElement('div');
  card.className = 'di-card';
  card.dataset.id = item.id;
  card.innerHTML = `
    <div class="di-card-header">
      <span class="di-card-type">${escapeHtml(eventType)} Date</span>
      ${headerRight}
    </div>
    <div class="di-card-name">${escapeHtml(item.eventHint || 'Detected Deadline')}</div>
    <div class="di-card-meta">
      <div class="di-card-date">📅 ${formatDate(mainDate)}</div>
      <div class="di-countdown ${tClass}">${tIcon} ${escapeHtml(item.countdownLabel || '')}</div>
    </div>
    ${item.hasDateRange ? `<div class="di-card-source">🏷 Start/End Dates</div>` : ''}
    ${item.hasDateRange ? `<div class="di-card-source">🟦 Start: ${formatDate(item.startDate)} | 🟥 End: ${formatDate(item.endDate)}</div>` : ''}
    ${item.contextSummary ? `<div class="di-card-source">🧠 ${escapeHtml(item.contextSummary)}</div>` : ''}
    <div class="di-card-footer">
      ${reminderBlock || '<span></span>'}
      ${saveButton || '<span></span>'}
    </div>
  `;
  return card;
}

async function renderPageDeadlines(deadlines) {
  const subtitle = document.getElementById('sp-subtitle');
  const content = document.getElementById('sp-content');
  const scanBar = document.getElementById('sp-scan-bar');

  scanBar.classList.add('hidden');
  content.innerHTML = '';

  const ordered = [...deadlines].sort((a, b) => {
    const byStage = processOrder(a) - processOrder(b);
    if (byStage !== 0) return byStage;
    return a.countdown_days - b.countdown_days;
  });

  state.detectedById = new Map(ordered.map((item) => [item.id, item]));

  if (!ordered.length) {
    subtitle.textContent = 'No deadlines found on this page';
    content.innerHTML = `<div class="di-empty"><div class="di-empty-icon">🔍</div><div class="di-empty-title">No important deadlines detected on this page.</div><div class="di-empty-desc">Try pages with exam schedules, scholarship forms, or application notices.</div></div>`;
    return;
  }

  subtitle.textContent = `${ordered.length} deadline${ordered.length === 1 ? '' : 's'} detected`;
  const saved = await getDeadlines();
  const savedIds = new Set(saved.map((d) => d.id));

  ordered.forEach((item) => content.appendChild(renderCard(item, 'page', savedIds.has(item.id))));
}

async function renderTracker() {
  const renderVersion = ++state.trackerRenderVersion;
  const subtitle = document.getElementById('sp-subtitle');
  const content = document.getElementById('sp-tracker-content');

  subtitle.textContent = 'Your saved deadlines';
  content.innerHTML = '';

  const saved = (await getDeadlines()).map(recalc);
  if (renderVersion !== state.trackerRenderVersion) return;
  const alerts = await getInAppAlerts();
  if (renderVersion !== state.trackerRenderVersion) return;
  if (!saved.length) {
    content.innerHTML = `<div class="di-empty"><div class="di-empty-icon">📋</div><div class="di-empty-title">No saved deadlines yet</div><div class="di-empty-desc">Save deadlines from the This Page tab to track them here.</div></div>`;
    return;
  }

  const upcoming = saved.filter((d) => d.status !== 'past').sort((a, b) => {
    const byStage = processOrder(a) - processOrder(b);
    if (byStage !== 0) return byStage;
    return a.countdown_days - b.countdown_days;
  });
  const past = saved.filter((d) => d.status === 'past').sort((a, b) => b.countdown_days - a.countdown_days);

  if (upcoming.length) {
    const h1 = document.createElement('div');
    h1.className = 'di-section-label';
    h1.textContent = 'Upcoming';
    content.appendChild(h1);
    upcoming.forEach((item) => {
      if (renderVersion !== state.trackerRenderVersion) return;
      const card = renderCard(item, 'tracker', true);
      if (alerts[item.id]) {
        const marker = document.createElement('div');
        marker.className = 'di-card-source';
        marker.textContent = '⚠ Reminder: 1 day left';
        card.appendChild(marker);
      }
      content.appendChild(card);
    });
  }

  if (past.length) {
    const h2 = document.createElement('div');
    h2.className = 'di-section-label';
    h2.textContent = 'Past';
    content.appendChild(h2);
    past.forEach((item) => {
      if (renderVersion !== state.trackerRenderVersion) return;
      content.appendChild(renderCard(item, 'tracker', true));
    });
  }
}

async function fetchFromBackground(tabId) {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage({ type: 'GET_PAGE_DEADLINES', tabId }, (response) => {
      if (chrome.runtime.lastError) return resolve([]);
      resolve(response?.deadlines || []);
    });
  });
}

async function loadThisPage() {
  const subtitle = document.getElementById('sp-subtitle');
  const scanBar = document.getElementById('sp-scan-bar');
  const content = document.getElementById('sp-content');

  subtitle.textContent = 'Scanning current page...';
  scanBar.classList.remove('hidden');
  content.innerHTML = '';

  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id) return renderPageDeadlines([]);

    let deadlines = await fetchFromBackground(tab.id);
    if (!deadlines.length) {
      await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['content.js'] });
      await new Promise((r) => setTimeout(r, 700));
      deadlines = await fetchFromBackground(tab.id);
    }
    await renderPageDeadlines(deadlines);
  } catch {
    await renderPageDeadlines([]);
  }
}

async function forceRescanActiveTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) return;
  await chrome.tabs.sendMessage(tab.id, { type: 'FORCE_DETECTION' }).catch(() => {});
}

function switchView(view) {
  state.activeView = view;

  const pageView = document.getElementById('sp-view-page');
  const trackerView = document.getElementById('sp-view-tracker');
  const tabs = document.querySelectorAll('#sp-mode-tabs .di-tab');

  tabs.forEach((tab) => {
    const active = tab.dataset.view === view;
    tab.classList.toggle('active', active);
    tab.setAttribute('aria-selected', active ? 'true' : 'false');
  });

  pageView.classList.toggle('active', view === 'page');
  trackerView.classList.toggle('active', view === 'tracker');

  const refreshBtn = document.getElementById('sp-refresh-btn');
  refreshBtn.style.display = view === 'page' ? 'inline-flex' : 'none';

  if (view === 'page') {
    loadThisPage();
  } else {
    renderTracker();
  }
}

function attachListeners() {
  document.getElementById('sp-refresh-btn').addEventListener('click', () => {
    forceRescanActiveTab().finally(() => loadThisPage());
  });

  document.getElementById('sp-mode-tabs').addEventListener('click', (event) => {
    const tab = event.target.closest('[data-view]');
    if (!tab) return;
    switchView(tab.dataset.view);
  });

  document.body.addEventListener('click', async (event) => {
    const saveBtn = event.target.closest('[data-save]');
    if (saveBtn) {
      const item = state.detectedById.get(saveBtn.dataset.save);
      if (!item) return;
      const ok = await saveDeadline(item);
      if (ok) {
        saveBtn.textContent = '✓ Saved';
        saveBtn.classList.remove('di-btn-primary');
        saveBtn.classList.add('di-btn-saved');
        saveBtn.disabled = true;
      }
      return;
    }

    const removeBtn = event.target.closest('[data-remove]');
    if (removeBtn) {
      await clearInAppAlert(removeBtn.dataset.remove);
      await removeDeadline(removeBtn.dataset.remove);
      renderTracker();
    }
  });

  document.body.addEventListener('change', async (event) => {
    const sel = event.target.closest('[data-reminder]');
    if (!sel) return;

    const id = sel.dataset.reminder;
    const date = sel.dataset.date;
    const val = sel.value;
    if (!val) {
      await clearInAppAlert(id);
      await cancelReminder(id);
    } else if (val === 'custom') {
      const answer = window.prompt('Remind how many days before the deadline?', '5');
      if (answer === null) {
        renderTracker();
        return;
      }
      const parsed = Number(answer);
      if (!Number.isInteger(parsed) || parsed < 0 || parsed > 365) {
        sel.value = '';
      } else {
        await clearInAppAlert(id);
        const ok = await setReminder(id, date, parsed);
        if (!ok) sel.value = '';
      }
    } else {
      await clearInAppAlert(id);
      const ok = await setReminder(id, date, Number(val));
      if (!ok) sel.value = '';
    }
    renderTracker();
  });

  chrome.runtime.onMessage.addListener((message) => {
    if (message.type === 'DEADLINES_DETECTED' && state.activeView === 'page') {
      renderPageDeadlines(message.deadlines || []);
    }
  });

  chrome.storage.onChanged.addListener((changes) => {
    if ((changes.di_deadlines || changes.di_in_app_alerts) && state.activeView === 'tracker') {
      renderTracker();
    }
  });
}

document.addEventListener('DOMContentLoaded', () => {
  attachListeners();
  switchView('page');
});
