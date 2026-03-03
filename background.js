/**
 * background.js
 * Service worker for side panel behavior, badge updates, and reminder notifications.
 */

'use strict';

import { getDeadlines, setInAppAlert, getInAppAlerts } from './utils/storageManager.js';

const tabDeadlines = new Map();
let inAppAlertCount = 0;

getInAppAlerts().then((alerts) => {
  inAppAlertCount = Object.keys(alerts).length;
  if (inAppAlertCount > 0) {
    chrome.action.setBadgeText({ text: String(inAppAlertCount) });
    chrome.action.setBadgeBackgroundColor({ color: '#ef4444' });
  }
});

chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === 'DEADLINES_DETECTED') {
    const tabId = sender.tab?.id;
    if (typeof tabId === 'number') {
      tabDeadlines.set(tabId, message.deadlines || []);
      updateBadge(tabId, (message.deadlines || []).length);
    }
    sendResponse({ ok: true });
    return true;
  }

  if (message.type === 'GET_PAGE_DEADLINES') {
    const tabId = message.tabId;
    sendResponse({ deadlines: tabDeadlines.get(tabId) || [] });
    return true;
  }

  if (message.type === 'OPEN_SIDE_PANEL') {
    const tabId = message.tabId ?? sender.tab?.id;
    if (typeof tabId === 'number') {
      chrome.sidePanel.open({ tabId }).catch(() => {});
    }
    sendResponse({ ok: true });
    return true;
  }

  return false;
});

function updateBadge(tabId, count) {
  if (inAppAlertCount > 0) {
    chrome.action.setBadgeText({ text: String(inAppAlertCount) });
    chrome.action.setBadgeBackgroundColor({ color: '#ef4444' });
    return;
  }

  if (count > 0) {
    chrome.action.setBadgeText({ tabId, text: String(count) });
    chrome.action.setBadgeBackgroundColor({ tabId, color: '#2563eb' });
    return;
  }

  chrome.action.setBadgeText({ tabId, text: '' });
}

chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (changeInfo.status !== 'loading') return;

  tabDeadlines.delete(tabId);
  chrome.action.setBadgeText({ tabId, text: '' });
});

chrome.tabs.onRemoved.addListener((tabId) => {
  tabDeadlines.delete(tabId);
});

function buildReminderMessage(deadline, daysBefore) {
  const event = deadline.eventHint || 'A deadline';
  if (!Number.isInteger(daysBefore) || daysBefore < 0) {
    return `${event} is coming up soon.`;
  }
  if (daysBefore === 0) return `${event} is due today.`;
  if (daysBefore === 1) return `${event} is due tomorrow.`;
  return `${event} is due in ${daysBefore} days.`;
}

function showNotification(deadlineId, title, message) {
  chrome.notifications.create(`di_alert_${deadlineId}`, {
    type: 'basic',
    iconUrl: 'icons/icon128.png',
    title,
    message,
    priority: 2
  }, () => void chrome.runtime.lastError);
}

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (!alarm.name.startsWith('di_reminder_')) return;

  const deadlineId = alarm.name.replace('di_reminder_', '');
  const deadlines = await getDeadlines();
  const deadline = deadlines.find((item) => item.id === deadlineId);
  if (!deadline) return;

  const reminderDays = Number(deadline.reminder);
  const title = deadline.typeLabel || deadline.processStage || 'Deadline Reminder';
  const message = buildReminderMessage(deadline, reminderDays);

  const alerts = await setInAppAlert(deadlineId, {
    title,
    message
  });

  showNotification(deadlineId, title, message);

  inAppAlertCount = Object.keys(alerts).length;
  chrome.action.setBadgeText({ text: inAppAlertCount > 0 ? String(inAppAlertCount) : '' });
  if (inAppAlertCount > 0) chrome.action.setBadgeBackgroundColor({ color: '#ef4444' });
});

chrome.notifications.onClicked.addListener(async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab?.id) {
    chrome.sidePanel.open({ tabId: tab.id }).catch(() => {});
  }
});

chrome.storage.onChanged.addListener(async (changes) => {
  if (!changes.di_in_app_alerts) return;
  const alerts = await getInAppAlerts();
  inAppAlertCount = Object.keys(alerts).length;
  chrome.action.setBadgeText({ text: inAppAlertCount > 0 ? String(inAppAlertCount) : '' });
  if (inAppAlertCount > 0) chrome.action.setBadgeBackgroundColor({ color: '#ef4444' });
});
