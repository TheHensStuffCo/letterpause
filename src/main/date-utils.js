'use strict';

const MONTH_NAMES = Object.freeze([
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'
]);
const MONTH_LOOKUP = Object.freeze({
  jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4,
  may: 5, jun: 6, june: 6, jul: 7, july: 7, aug: 8, august: 8,
  sep: 9, sept: 9, september: 9, oct: 10, october: 10, nov: 11, november: 11,
  dec: 12, december: 12
});
const WEEKDAY_NAMES = Object.freeze([
  'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'
]);
const NUMBER_WORDS = Object.freeze({
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9,
  ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15,
  sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30,
  forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90
});
const MONTH_RE_SOURCE = '(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)';
const NUM_WORD_SOURCE = '(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)';

function normalizeText(text) {
  return String(text || '').replace(/\s+/g, ' ').trim();
}

function pad2(value) {
  return String(value).padStart(2, '0');
}

function toIso(year, month, day) {
  return String(year).padStart(4, '0') + '-' + pad2(month) + '-' + pad2(day);
}

function daysInMonth(year, month) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function isValidDate(year, month, day) {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return false;
  if (year < 1900 || year > 2199) return false;
  if (month < 1 || month > 12) return false;
  return day >= 1 && day <= daysInMonth(year, month);
}

function parseIsoDate(value) {
  if (typeof value !== 'string') return null;
  const match = value.trim().match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (!isValidDate(year, month, day)) return null;
  return { year: year, month: month, day: day };
}

function localDateIso(date) {
  return toIso(date.getFullYear(), date.getMonth() + 1, date.getDate());
}

function todayFromIso(value) {
  const parsed = parseIsoDate(value);
  if (parsed) return Object.assign({ iso: toIso(parsed.year, parsed.month, parsed.day) }, parsed);
  const now = new Date();
  return { iso: localDateIso(now), year: now.getFullYear(), month: now.getMonth() + 1, day: now.getDate() };
}

function weekdayFor(parts) {
  return new Date(Date.UTC(parts.year, parts.month - 1, parts.day)).getUTCDay();
}

function formatLongDate(parts) {
  return WEEKDAY_NAMES[weekdayFor(parts)] + ', ' + MONTH_NAMES[parts.month - 1] + ' ' + parts.day + ', ' + parts.year;
}

function formatMonthDay(parts, includeYear) {
  const base = MONTH_NAMES[parts.month - 1] + ' ' + parts.day;
  return includeYear ? base + ', ' + parts.year : base;
}

function sentenceBoundsAt(text, index) {
  let start = 0;
  for (let i = index - 1; i >= 0; i -= 1) {
    if ((text[i] === '.' || text[i] === '!' || text[i] === '?') && /\s/.test(text[i + 1] || ' ')) {
      start = i + 1;
      break;
    }
  }
  let end = text.length;
  for (let i = index; i < text.length; i += 1) {
    if ((text[i] === '.' || text[i] === '!' || text[i] === '?') && (i === text.length - 1 || /\s/.test(text[i + 1]))) {
      end = i + 1;
      break;
    }
  }
  while (start < end && /\s/.test(text[start])) start += 1;
  while (end > start && /\s/.test(text[end - 1])) end -= 1;
  return { start: start, end: end };
}

function clauseBoundsAt(text, start, end) {
  let clauseStart = 0;
  for (let i = start - 1; i >= 0; i -= 1) {
    const isSentenceEnd = (text[i] === '.' || text[i] === '!' || text[i] === '?') && (i === text.length - 1 || /\s/.test(text[i + 1]));
    if (text[i] === ';' || isSentenceEnd) {
      clauseStart = i + 1;
      break;
    }
  }
  let clauseEnd = text.length;
  for (let i = end; i < text.length; i += 1) {
    const isSentenceEnd = (text[i] === '.' || text[i] === '!' || text[i] === '?') && (i === text.length - 1 || /\s/.test(text[i + 1]));
    if (text[i] === ';' || isSentenceEnd) {
      clauseEnd = i + 1;
      break;
    }
  }
  return { start: clauseStart, end: clauseEnd };
}

function extractWrittenDates(text) {
  const results = [];
  const yearPattern = new RegExp('\\b(' + MONTH_RE_SOURCE + ')\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:\\s*,\\s*|\\s+)(\\d{4})\\b', 'gi');
  let match;
  while ((match = yearPattern.exec(text)) !== null) {
    const month = MONTH_LOOKUP[match[1].toLowerCase()];
    const day = Number(match[2]);
    const year = Number(match[3]);
    if (!isValidDate(year, month, day)) continue;
    results.push({
      index: match.index,
      end: match.index + match[0].length,
      original: match[0],
      yearKnown: true,
      year: year,
      month: month,
      day: day,
      source: 'written'
    });
  }

  const noYearPattern = new RegExp('\\b(' + MONTH_RE_SOURCE + ')\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b(?!\\s*,?\\s*\\d{4})', 'gi');
  while ((match = noYearPattern.exec(text)) !== null) {
    const suffix = text.slice(match.index + match[0].length, match.index + match[0].length + 8);
    if (/^\s*,?\s*\d{4}\b/.test(suffix)) continue;
    const overlaps = results.some((item) => match.index < item.end && match.index + match[0].length > item.index);
    if (overlaps) continue;
    const month = MONTH_LOOKUP[match[1].toLowerCase()];
    const day = Number(match[2]);
    if (!month || day < 1 || day > daysInMonth(2024, month)) continue;
    if (!/\b(?:by|due|on|before|after|within|until|through|expires?|appointment|date|deadline|notice|letter|pay|respond|reply|return|submit|file|end|ends|start|begin|valid|schedule|visit|meet)\b/i.test(text)) continue;
    results.push({
      index: match.index,
      end: match.index + match[0].length,
      original: match[0],
      yearKnown: false,
      year: null,
      month: month,
      day: day,
      source: 'written'
    });
  }
  return results;
}

function extractNumericDates(text) {
  const results = [];
  const pattern = /(?<!\d)(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2}|\d{4})(?!\d)/g;
  let match;
  while ((match = pattern.exec(text)) !== null) {
    const month = Number(match[1]);
    const day = Number(match[2]);
    let year = Number(match[3]);
    if (match[3].length === 2) year += 2000;
    if (!isValidDate(year, month, day)) continue;
    results.push({
      index: match.index,
      end: match.index + match[0].length,
      original: match[0],
      yearKnown: true,
      year: year,
      month: month,
      day: day,
      source: 'numeric'
    });
  }
  return results;
}

function extractDateMentions(text) {
  const combined = extractWrittenDates(text).concat(extractNumericDates(text));
  combined.sort((a, b) => a.index - b.index || b.end - a.end);
  const results = [];
  for (const item of combined) {
    const overlap = results.some((existing) => item.index < existing.end && item.end > existing.index);
    if (!overlap) results.push(item);
  }
  return results;
}

module.exports = {
  MONTH_NAMES,
  WEEKDAY_NAMES,
  MONTH_RE_SOURCE,
  NUM_WORD_SOURCE,
  NUMBER_WORDS,
  normalizeText,
  toIso,
  isValidDate,
  parseIsoDate,
  todayFromIso,
  localDateIso,
  formatLongDate,
  formatMonthDay,
  sentenceBoundsAt,
  clauseBoundsAt,
  extractDateMentions
};
