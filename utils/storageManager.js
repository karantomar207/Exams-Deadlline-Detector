/**
 * storageManager.js
 * Storage/cache/reminder helpers over chrome.storage.local and chrome.alarms.
 */

'use strict';

const STORAGE_KEYS = {
  DEADLINES: 'di_deadlines',
  CACHE: 'di_page_cache',
  IN_APP_ALERTS: 'di_in_app_alerts'
};

function normalizeForKey(value) {
  return String(value || '').toLowerCase().replace(/\s+/g, ' ').trim();
}

function semanticKey(deadline) {
  const start = deadline.startDate || deadline.parsedDate || '';
  const end = deadline.endDate || '';
  return [
    normalizeForKey(deadline.type),
    String(start).slice(0, 10),
    String(end).slice(0, 10),
    normalizeForKey(deadline.processStage),
    normalizeForKey(deadline.pageUrl)
  ].join('|');
}

export async function getDeadlines() {
  return new Promise((resolve) => {
    chrome.storage.local.get([STORAGE_KEYS.DEADLINES], (result) => {
      const raw = result[STORAGE_KEYS.DEADLINES] || [];
      const byKey = new Map();

      for (const item of raw) {
        const key = semanticKey(item);
        const existing = byKey.get(key);
        if (!existing) {
          byKey.set(key, item);
          continue;
        }

        const existingScore = (existing.reminder ? 2 : 0) + (existing.savedAt || 0);
        const currentScore = (item.reminder ? 2 : 0) + (item.savedAt || 0);
        if (currentScore > existingScore) {
          byKey.set(key, item);
        }
      }

      const deduped = Array.from(byKey.values());
      if (deduped.length !== raw.length) {
        chrome.storage.local.set({ [STORAGE_KEYS.DEADLINES]: deduped }, () => resolve(deduped));
        return;
      }

      resolve(deduped);
    });
  });
}

export async function saveDeadline(deadline) {
  const deadlines = await getDeadlines();
  const incomingKey = semanticKey(deadline);
  if (deadlines.some((item) => item.id === deadline.id || semanticKey(item) === incomingKey)) return false;

  deadlines.push({
    ...deadline,
    savedAt: Date.now(),
    reminder: deadline.reminder ?? null
  });

  await new Promise((resolve) => {
    chrome.storage.local.set({ [STORAGE_KEYS.DEADLINES]: deadlines }, resolve);
  });

  return true;
}

export async function removeDeadline(id) {
  const deadlines = await getDeadlines();
  const filtered = deadlines.filter((item) => item.id !== id);
  await clearReminder(id);
  await clearInAppAlert(id);

  return new Promise((resolve) => {
    chrome.storage.local.set({ [STORAGE_KEYS.DEADLINES]: filtered }, resolve);
  });
}

export async function updateDeadline(id, updates) {
  const deadlines = await getDeadlines();
  const index = deadlines.findIndex((item) => item.id === id);
  if (index < 0) return false;

  deadlines[index] = { ...deadlines[index], ...updates };

  await new Promise((resolve) => {
    chrome.storage.local.set({ [STORAGE_KEYS.DEADLINES]: deadlines }, resolve);
  });

  return true;
}

export async function setReminder(id, deadlineDateISO, daysBefore) {
  const fireAt = new Date(deadlineDateISO);
  if (Number.isNaN(fireAt.getTime())) return false;

  fireAt.setDate(fireAt.getDate() - Number(daysBefore));
  fireAt.setHours(9, 0, 0, 0);

  if (fireAt.getTime() <= Date.now()) return false;

  chrome.alarms.create(`di_reminder_${id}`, { when: fireAt.getTime() });
  await updateDeadline(id, { reminder: Number(daysBefore) });
  return true;
}

export function clearReminder(id) {
  return new Promise((resolve) => {
    chrome.alarms.clear(`di_reminder_${id}`, () => resolve());
  });
}

export async function cancelReminder(id) {
  await clearReminder(id);
  await updateDeadline(id, { reminder: null });
  await clearInAppAlert(id);
}

export async function getInAppAlerts() {
  return new Promise((resolve) => {
    chrome.storage.local.get([STORAGE_KEYS.IN_APP_ALERTS], (result) => {
      resolve(result[STORAGE_KEYS.IN_APP_ALERTS] || {});
    });
  });
}

export async function setInAppAlert(id, payload = {}) {
  const alerts = await getInAppAlerts();
  alerts[id] = {
    ...payload,
    triggeredAt: Date.now()
  };

  await new Promise((resolve) => {
    chrome.storage.local.set({ [STORAGE_KEYS.IN_APP_ALERTS]: alerts }, resolve);
  });

  return alerts;
}

export async function clearInAppAlert(id) {
  const alerts = await getInAppAlerts();
  if (!alerts[id]) return;
  delete alerts[id];
  await new Promise((resolve) => {
    chrome.storage.local.set({ [STORAGE_KEYS.IN_APP_ALERTS]: alerts }, resolve);
  });
}

export async function clearAllInAppAlerts() {
  await new Promise((resolve) => {
    chrome.storage.local.set({ [STORAGE_KEYS.IN_APP_ALERTS]: {} }, resolve);
  });
}

export async function getCachedDetections(url) {
  return new Promise((resolve) => {
    chrome.storage.local.get([STORAGE_KEYS.CACHE], (result) => {
      const cache = result[STORAGE_KEYS.CACHE] || {};
      const entry = cache[url];
      if (!entry) {
        resolve(null);
        return;
      }

      const ttl = 30 * 60 * 1000;
      if (Date.now() - entry.timestamp > ttl) {
        delete cache[url];
        chrome.storage.local.set({ [STORAGE_KEYS.CACHE]: cache }, () => resolve(null));
        return;
      }

      resolve(entry.data || null);
    });
  });
}

export function setCachedDetections(url, data) {
  return new Promise((resolve) => {
    chrome.storage.local.get([STORAGE_KEYS.CACHE], (result) => {
      const cache = result[STORAGE_KEYS.CACHE] || {};
      const keys = Object.keys(cache);
      if (keys.length >= 50) {
        const oldestKey = keys.reduce((oldest, current) => {
          if (!oldest) return current;
          return cache[current].timestamp < cache[oldest].timestamp ? current : oldest;
        }, null);
        if (oldestKey) delete cache[oldestKey];
      }

      cache[url] = {
        data,
        timestamp: Date.now()
      };

      chrome.storage.local.set({ [STORAGE_KEYS.CACHE]: cache }, resolve);
    });
  });
}
