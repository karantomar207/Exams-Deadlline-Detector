/**
 * contextDetector.js
 * Classifies surrounding text for deadline relevance, type, stage, and readability metadata.
 */

'use strict';

const KEYWORD_SETS = {
  application_deadline: {
    score: 4,
    terms: [
      'last date', 'apply before', 'apply by', 'closing date', 'close date',
      'closes on', 'deadline', 'registration ends', 'registration closes',
      'submit by', 'submission deadline', 'application closes', 'last day to apply',
      'final date', 'last date to apply', 'application deadline',
      'last date of application', 'last date to register', 'registration deadline'
    ]
  },
  exam_date: {
    score: 3,
    terms: [
      'exam date', 'examination date', 'test date', 'written exam', 'written test',
      'interview date', 'exam on', 'examination on', 'test on', 'online exam',
      'scheduled exam'
    ]
  },
  result_date: {
    score: 3,
    terms: [
      'result date', 'result declaration', 'result announced', 'results on',
      'merit list', 'selection list', 'scorecard', 'result will be'
    ]
  },
  registration_window: {
    score: 3,
    terms: ['registration open', 'registration starts', 'registration from', 'register between', 'open until']
  },
  general_deadline: {
    score: 2,
    terms: [
      'due date', 'due by', 'must be received', 'not later than', 'no later than',
      'before', 'until', 'up to', 'on or before', 'important date', 'key date', 'schedule'
    ]
  }
};

const TENTATIVE_TERMS = [
  'tentative', 'expected', 'likely', 'approximate', 'approx',
  'subject to change', 'to be announced', 'tba', 'tbd', 'to be confirmed',
  'may vary', 'provisional'
];

const NOISE_TERMS = [
  'published', 'posted', 'updated', 'written by', 'author', 'copyright',
  'created', 'modified', 'date published', 'last modified', 'last updated',
  'blog', 'article', 'news', 'released on', 'posted on', 'comments'
];

const RANGE_TERMS = ['from', 'between', 'to', 'till', 'until', 'through', 'ongoing', '-', '–', '—'];
const GENERIC_EVENT_HINTS = new Set([
  'event', 'events', 'important date', 'important dates', 'dates', 'schedule',
  'details', 'announcement', 'notifications', 'notice', 'updates', 'timeline'
]);
const KEY_PHRASE_STOPWORDS = new Set(['before', 'until', 'to', 'by', 'from', 'and', 'up to']);
const SUMMARY_NOISE_TERMS = [
  'login', 'sign up', 'study abroad', 'online', 'home', 'menu', 'categories',
  'engineering', 'medical', 'design', 'counseling', 'counselling', 'shiksha'
];

const PROCESS_RULES = [
  { label: 'Application Open', order: 10, category: 'Application', terms: ['application open', 'applications open', 'registration open', 'opening date'] },
  { label: 'Registration', order: 20, category: 'Application', terms: ['registration', 'apply', 'application form', 'apply online'] },
  { label: 'Admit Card', order: 30, category: 'Examination', terms: ['admit card', 'hall ticket', 'call letter'] },
  { label: 'Exam', order: 40, category: 'Examination', terms: ['exam', 'test', 'written exam', 'interview'] },
  { label: 'Answer Key', order: 50, category: 'Examination', terms: ['answer key', 'provisional answer', 'response sheet', 'objection'] },
  { label: 'Result', order: 60, category: 'Result', terms: ['result', 'merit list', 'scorecard', 'selection list'] },
  { label: 'Counselling', order: 70, category: 'Counselling', terms: ['counselling', 'counseling', 'seat allotment'] },
  { label: 'Document Verification', order: 80, category: 'Post-Result', terms: ['document verification', 'dv round', 'verification'] }
];

export const RELEVANCE_THRESHOLD = 3;

function lower(text) {
  return (text || '').toLowerCase();
}

function normalizeSpace(text) {
  return (text || '').replace(/\s+/g, ' ').trim();
}

function containsAny(text, terms) {
  const t = lower(text);
  return terms.find((term) => t.includes(term));
}

function collectMatchedTerms(contextSnippet) {
  const matches = [];
  for (const config of Object.values(KEYWORD_SETS)) {
    for (const term of config.terms) {
      if (lower(contextSnippet).includes(term)) matches.push(term);
    }
  }
  if (containsAny(contextSnippet, TENTATIVE_TERMS)) matches.push('tentative');

  return [...new Set(matches)]
    .filter((term) => term.length >= 5 && !KEY_PHRASE_STOPWORDS.has(term))
    .slice(0, 3);
}

function scoreContext(contextSnippet) {
  let score = 0;
  let type = null;

  if (containsAny(contextSnippet, NOISE_TERMS)) score -= 4;

  for (const [candidateType, config] of Object.entries(KEYWORD_SETS)) {
    const match = containsAny(contextSnippet, config.terms);
    if (!match) continue;

    score += config.score;
    if (!type || config.score > KEYWORD_SETS[type].score) type = candidateType;
  }

  if (containsAny(contextSnippet, RANGE_TERMS)) score += 1;

  return { score, type };
}

function isGenericHint(text) {
  const normalized = lower(normalizeSpace(text)).replace(/[\-_:|]+/g, ' ').trim();
  if (!normalized) return true;
  if (GENERIC_EVENT_HINTS.has(normalized)) return true;
  if (normalized.length <= 5) return true;
  return /^(event|events|dates?)\b/.test(normalized);
}

function detectProcess(contextSnippet, detectedType) {
  const context = lower(contextSnippet);
  for (const rule of PROCESS_RULES) {
    if (rule.terms.some((term) => context.includes(term))) {
      return { processStage: rule.label, processOrder: rule.order, eventCategory: rule.category };
    }
  }

  const fallback = {
    application_deadline: { processStage: 'Application Deadline', processOrder: 25, eventCategory: 'Application' },
    registration_window: { processStage: 'Registration', processOrder: 20, eventCategory: 'Application' },
    exam_date: { processStage: 'Exam', processOrder: 40, eventCategory: 'Examination' },
    result_date: { processStage: 'Result', processOrder: 60, eventCategory: 'Result' },
    general_deadline: { processStage: 'Important Date', processOrder: 99, eventCategory: 'General' }
  };

  return fallback[detectedType] || fallback.general_deadline;
}

function inferEventHintFromContext(contextSnippet, detectedType) {
  const compact = normalizeSpace(contextSnippet);

  const titleLike = compact.match(/\b([A-Z][a-zA-Z0-9\-\s]{5,80})(?:\s+(?:deadline|date|exam|result|registration|apply|closes|ends))\b/);
  if (titleLike && !isGenericHint(titleLike[1])) return titleLike[1].trim();

  const properNoun = compact.match(/\b([A-Z]{2,}(?:\s+[A-Z][a-zA-Z0-9&\-]{2,}){0,5})\b/);
  if (properNoun && !isGenericHint(properNoun[1])) return properNoun[1].trim();

  const fallback = {
    application_deadline: 'Application Timeline',
    exam_date: 'Exam Timeline',
    result_date: 'Result Timeline',
    registration_window: 'Registration Timeline',
    general_deadline: 'Important Deadline'
  };

  return fallback[detectedType] || 'Important Deadline';
}

function extractEventHint(sourceNode, contextSnippet, detectedType) {
  if (sourceNode) {
    let el = sourceNode.parentElement;
    for (let i = 0; i < 6 && el; i += 1) {
      const heading = el.querySelector('h1, h2, h3, h4, h5, h6, strong, b, [class*="title"], [class*="heading"]');
      if (heading) {
        const text = normalizeSpace(heading.textContent);
        if (text.length >= 4 && text.length <= 120 && !isGenericHint(text)) return text;
      }
      el = el.parentElement;
    }
  }

  return inferEventHintFromContext(contextSnippet, detectedType);
}

function summarizeContext(contextSnippet, matchedTerms) {
  const compact = normalizeSpace(contextSnippet);
  const slices = compact
    .split(/(?<=[.!?;])\s+/)
    .map((item) => item.trim())
    .filter(Boolean);

  const scored = slices
    .map((item) => {
      const s = lower(item);
      let score = 0;
      for (const term of matchedTerms) {
        if (s.includes(term)) score += 2;
      }
      if (/\b\d{1,2}[\/-]\d{1,2}[\/-]\d{2,4}\b/.test(item) || /\b\d{4}-\d{1,2}-\d{1,2}\b/.test(item)) score += 1;
      if (/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)\w*\b/i.test(item)) score += 1;
      return { item, score };
    })
    .sort((a, b) => b.score - a.score);

  const best = scored[0]?.item || compact;
  return best.length > 150 ? `${best.slice(0, 147)}...` : best;
}

function isLowQualitySummary(summary) {
  const text = lower(summary);
  if (!text || text.length < 20) return true;
  const noiseHits = SUMMARY_NOISE_TERMS.filter((term) => text.includes(term)).length;
  const alphaWords = text.split(/\s+/).filter((w) => /[a-z]/.test(w)).length || 1;
  return noiseHits >= 3 || (noiseHits >= 2 && alphaWords > 18);
}

function buildFallbackSummary(processInfo, isTentative, matchedTerms) {
  const stage = processInfo?.processStage || 'Important Date';
  const cat = processInfo?.eventCategory || 'General';
  const tentativeTxt = isTentative ? ' (Tentative)' : '';
  const points = (matchedTerms || []).slice(0, 2).join(' and ');
  if (points) {
    return `${stage}${tentativeTxt} in ${cat}. Key focus: ${points}.`;
  }
  return `${stage}${tentativeTxt} in ${cat}.`;
}

export function detectContext(contextSnippet, sourceNode) {
  const { score, type } = scoreContext(contextSnippet);
  if (score < RELEVANCE_THRESHOLD) return null;

  const detectedType = type || 'general_deadline';
  const matchedTerms = collectMatchedTerms(contextSnippet);
  const processInfo = detectProcess(contextSnippet, detectedType);

  return {
    type: detectedType,
    isTentative: Boolean(containsAny(contextSnippet, TENTATIVE_TERMS)),
    relevanceScore: score,
    eventHint: extractEventHint(sourceNode, contextSnippet, detectedType),
    keyPhrases: matchedTerms,
    contextSummary: (() => {
      const summary = summarizeContext(contextSnippet, matchedTerms);
      if (!isLowQualitySummary(summary)) return summary;
      return buildFallbackSummary(processInfo, Boolean(containsAny(contextSnippet, TENTATIVE_TERMS)), matchedTerms);
    })(),
    processStage: processInfo.processStage,
    processOrder: processInfo.processOrder,
    eventCategory: processInfo.eventCategory
  };
}
