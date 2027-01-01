'use strict';

const {
  extractDates,
  extractDateMarkOnly,
  extractClockTimes,
  extractWeekdays,
  extractTimeLimits
} = require('./dates');

const MARK_LABELS = Object.freeze({
  ask: 'May ask you to do something',
  doNot: "Has a 'not' in it. Read with care.",
  dateTime: 'Date or time',
  money: 'Money',
  phone: 'Phone or fax'
});

const COMMAND_VERBS = new Set([
  'email', 'fax', 'phone', 'request', 'appeal', 'update', 'date',
  'pay', 'send', 'mail', 'bring', 'call', 'return', 'report', 'complete',
  'submit', 'provide', 'file', 'respond', 'reply', 'apply', 'register',
  'schedule', 'confirm', 'cancel', 'contact', 'visit', 'check', 'review',
  'keep', 'move', 'let', 'take', 'sign', 'deliver', 'fill', 'write', 'read',
  'follow', 'enclose', 'attach', 'include', 'ask', 'talk', 'speak', 'reach',
  'appear', 'attend', 'show', 'give', 'make', 'use', 'be', 'go', 'get',
  'bring', 'choose', 'select', 'enter', 'notify', 'tell', 'provide', 'show',
  'stop', 'remit', 'drive', 'park', 'wear', 'carry', 'execute', 'leave', 'hold', 'renew', 'avoid', 'arrive', 'drink', 'initial', 'mark', 'dispute', 'remove', 'put', 'continue', 'set'
]);

const ASK_MODAL_RE = /\b(?:must|should)\b(?!\s+not\b)|\b(?:have|has|need|needs)\s+to\b(?!\s+not\b)|\brequired\b/gi;
const ASK_POLITE_RE = /\b(?:please|kindly)\b/gi;
const ASK_CONDITION_RE = /\bif\s+you\s+(?:want|disagree|wish|would\s+like|['’]d\s+like)\b/gi;
const ASK_OPTION_RE = /\byou\s+(?:can|may)\b(?!\s*(?:not\b|n['’]t\b|['’]t\b))/gi;
const DO_NOT_RE = /\b(?:not|no|never|cannot|avoid|avoids|avoiding|without|unless|except|stop|stops|stopped|stopping|discontinue|discontinues|discontinued|refrain\s+from|dont|cant)\b|[A-Za-z]+n['’]t/gi;
const ASK_EXTRA_PATTERNS = [
  /\bwe\s+need\b/gi,
  /\bwe\s+still\s+need\b/gi,
  /\byou\s+have\b[^.!?]{0,40}\bto\b/gi,
  /\bright\s+to\b/gi,
  /\bis\s+due\b/gi,
  /\bor\s+else\b/gi,
  /\bunless\s+you\b/gi
];

const COMMAND_CLAUSE_RE = /(^|[;:]\s*|,\s*(?:(?:and|or|then)\s+)?|\s+(?:and|or)\s+)([-*•]\s+|\d+[.)]\s+)?([A-Za-z][A-Za-z'-]*)/g;
const MONEY_PATTERNS = [
  /(?:^|[^\w])(?:[-+]\s*)?(?:\$|USD\s?)\s?\d[\d,]*(?:\.\d{1,2})?/gi,
  /\b\d[\d,]*(?:\.\d{1,2})?\s*(?:dollars?|cents?|USD)\b/gi,
  /\b(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand)(?:\s+(?:hundred|thousand))?\s+dollars?(?:\s+and\s+(?:\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)\s+cents?)?/gi,
  /-\s*\$\s?\d[\d,]*(?:\.\d{1,2})?/g
];
const PHONE_PATTERNS = [
  /(?<![\d-])(?:\+?1[\s.-]?)?(?:\(\d{3}\)|\d{3})[\s.-]?\d{3}[\s.-]?\d{4}(?:\s*(?:,|;)?\s*(?:ext\.?|extension|x|#)\s*\d{1,6})?(?!\d)/gi,
  /(?<![\d-])\d{3}-\d{4}(?:\s*(?:,|;)?\s*(?:ext\.?|extension|x|#)\s*\d{1,6})?(?!\d)/gi,
  /(?<![\d-])\d{3}\.\d{4}(?!\d)/g
];

function cleanSpans(spans, length) {
  const sorted = spans.slice().sort((a, b) => a.start - b.start || a.end - b.end);
  const result = [];
  for (const span of sorted) {
    if (!span || span.end <= span.start) continue;
    const start = Math.max(0, Math.min(length, span.start));
    const end = Math.max(start, Math.min(length, span.end));
    if (end <= start) continue;
    const previous = result[result.length - 1];
    if (previous && start <= previous.end) {
      previous.end = Math.max(previous.end, end);
    } else {
      result.push({ start: start, end: end });
    }
  }
  return result;
}

function isNegatedBefore(text, index) {
  const before = text.slice(Math.max(0, index - 28), index);
  return /\b(?:do\s+not|don['’]t|does\s+not|doesn['’]t|did\s+not|didn['’]t|never|cannot|can['’]t|not|no)\s*(?:really\s+|actually\s+|necessarily\s+)?$/i.test(before);
}

function findAll(text, pattern, includeLead) {
  const spans = [];
  pattern.lastIndex = 0;
  let match;
  while ((match = pattern.exec(text)) !== null) {
    if (!match[0]) {
      pattern.lastIndex += 1;
      continue;
    }
    const start = includeLead ? match.index : match.index + (match[0].length - match[0].trimStart().length);
    spans.push({ start: start, end: match.index + match[0].length });
  }
  return spans;
}

function askSpans(text, kind) {
  const spans = [];
  const structural = ['table', 'heading', 'address', 'greeting', 'date'].includes(kind);
  const isQuestion = /\?\s*$/.test(text.trim());
  const polite = findAll(text, ASK_POLITE_RE, false);
  if (isQuestion) {
    return cleanSpans(polite, text.length);
  }
  spans.push.apply(spans, polite);
  let match;
  ASK_MODAL_RE.lastIndex = 0;
  while ((match = ASK_MODAL_RE.exec(text)) !== null) {
    if (isNegatedBefore(text, match.index)) continue;
    const before = text.slice(Math.max(0, match.index - 26), match.index);
    if (/\b(?:no\s+action\s+is|nothing\s+is|nothing\s+you|nothing\s+to|no\s+need|no\s+[a-z]+\s+is)\s*$/i.test(before)) continue;
    spans.push({ start: match.index, end: match.index + match[0].length });
  }
  match = null;
  ASK_CONDITION_RE.lastIndex = 0;
  while ((match = ASK_CONDITION_RE.exec(text)) !== null) {
    spans.push({ start: match.index, end: match.index + match[0].length });
  }
  ASK_OPTION_RE.lastIndex = 0;
  while ((match = ASK_OPTION_RE.exec(text)) !== null) {
    if (isNegatedBefore(text, match.index)) continue;
    spans.push({ start: match.index, end: match.index + match[0].length });
  }
  for (const extra of ASK_EXTRA_PATTERNS) {
    extra.lastIndex = 0;
    while ((match = extra.exec(text)) !== null) {
      if (isNegatedBefore(text, match.index)) continue;
      spans.push({ start: match.index, end: match.index + match[0].length });
    }
  }
  COMMAND_CLAUSE_RE.lastIndex = 0;
  while ((match = COMMAND_CLAUSE_RE.exec(text)) !== null) {
    const verb = match[3].toLowerCase();
    if (!COMMAND_VERBS.has(verb)) continue;
    if (verb === 'do' || verb === 'stop') continue;
    if (structural) continue;
    const verbStart = match.index + match[0].lastIndexOf(match[3]);
    const afterVerb = text.slice(verbStart + match[3].length);
    if (verb === 'date' && /^\s*(?::|of\b|on\b|for\b)/i.test(afterVerb)) continue;
    if (/^(?:report|mail)$/i.test(verb)) {
      const nextWord = /^\s+([A-Za-z]+)/.exec(afterVerb);
      if (nextWord && !/^(?:to|the|this|that|these|those|your|our|a|an|any|all|it|us|me|him|her|them|for|by|on|in|at|with|within|before|after|if|when|or|and|please|immediately|today|tomorrow)$/i.test(nextWord[1])) continue;
    }
    if (verb === 'phone' && /^\s*:/i.test(afterVerb)) continue;
    if (isNegatedBefore(text, verbStart)) continue;
    // A command verb right after "to" or "and" inside a noun phrase is still only a possible request.
    spans.push({ start: verbStart, end: verbStart + match[3].length });
  }
  return cleanSpans(spans, text.length);
}

function doNotSpans(text) {
  const spans = [];
  const re = new RegExp(DO_NOT_RE.source, DO_NOT_RE.flags);
  let match;
  while ((match = re.exec(text)) !== null) {
    if (!match[0]) { re.lastIndex += 1; continue; }
    const value = match[0].toLowerCase();
    const after = text.slice(match.index + match[0].length);
    const before = text.slice(0, match.index);
    if (value === 'no') {
      if (/^\./.test(after) || /^\s*\d/.test(after)) continue;
      if (/\b(?:ref|case|order|invoice|account|policy|claim)\.?\s*$/i.test(before)) continue;
    }
    spans.push({ start: match.index, end: match.index + match[0].length });
  }
  return cleanSpans(spans, text.length);
}

function dateTimeSpans(text) {
  const spans = [];
  for (const item of extractDates(text)) spans.push({ start: item.start, end: item.end });
  for (const item of extractDateMarkOnly(text)) spans.push({ start: item.start, end: item.end });
  for (const item of extractWeekdays(text)) spans.push({ start: item.start, end: item.end });
  for (const item of extractClockTimes(text)) spans.push({ start: item.start, end: item.end });
  for (const item of extractTimeLimits(text)) spans.push({ start: item.start, end: item.end });
  const relative = /\b\d{1,3}\s+(?:business\s+|working\s+|calendar\s+)?(?:hours?|days?|weeks?|months?)\s+(?:before|beforehand|ahead|prior|after)\b/gi;
  let match;
  while ((match = relative.exec(text)) !== null) {
    spans.push({ start: match.index, end: match.index + match[0].length });
  }
  return cleanSpans(spans, text.length);
}

function moneySpans(text) {
  const spans = [];
  for (const pattern of MONEY_PATTERNS) {
    pattern.lastIndex = 0;
    let match;
    while ((match = pattern.exec(text)) !== null) {
      if (!match[0]) {
        pattern.lastIndex += 1;
        continue;
      }
      let start = match.index;
      let end = match.index + match[0].length;
      while (start < end && /[^\w$\-+]/.test(text[start])) start += 1;
      while (end > start && /\s/.test(text[end - 1])) end -= 1;
      spans.push({ start: start, end: end });
    }
  }
  return cleanSpans(spans, text.length);
}

function phoneSpans(text) {
  const spans = [];
  for (const pattern of PHONE_PATTERNS) {
    pattern.lastIndex = 0;
    let match;
    while ((match = pattern.exec(text)) !== null) {
      if (!match[0]) {
        pattern.lastIndex += 1;
        continue;
      }
      const before = text.slice(Math.max(0, match.index - 45), match.index);
      if (/\b(?:account|acct|case|reference|ref|claim|invoice|order|policy|member|loan|patient|student|id|identification|routing|social\s+security|ssn|file|docket|permit|license|registration)\b(?:\s+(?:number|no\.?|#))?\s*[:#-]?\s*$/i.test(before)) continue;
      const digits = match[0].replace(/\D/g, '');
      if (digits.length === 7) {
        const nearby = text.slice(Math.max(0, match.index - 40), match.index + match[0].length + 40);
        if (!/\b(?:call|phone|phones|fax|text|tel|telephone|tty|tdd|contact|dial|reach)\b/i.test(nearby)) continue;
      }
      spans.push({ start: match.index, end: match.index + match[0].length });
    }
  }
  return cleanSpans(spans, text.length);
}

function findMarks(text, kind) {
  const source = String(text || '');
  const marks = [];
  const ask = askSpans(source, kind);
  if (ask.length) marks.push({ id: 'ask', label: MARK_LABELS.ask, spans: ask });
  const doNot = doNotSpans(source);
  if (doNot.length) marks.push({ id: 'do-not', label: MARK_LABELS.doNot, spans: doNot });
  const dateTime = dateTimeSpans(source);
  if (dateTime.length) marks.push({ id: 'date-time', label: MARK_LABELS.dateTime, spans: dateTime });
  const money = moneySpans(source);
  if (money.length) marks.push({ id: 'money', label: MARK_LABELS.money, spans: money });
  const phone = phoneSpans(source);
  if (phone.length) marks.push({ id: 'phone', label: MARK_LABELS.phone, spans: phone });
  return marks;
}

module.exports = {
  MARK_LABELS,
  COMMAND_VERBS,
  findMarks
};
