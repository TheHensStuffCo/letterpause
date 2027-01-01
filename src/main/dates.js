'use strict';

const {
  MONTH_NAMES,
  MONTH_RE_SOURCE,
  todayFromIso,
  formatLongDate,
  isValidDate,
  parseIsoDate,
  toIso,
  sentenceBoundsAt
} = require('./date-utils');

const MONTH_LOOKUP = Object.freeze({
  jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4,
  may: 5, jun: 6, june: 6, jul: 7, july: 7, aug: 8, august: 8,
  sep: 9, sept: 9, september: 9, oct: 10, october: 10, nov: 11, november: 11,
  dec: 12, december: 12
});

function monthFromName(value) {
  return MONTH_LOOKUP[String(value || '').toLowerCase().replace(/\.$/, '')] || 0;
}

function excludedDateContext(source, start, end) {
  const before = source.slice(Math.max(0, start - 32), start);
  const after = source.slice(end, end + 16);
  if (/\b(?:case|account|acct|reference|ref|order|invoice|claim|policy|member|patient|student|id|file|docket|permit|license|registration|loan|routing)\b(?:\s+(?:no\.?|number|#))?\s*[:#-]?\s*$/i.test(before)) return true;
  if (/\b(?:blood\s+pressure|pressure|temperature|temp|weight|pulse|reading|dose|level|sugar|glucose|oxygen|saturation|bp)\b\s*(?:is|was|of|:)?\s*$/i.test(before)) return true;
  if (/#\s*$/.test(before)) return true;
  if (/^\s*[-–—]\s*\d/.test(after)) return true;
  if (/\d\s*[-–—]\s*$/.test(before)) return true;
  return false;
}

function inYearRange(year) {
  return year >= 2000 && year <= 2099;
}

function extractDates(text) {
  const source = String(text || '');
  const found = [];
  function addMention(obj) {
    if (obj.year !== null && !inYearRange(obj.year)) return;
    if (excludedDateContext(source, obj.start, obj.end)) return;
    if (found.some((item) => obj.start < item.end && obj.end > item.start)) return;
    found.push(obj);
  }

  const dayFirstPattern = new RegExp(
    '(?<![0-9$])([0-9]{1,2})(?:st|nd|rd|th)?[ \\t]+(' + MONTH_RE_SOURCE + ')\\.?[ ,]+([0-9]{4})(?![0-9])',
    'gi'
  );
  let match;
  while ((match = dayFirstPattern.exec(source)) !== null) {
    const day = Number(match[1]);
    const month = monthFromName(match[2]);
    const year = Number(match[3]);
    if (!month || day < 1 || day > 31) continue;
    addMention({
      start: match.index, end: match.index + match[0].length, original: match[0].trim(),
      month: month, day: day, year: year, yearKnown: true, source: 'written', invalid: !isValidDate(year, month, day)
    });
  }

  const monthPattern = new RegExp(
    '\\b(' + MONTH_RE_SOURCE + ')\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?\\s*,\\s*(\\d{4})\\b',
    'gi'
  );
  while ((match = monthPattern.exec(source)) !== null) {
    const month = monthFromName(match[1]);
    const day = Number(match[2]);
    const year = Number(match[3]);
    if (!month || day < 1 || day > 31) continue;
    if (match.index > 0 && /[0-9$]/.test(source[match.index - 1])) continue;
    addMention({
      start: match.index, end: match.index + match[0].length, original: match[0].trim(),
      month: month, day: day, year: year, yearKnown: true, source: 'written', invalid: !isValidDate(year, month, day)
    });
  }

  const isoPattern = /(?<!\d)(\d{4})-(\d{2})-(\d{2})(?!\d)/g;
  while ((match = isoPattern.exec(source)) !== null) {
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    if (!inYearRange(year) || month < 1 || month > 12 || day < 1 || day > 31) continue;
    addMention({
      start: match.index, end: match.index + match[0].length, original: match[0],
      month: month, day: day, year: year, yearKnown: true, source: 'numeric', invalid: !isValidDate(year, month, day)
    });
  }

  const slashPattern = /(?<!\d)(\d{1,2})\/(\d{1,2})\/(\d{4})(?!\d)/g;
  while ((match = slashPattern.exec(source)) !== null) {
    const month = Number(match[1]);
    const day = Number(match[2]);
    const year = Number(match[3]);
    if (!inYearRange(year) || month < 1 || month > 12 || day < 1 || day > 31) continue;
    addMention({
      start: match.index, end: match.index + match[0].length, original: match[0],
      month: month, day: day, year: year, yearKnown: true, source: 'numeric', invalid: !isValidDate(year, month, day)
    });
  }

  found.sort((a, b) => a.start - b.start || b.end - a.end);
  return found;
}

function formatFullDate(year, month, day) {
  return formatLongDate({ year: year, month: month, day: day });
}

function formatMonthDay(month, day) {
  return MONTH_NAMES[month - 1] + ' ' + day;
}

function formatMonthDayYear(year, month, day) {
  return MONTH_NAMES[month - 1] + ' ' + day + ', ' + year;
}

function dateAdvice(mention, todayIso) {
  if (!mention) return '';
  if (mention.invalid) return 'This date does not exist. Call to check.';
  if (!mention.yearKnown || !inYearRange(mention.year) || !isValidDate(mention.year, mention.month, mention.day)) return '';
  const today = todayFromIso(todayIso);
  const weekday = formatLongDate({ year: mention.year, month: mention.month, day: mention.day }).split(',')[0];
  const dateText = formatMonthDayYear(mention.year, mention.month, mention.day);
  const targetMs = Date.UTC(mention.year, mention.month - 1, mention.day);
  const todayMs = Date.UTC(today.year, today.month - 1, today.day);
  const difference = Math.round((targetMs - todayMs) / 86400000);
  if (difference < 0) return dateText + ' is a ' + weekday + '. This day has passed.';
  if (difference === 0) return dateText + ' is a ' + weekday + ', today.';
  return dateText + ' is a ' + weekday + ', in ' + difference + (difference === 1 ? ' day.' : ' days.');
}

function extractClockTimes(text) {
  const source = String(text || '');
  const results = [];
  const pattern = /\b(?:[01]?\d|2[0-3])(?::[0-5]\d)(?:\s*(?:a\.?m\.?|p\.?m\.?))?\b|\b(?:1[0-2]|0?[1-9])\s*(?:a\.?m\.?|p\.?m\.?)\b|\b(?:noon|midnight)\b/gi;
  let match;
  while ((match = pattern.exec(source)) !== null) {
    results.push({ start: match.index, end: match.index + match[0].length, text: match[0] });
  }
  return results;
}

function extractWeekdays(text) {
  const source = String(text || '');
  const results = [];
  const pattern = /\b(?:Sunday|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sun|Mon|Tue|Tues|Wed|Thu|Thur|Thurs|Fri|Sat)\.?(?=\s*,|\s+\d|\b)/gi;
  let match;
  while ((match = pattern.exec(source)) !== null) {
    results.push({ start: match.index, end: match.index + match[0].length, text: match[0] });
  }
  return results;
}

function extractTimeLimits(text) {
  const source = String(text || '');
  const results = [];
  const word = '(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)(?:[-\\s](?:one|two|three|four|five|six|seven|eight|nine))?';
  const patterns = [
    new RegExp('\\b(?:within|w/in)\\s+(?:a|an|' + word + '|\\d{1,3})\\s+(?:(?:calendar|business|working)\\s+)?(?:hrs?|hours?|days?|weeks?|months?)\\b', 'gi'),
    new RegExp('\\b' + word + '\\s+(?:hrs?|hours?|days?|weeks?|months?)\\b', 'gi'),
    /\b(?:within\s+|in\s+)?\d{1,3}\s*(?:hours?|days?|weeks?)\s*['’]?\s*notice\b/gi,
    /\b(?:today|tomorrow|tonight|immediately|right\s+away|as\s+soon\s+as\s+possible)\b/gi,
    /\b(?:by\s+)?(?:the\s+)?end\s+of\s+(?:the\s+)?(?:day|week|month)\b/gi,
    /\b(?:next|this)\s+(?:day|week|month)\b/gi
  ];
  for (const pattern of patterns) {
    let match;
    while ((match = pattern.exec(source)) !== null) {
      results.push({ start: match.index, end: match.index + match[0].length, text: match[0] });
    }
  }
  return results;
}

function extractDateMarkOnly(text) {
  const source = String(text || '');
  const results = [];

  const writtenPattern = new RegExp('\\b(' + MONTH_RE_SOURCE + ')\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?(?!\\d)', 'gi');
  let match;
  while ((match = writtenPattern.exec(source)) !== null) {
    const month = monthFromName(match[1]);
    const day = Number(match[2]);
    if (!month || day < 1 || day > 31) continue;
    results.push({ start: match.index, end: match.index + match[0].length, original: match[0].trim(), month: month, day: day, yearKnown: false, source: 'mark_written' });
  }

  const dayOfPattern = new RegExp('(?<!\\d)(\\d{1,2})(?:st|nd|rd|th)?\\s+of\\s+(' + MONTH_RE_SOURCE + ')\\.?\\s+(\\d{4})(?!\\d)', 'gi');
  while ((match = dayOfPattern.exec(source)) !== null) {
    const day = Number(match[1]);
    const month = monthFromName(match[2]);
    if (!month || day < 1 || day > 31) continue;
    results.push({ start: match.index, end: match.index + match[0].length, original: match[0].trim(), month: month, day: day, yearKnown: false, source: 'mark_written' });
  }

  const dottedPattern = /(?<!\d)(\d{1,2})\.(\d{1,2})\.(\d{4})(?!\d)/g;
  while ((match = dottedPattern.exec(source)) !== null) {
    const first = Number(match[1]);
    const second = Number(match[2]);
    const valid = (first >= 1 && first <= 12 && second >= 1 && second <= 31) || (first >= 13 && first <= 31 && second >= 1 && second <= 12);
    if (!valid) continue;
    results.push({ start: match.index, end: match.index + match[0].length, original: match[0], month: first, day: second, yearKnown: false, source: 'mark_dotted' });
  }

  const dayFirstSlash = /(?<!\d)(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})(?!\d)/g;
  while ((match = dayFirstSlash.exec(source)) !== null) {
    const first = Number(match[1]);
    const second = Number(match[2]);
    if (!(first >= 13 && first <= 31 && second >= 1 && second <= 12)) continue;
    results.push({ start: match.index, end: match.index + match[0].length, original: match[0], month: second, day: first, yearKnown: false, source: 'mark_day_first' });
  }

  const slashPattern = /(?<!\d)(\d{1,2})\/(\d{1,2})(?:\/(\d{2}))?(?!\d)(?!\/)/g;
  while ((match = slashPattern.exec(source)) !== null) {
    const month = Number(match[1]);
    const day = Number(match[2]);
    if (month < 1 || month > 12 || day < 1 || day > 31) continue;
    const before = source.slice(Math.max(0, match.index - 32), match.index);
    const after = source.slice(match.index + match[0].length, match.index + match[0].length + 32);
    if (/\b(?:room|rm\.?|step|section|sec\.?|page|pg\.?|unit|apt\.?|suite|ste\.?|item|line|part|chapter|ch\.?|figure|fig\.?|table|box|question|no\.?|number)\s*[:#-]?\s*$/i.test(before)) continue;
    if (/#\s*$/.test(before)) continue;
    if (/^\s*(?:tablets?|tabs?|caps?|capsules?|pills?|mg|ml|grams?|kilograms?|kg|oz|lb|lbs|pounds?|cups?|tsp|tbsp|teaspoons?|tablespoons?|doses?|inches?|feet|foot|milligrams?|milliliters?)\b/i.test(after)) continue;
    if (/^\s*(?:of|per)\b/i.test(after)) continue;
    const year = match[3] ? 2000 + Number(match[3]) : null;
    results.push({
      start: match.index, end: match.index + match[0].length, original: match[0],
      month: month, day: day, year: year, yearKnown: Boolean(match[3]), source: 'mark_numeric'
    });
  }

  results.sort((a, b) => a.start - b.start || b.end - a.end);
  return results;
}

module.exports = {
  extractDates,
  extractDateMarkOnly,
  extractClockTimes,
  extractWeekdays,
  extractTimeLimits,
  dateAdvice,
  formatFullDate,
  sentenceBoundsAt,
  parseIsoDate
};
