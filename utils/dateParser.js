/**
 * dateParser.js
 * Parses date candidates from visible DOM text and infers start/end date ranges.
 */

'use strict';

const MONTHS = {
  jan: 0, january: 0,
  feb: 1, february: 1,
  mar: 2, march: 2,
  apr: 3, april: 3,
  may: 4,
  jun: 5, june: 5,
  jul: 6, july: 6,
  aug: 7, august: 7,
  sep: 8, sept: 8, september: 8,
  oct: 9, october: 9,
  nov: 10, november: 10,
  dec: 11, december: 11
};

const DATE_PATTERNS = [
  {
    regex: /\b(\d{4})[\/-](\d{1,2})[\/-](\d{1,2})\b/g,
    parse: (m) => createStrictDate(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
  },
  {
    regex: /\b(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})\b/g,
    parse: (m) => parseDayMonthYear(m)
  },
  {
    regex: /\b(\d{1,2})\.(\d{1,2})\.(\d{4})\b/g,
    parse: (m) => createStrictDate(Number(m[3]), Number(m[2]) - 1, Number(m[1]))
  },
  {
    regex: /\b(\d{1,2})(?:st|nd|rd|th)?\s+(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t|tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)(?:\s*,)?\s+(\d{4})\b/gi,
    parse: (m) => createStrictDate(Number(m[3]), MONTHS[m[2].toLowerCase()], Number(m[1]))
  },
  {
    regex: /\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t|tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+(\d{1,2})(?:st|nd|rd|th)?(?:\s*,)?\s+(\d{4})\b/gi,
    parse: (m) => createStrictDate(Number(m[3]), MONTHS[m[1].toLowerCase()], Number(m[2]))
  },
  {
    regex: /\b(\d{1,2})(?:st|nd|rd|th)?\s+(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t|tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\b/gi,
    parse: (m) => {
      const now = new Date();
      const candidate = createStrictDate(now.getFullYear(), MONTHS[m[2].toLowerCase()], Number(m[1]));
      if (!candidate) return null;
      if ((candidate.getTime() + 90 * 86400000) < now.getTime()) {
        candidate.setFullYear(candidate.getFullYear() + 1);
      }
      return candidate;
    }
  },
  {
    regex: /\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t|tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+(\d{4})\b/gi,
    parse: (m) => createStrictDate(Number(m[2]), MONTHS[m[1].toLowerCase()], 1),
    isMonthOnly: true
  }
];

const NOISE_WORDS = ['comment', 'copyright', 'breadcrumb', 'author', 'publish', 'posted', 'timestamp'];
const RANGE_CONNECTOR = /(\b(from|between|to|till|until|through|and|ongoing|up to|upto|throughout)\b|[-–—~→])/i;
const END_HINT = /\b(end|ends|ending|close|closing|last date|deadline|until|till|up to)\b/i;
const START_HINT = /\b(start|starts|starting|open|opening|from|begin|between)\b/i;
const START_LABEL = /\b(start(?:ing)?(?:\s+date)?|opening\s+date|application\s+start|registration\s+start|from)\b/i;
const END_LABEL = /\b(end(?:ing)?(?:\s+date)?|closing\s+date|last\s+date|deadline|application\s+end|registration\s+end|to|until|till)\b/i;
const CONTEXT_BLOCK_SELECTOR = 'p, li, td, th, tr, div, section, article';

function isValidDate(date) {
  return date instanceof Date && !Number.isNaN(date.getTime());
}

function createStrictDate(year, monthIndex, day) {
  const date = new Date(year, monthIndex, day);
  if (!isValidDate(date)) return null;
  if (date.getFullYear() !== year || date.getMonth() !== monthIndex || date.getDate() !== day) return null;
  return date;
}

function prefersMonthFirst() {
  const pageLang = (document.documentElement?.lang || '').toLowerCase();
  const navLang = (navigator.language || '').toLowerCase();
  return pageLang.startsWith('en-us') || navLang.startsWith('en-us');
}

function parseDayMonthYear(match) {
  const first = Number(match[1]);
  const second = Number(match[2]);
  const year = Number(match[3]);

  if (first > 12 && second > 12) return null;

  let day;
  let month;

  if (first > 12) {
    day = first;
    month = second;
  } else if (second > 12) {
    month = first;
    day = second;
  } else if (prefersMonthFirst()) {
    month = first;
    day = second;
  } else {
    day = first;
    month = second;
  }

  return createStrictDate(year, month - 1, day);
}

function isHiddenElement(el) {
  if (!el) return true;
  const style = window.getComputedStyle(el);
  return style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0;
}

function isNoiseNode(textNode) {
  let el = textNode.parentElement;
  while (el) {
    const tag = (el.tagName || '').toLowerCase();
    if (['script', 'style', 'noscript', 'footer', 'head'].includes(tag)) return true;

    if (tag === 'time' && (el.hasAttribute('pubdate') || el.getAttribute('itemprop') === 'datePublished')) {
      return true;
    }

    const cls = (el.className || '').toLowerCase();
    const id = (el.id || '').toLowerCase();
    if (NOISE_WORDS.some((word) => cls.includes(word) || id.includes(word))) {
      return true;
    }

    if (isHiddenElement(el)) return true;
    el = el.parentElement;
  }

  return false;
}

function collectVisibleTextNodes(root) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const text = (node.textContent || '').trim();
      if (!text || text.length < 4) return NodeFilter.FILTER_REJECT;
      if (isNoiseNode(node)) return NodeFilter.FILTER_REJECT;
      return NodeFilter.FILTER_ACCEPT;
    }
  });

  const nodes = [];
  let current;
  while ((current = walker.nextNode())) nodes.push(current);
  return nodes;
}

function buildCorpus(nodes) {
  let corpus = '';
  const offsets = [];

  for (const node of nodes) {
    const text = node.textContent;
    offsets.push({ start: corpus.length, end: corpus.length + text.length, node });
    corpus += `${text} `;
  }

  return { corpus, offsets };
}

function findSourceNode(offsets, index) {
  for (const entry of offsets) {
    if (index >= entry.start && index < entry.end) return entry.node;
  }
  return null;
}

function normalizeSpace(text) {
  return (text || '').replace(/\s+/g, ' ').trim();
}

function deriveLocalContext(sourceNode, fallbackSnippet, rawString) {
  if (!sourceNode || !sourceNode.parentElement) return fallbackSnippet;

  let el = sourceNode.parentElement;
  for (let i = 0; i < 5 && el; i += 1) {
    if (el.matches && el.matches(CONTEXT_BLOCK_SELECTOR)) {
      const text = normalizeSpace(el.innerText || el.textContent || '');
      if (text.length >= 25 && text.length <= 450 && (!rawString || text.includes(rawString))) {
        return text;
      }
    }
    el = el.parentElement;
  }

  return fallbackSnippet;
}

function collectRawCandidates(corpus) {
  const candidates = [];

  DATE_PATTERNS.forEach((pattern, patternIndex) => {
    pattern.regex.lastIndex = 0;
    let match;

    while ((match = pattern.regex.exec(corpus)) !== null) {
      const parsedDate = pattern.parse(match);
      if (!isValidDate(parsedDate)) continue;
      if (parsedDate.getFullYear() < 2020 || parsedDate.getFullYear() > 2100) continue;

      candidates.push({
        index: match.index,
        endIndex: match.index + match[0].length,
        rawString: match[0],
        parsedDate,
        isMonthOnly: Boolean(pattern.isMonthOnly),
        patternIndex,
        dateRole: 'point',
        rangeStartDate: null,
        rangeEndDate: null,
        explicitRole: null
      });
    }

    pattern.regex.lastIndex = 0;
  });

  candidates.sort((a, b) => a.index - b.index);
  return candidates;
}

function detectExplicitRole(corpus, candidate) {
  const beforeStart = Math.max(0, candidate.index - 90);
  const beforeText = corpus.slice(beforeStart, candidate.index);
  const afterText = corpus.slice(candidate.endIndex, Math.min(corpus.length, candidate.endIndex + 50));
  const localText = `${beforeText} ${afterText}`;

  const hasStart = START_LABEL.test(localText);
  const hasEnd = END_LABEL.test(localText);

  if (hasStart && !hasEnd) return 'start';
  if (hasEnd && !hasStart) return 'end';

  // Prefer text immediately before date when both are present
  if (START_LABEL.test(beforeText) && !END_LABEL.test(beforeText)) return 'start';
  if (END_LABEL.test(beforeText) && !START_LABEL.test(beforeText)) return 'end';

  return null;
}

function canPairRange(corpus, first, second) {
  if (!second) return false;

  const distance = second.index - first.endIndex;
  if (distance < 0 || distance > 220) return false;

  const between = corpus.slice(first.endIndex, second.index).trim();
  if (!RANGE_CONNECTOR.test(between)) return false;

  const localWindowStart = Math.max(0, first.index - 40);
  const localWindowEnd = Math.min(corpus.length, second.endIndex + 40);
  const windowText = corpus.slice(localWindowStart, localWindowEnd);

  if (END_HINT.test(windowText) || START_HINT.test(windowText)) {
    return second.parsedDate.getTime() >= first.parsedDate.getTime();
  }

  return second.parsedDate.getTime() >= first.parsedDate.getTime();
}

function assignRangeRoles(corpus, candidates) {
  const used = new Set();

  // First pass: assign explicit start/end hints around each date.
  for (let i = 0; i < candidates.length; i += 1) {
    candidates[i].explicitRole = detectExplicitRole(corpus, candidates[i]);
  }

  // Second pass: pair explicit start -> explicit end nearby.
  for (let i = 0; i < candidates.length; i += 1) {
    if (used.has(i)) continue;
    const current = candidates[i];
    if (current.explicitRole !== 'start') continue;

    let partnerIndex = -1;
    for (let j = i + 1; j < candidates.length; j += 1) {
      if (used.has(j)) continue;
      const candidate = candidates[j];
      if (candidate.explicitRole !== 'end') continue;
      if (candidate.index - current.endIndex > 260) break;
      if (candidate.parsedDate.getTime() < current.parsedDate.getTime()) continue;
      partnerIndex = j;
      break;
    }

    if (partnerIndex < 0) continue;

    const partner = candidates[partnerIndex];
    current.dateRole = 'start';
    current.rangeStartDate = current.parsedDate;
    current.rangeEndDate = partner.parsedDate;

    partner.dateRole = 'end';
    partner.rangeStartDate = current.parsedDate;
    partner.rangeEndDate = partner.parsedDate;

    used.add(i);
    used.add(partnerIndex);
  }

  // Third pass: generic connector-based pairing for unlabeled ranges.
  for (let i = 0; i < candidates.length; i += 1) {
    if (used.has(i)) continue;
    const current = candidates[i];

    let partnerIndex = -1;
    for (let j = i + 1; j < candidates.length; j += 1) {
      if (used.has(j)) continue;
      const next = candidates[j];
      if (canPairRange(corpus, current, next)) {
        partnerIndex = j;
        break;
      }
      if (next.index - current.endIndex > 220) break;
    }

    if (partnerIndex < 0) continue;

    const partner = candidates[partnerIndex];
    current.dateRole = 'start';
    current.rangeStartDate = current.parsedDate;
    current.rangeEndDate = partner.parsedDate;

    partner.dateRole = 'end';
    partner.rangeStartDate = current.parsedDate;
    partner.rangeEndDate = partner.parsedDate;

    used.add(i);
    used.add(partnerIndex);
  }

  // Final pass: explicit roles without partner stay as start/end tags.
  for (let i = 0; i < candidates.length; i += 1) {
    if (candidates[i].dateRole !== 'point') continue;
    if (candidates[i].explicitRole === 'start') candidates[i].dateRole = 'start';
    if (candidates[i].explicitRole === 'end') candidates[i].dateRole = 'end';
  }

  return candidates;
}

export function parseDatesFromPage() {
  if (!document.body) return [];

  const textNodes = collectVisibleTextNodes(document.body);
  if (!textNodes.length) return [];

  const { corpus, offsets } = buildCorpus(textNodes);
  const candidates = assignRangeRoles(corpus, collectRawCandidates(corpus));

  const results = [];
  const seen = new Set();

  for (const candidate of candidates) {
    const dedupeKey = `${candidate.rawString}|${candidate.parsedDate.getTime()}|${candidate.index}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    const contextStart = Math.max(0, candidate.index - 200);
    const contextEnd = Math.min(corpus.length, candidate.endIndex + 200);
    const fallbackSnippet = corpus.slice(contextStart, contextEnd).replace(/\s+/g, ' ').trim();
    const sourceNode = findSourceNode(offsets, candidate.index);
    const contextSnippet = deriveLocalContext(sourceNode, fallbackSnippet, candidate.rawString);

    results.push({
      rawString: candidate.rawString,
      parsedDate: candidate.parsedDate,
      contextSnippet,
      sourceNode,
      isMonthOnly: candidate.isMonthOnly,
      dateRole: candidate.dateRole,
      rangeStartDate: candidate.rangeStartDate,
      rangeEndDate: candidate.rangeEndDate
    });
  }

  return results;
}
