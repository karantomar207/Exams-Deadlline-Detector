/**
 * popup.js
 * Personal tracker: saved, upcoming, and past deadlines.
 */

'use strict';

import {
  getDeadlines,
  removeDeadline,
  setReminder,
  cancelReminder,
  clearInAppAlert
} from './utils/storageManager.js';

import { classifyDate } from './utils/classifier.js';

function formatDate(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleDateString('en-US', { day: 'numeric', month: 'short', year: 'numeric' });
}

function getDomain(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

function escapeHtml(text) {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function processOrder(deadline) {
  return typeof deadline.processOrder === 'number' ? deadline.processOrder : 99;
}

function countdownClass(tag, status) {
  if (tag === 'Today') return 'today';
  if (tag === 'Ongoing') return 'ongoing';
  if (tag === 'Tentative') return 'tentative';
  if (status === 'past') return 'past';
  return 'upcoming';
}

function countdownIcon(tag, status) {
  if (tag === 'Today') return '🔥';
  if (tag === 'Ongoing') return '🟢';
  if (tag === 'Tentative') return '🟡';
  if (status === 'past') return '🕰';
  return '⏳';
}

function recalcClassification(deadline) {
  const parsedDate = new Date(deadline.parsedDate || deadline.startDate);
  const startDate = deadline.startDate ? new Date(deadline.startDate) : parsedDate;
  const endDate = deadline.endDate ? new Date(deadline.endDate) : null;

  const recalculated = classifyDate(parsedDate, {
    type: deadline.type,
    isTentative: deadline.isTentative
  }, { startDate, endDate, dateRole: deadline.dateRole || (endDate ? 'start' : 'point') });

  return {
    ...deadline,
    status: recalculated.status,
    tag: recalculated.tag,
    countdown_days: recalculated.countdown_days,
    countdownLabel: recalculated.countdownLabel,
    dateRole: deadline.dateRole || recalculated.dateRole,
    startDate: deadline.startDate || recalculated.startDate,
    endDate: deadline.endDate || recalculated.endDate,
    hasDateRange: typeof deadline.hasDateRange === 'boolean' ? deadline.hasDateRange : recalculated.hasDateRange,
    eventCategory: deadline.eventCategory || 'General',
    processStage: deadline.processStage || 'Important Date',
    processOrder: typeof deadline.processOrder === 'number' ? deadline.processOrder : 99
  };
}

function renderCard(deadline, withReminder = true) {
  const card = document.createElement('div');
  card.className = 'di-card';
  card.dataset.id = deadline.id;

  const tag = deadline.tag || (deadline.status === 'upcoming' ? 'Upcoming' : 'Past');
  const cClass = countdownClass(tag, deadline.status);
  const cIcon = countdownIcon(tag, deadline.status);

  const mainDate = deadline.startDate || deadline.parsedDate;
  const reminderDate = deadline.reminderBaseDate || deadline.endDate || mainDate;
  const eventType = deadline.processStage || deadline.typeLabel || 'Important Date';

  card.innerHTML = `
    <div class="di-card-header">
      <span class="di-card-type">${escapeHtml(eventType)}</span>
      <button class="di-card-remove" data-remove="${deadline.id}" title="Remove">×</button>
    </div>
    <div class="di-card-name">${escapeHtml(deadline.eventHint || 'Detected Deadline')}</div>
    <div class="di-card-meta">
      <div class="di-card-date">📅 ${formatDate(mainDate)}</div>
      <div class="di-countdown ${cClass}">${cIcon} ${escapeHtml(deadline.countdownLabel || '')}</div>
    </div>
    ${deadline.hasDateRange ? `<div class="di-card-source">🏷 Start/End Dates</div>` : ''}
    ${deadline.hasDateRange ? `<div class="di-card-source">🟦 Start: ${formatDate(deadline.startDate)} | 🟥 End: ${formatDate(deadline.endDate)}</div>` : ''}
    ${(deadline.contextSummary || deadline.contextSnippet) ? `<div class="di-card-source">🧠 ${escapeHtml(deadline.contextSummary || '')}</div>` : ''}
    ${deadline.pageUrl ? `<div class="di-card-source">🔗 ${getDomain(deadline.pageUrl)}</div>` : ''}
    ${withReminder && deadline.status !== 'past' ? `
      <div class="di-card-footer">
        <div class="di-reminder-wrap">
          <span class="di-reminder-label">🔔 Reminder</span>
          <select class="di-reminder-select" data-reminder="${deadline.id}" data-date="${reminderDate}">
            <option value="">Off</option>
            <option value="1" ${deadline.reminder === 1 ? 'selected' : ''}>1 day before</option>
            <option value="3" ${deadline.reminder === 3 ? 'selected' : ''}>3 days before</option>
            <option value="7" ${deadline.reminder === 7 ? 'selected' : ''}>1 week before</option>
            <option value="custom">Custom...</option>
          </select>
        </div>
        ${deadline.pageUrl ? `<a class="di-btn di-btn-secondary di-btn-sm" target="_blank" href="${deadline.pageUrl}">↗</a>` : '<span></span>'}
      </div>
    ` : ''}
  `;

  return card;
}

function renderPanel(panel, data, emptyTitle, emptyText, withReminder = true) {
  panel.innerHTML = '';

  if (!data.length) {
    panel.innerHTML = `
      <div class="di-empty">
        <div class="di-empty-icon">📭</div>
        <div class="di-empty-title">${emptyTitle}</div>
        <div class="di-empty-desc">${emptyText}</div>
      </div>
    `;
    return;
  }

  data.forEach((deadline) => panel.appendChild(renderCard(deadline, withReminder)));
}

function setupTabs() {
  const tabs = document.querySelectorAll('.di-tab');
  const panels = document.querySelectorAll('.di-panel');

  tabs.forEach((tab) => {
    tab.addEventListener('click', () => {
      tabs.forEach((item) => {
        item.classList.remove('active');
        item.setAttribute('aria-selected', 'false');
      });
      panels.forEach((panel) => panel.classList.remove('active'));

      tab.classList.add('active');
      tab.setAttribute('aria-selected', 'true');
      document.getElementById(`panel-${tab.dataset.tab}`).classList.add('active');
    });
  });
}

async function handleReminderChange(select) {
  const id = select.dataset.reminder;
  const date = select.dataset.date;

  if (select.value === '') {
    await cancelReminder(id);
    return;
  }

  let daysBefore = Number(select.value);
  if (select.value === 'custom') {
    const answer = window.prompt('Remind how many days before the deadline?', '5');
    if (answer === null) {
      return;
    }
    const parsed = Number(answer);
    if (!Number.isInteger(parsed) || parsed < 0 || parsed > 365) {
      select.value = '';
      return;
    }
    daysBefore = parsed;
  }

  await clearInAppAlert(id);
  const ok = await setReminder(id, date, daysBefore);
  if (!ok) {
    select.value = '';
  }
}

async function renderAll() {
  const raw = await getDeadlines();
  const all = raw.map(recalcClassification);

  const upcoming = all
    .filter((item) => item.status !== 'past')
    .sort((a, b) => {
      const byStage = processOrder(a) - processOrder(b);
      if (byStage !== 0) return byStage;
      return a.countdown_days - b.countdown_days;
    });

  const past = all
    .filter((item) => item.status === 'past')
    .sort((a, b) => b.countdown_days - a.countdown_days);

  document.getElementById('count-saved').textContent = String(all.length);
  document.getElementById('count-upcoming').textContent = String(upcoming.length);
  document.getElementById('count-past').textContent = String(past.length);
  const ovSaved = document.getElementById('ov-saved');
  const ovUpcoming = document.getElementById('ov-upcoming');
  const ovPast = document.getElementById('ov-past');
  if (ovSaved) ovSaved.textContent = String(all.length);
  if (ovUpcoming) ovUpcoming.textContent = String(upcoming.length);
  if (ovPast) ovPast.textContent = String(past.length);

  renderPanel(
    document.getElementById('panel-saved'),
    [...all].sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0)),
    'No saved deadlines',
    'Save deadlines from any scanned page to track them here.'
  );

  renderPanel(
    document.getElementById('panel-upcoming'),
    upcoming,
    'No upcoming deadlines',
    'Upcoming deadlines will appear here.'
  );

  renderPanel(
    document.getElementById('panel-past'),
    past,
    'No past deadlines',
    'Past deadlines will remain available for reference.',
    false
  );
}

function attachGlobalListeners() {
  document.body.addEventListener('click', async (event) => {
    const removeBtn = event.target.closest('[data-remove]');
    if (!removeBtn) return;

    await removeDeadline(removeBtn.dataset.remove);
    await renderAll();
  });

  document.body.addEventListener('change', async (event) => {
    const reminderSelect = event.target.closest('[data-reminder]');
    if (!reminderSelect) return;

    await handleReminderChange(reminderSelect);
    await renderAll();
  });

  chrome.storage.onChanged.addListener((changes) => {
    if (changes.di_deadlines) {
      renderAll();
    }
  });
}

document.addEventListener('DOMContentLoaded', async () => {
  setupTabs();
  attachGlobalListeners();
  await renderAll();
});
