/**
 * classifier.js
 * Classifies detected dates into upcoming/today/ongoing/past with countdown and date role tags.
 */

'use strict';

function stripTime(date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function daysBetween(a, b) {
  const MS_PER_DAY = 86400000;
  return Math.round((b.getTime() - a.getTime()) / MS_PER_DAY);
}

function toTypeLabel(type) {
  const labels = {
    application_deadline: 'Application Deadline',
    exam_date: 'Exam Date',
    result_date: 'Result Date',
    registration_window: 'Registration Window',
    general_deadline: 'Deadline'
  };
  return labels[type] || 'Deadline';
}

export function classifyDate(parsedDate, contextResult, options = {}) {
  const today = stripTime(new Date());

  const rangeStart = options.startDate ? stripTime(options.startDate) : stripTime(parsedDate);
  const rangeEnd = options.endDate ? stripTime(options.endDate) : null;
  const dateRole = options.dateRole || 'point';

  const startDate = rangeStart;
  const endDate = rangeEnd || stripTime(parsedDate);

  const isTentative = Boolean(contextResult?.isTentative);
  const type = contextResult?.type || 'general_deadline';

  let status = 'upcoming';
  let tag = null;
  let countdownDays = 0;
  let countdownLabel = 'Soon';

  if (rangeEnd && today >= startDate && today <= rangeEnd) {
    status = 'ongoing';
    countdownDays = daysBetween(today, rangeEnd);
    if (today.getTime() === startDate.getTime()) {
      tag = isTentative ? 'Tentative' : 'Today';
      countdownLabel = rangeEnd.getTime() === startDate.getTime()
        ? 'Today!'
        : `Starts today, ${countdownDays} day${countdownDays === 1 ? '' : 's'} left`;
    } else {
      tag = isTentative ? 'Tentative' : 'Ongoing';
      countdownLabel = countdownDays === 0 ? 'Ends today' : `${countdownDays} day${countdownDays === 1 ? '' : 's'} left`;
    }
  } else if (today < startDate) {
    status = 'upcoming';
    countdownDays = daysBetween(today, startDate);
    tag = isTentative ? 'Tentative' : null;
    countdownLabel = countdownDays === 0 ? 'Today!' : `${countdownDays} day${countdownDays === 1 ? '' : 's'} left`;
  } else if (today.getTime() === startDate.getTime()) {
    status = 'today';
    countdownDays = 0;
    tag = isTentative ? 'Tentative' : 'Today';
    countdownLabel = 'Today!';
  } else {
    status = 'past';
    const agoRef = rangeEnd || startDate;
    countdownDays = -Math.abs(daysBetween(agoRef, today));
    tag = 'Past';
    const ago = Math.abs(daysBetween(agoRef, today));
    countdownLabel = `${ago} day${ago === 1 ? '' : 's'} ago`;
  }

  return {
    id: `di_${type}_${startDate.getTime()}_${Math.random().toString(36).slice(2, 8)}`,
    status,
    tag,
    countdown_days: countdownDays,
    countdownLabel,
    typeLabel: toTypeLabel(type),
    isTentative,
    dateRole,
    startDate: startDate.toISOString(),
    endDate: rangeEnd ? rangeEnd.toISOString() : null,
    hasDateRange: Boolean(rangeEnd)
  };
}
