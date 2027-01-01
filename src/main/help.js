'use strict';

const { HARD_WORDS } = require('./hard-words');
const { extractDates, dateAdvice } = require('./dates');

const ACRONYMS = new Set(['apr', 'eob', 'pin', 'tty', 'attn']);

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function displayWord(entry) {
  const word = entry.word;
  if (ACRONYMS.has(word)) return word.toUpperCase();
  return word.charAt(0).toUpperCase() + word.slice(1);
}

function meaningText(entry, useTheWord) {
  const display = useTheWord ? entry.word : displayWord(entry);
  const lead = useTheWord ? 'The word ' + display : display;
  const meanings = entry.meanings || [];
  if (meanings.length === 1) return lead + ' can mean ' + meanings[0] + '.';
  if (meanings.length === 2) return lead + ' can mean ' + meanings[0] + ' or ' + meanings[1] + '.';
  return lead + ' can mean ' + meanings.slice(0, -1).join(', ') + ', or ' + meanings[meanings.length - 1] + '.';
}

function wordHelpForText(text) {
  const source = String(text || '');
  const candidates = [];
  for (const entry of HARD_WORDS) {
    const forms = (entry.forms || [entry.word]).slice().sort((a, b) => b.length - a.length);
    for (const form of forms) {
      const pattern = new RegExp('(?<![A-Za-z0-9])' + escapeRegExp(form) + '(?![A-Za-z0-9])', 'gi');
      let match;
      while ((match = pattern.exec(source)) !== null) {
        candidates.push({
          start: match.index,
          end: match.index + match[0].length,
          length: match[0].length,
          entry: entry
        });
      }
    }
  }
  candidates.sort((a, b) => b.length - a.length || a.start - b.start);
  const chosen = [];
  for (const candidate of candidates) {
    if (chosen.some((item) => candidate.start < item.end && candidate.end > item.start)) continue;
    if (chosen.some((item) => item.entry.word === candidate.entry.word)) continue;
    chosen.push(candidate);
  }
  chosen.sort((a, b) => a.start - b.start);
  const help = [];
  const seenWords = new Set();
  for (const item of chosen) {
    if (seenWords.has(item.entry.word)) continue;
    seenWords.add(item.entry.word);
    const near = source.slice(Math.max(0, item.start - 35), Math.min(source.length, item.end + 35));
    const nearNot = /\b(?:not|never|no)\b|[A-Za-z]+n['’]t/i.test(near);
    help.push(meaningText(item.entry, nearNot));
  }
  return help;
}

function dateHelpForText(text, todayIso) {
  const help = [];
  const seen = new Set();
  for (const mention of extractDates(text)) {
    const line = dateAdvice(mention, todayIso);
    if (!line) continue;
    if (seen.has(line)) continue;
    seen.add(line);
    help.push(line);
  }
  return help;
}

function helpForPart(text, options) {
  const settings = options || {};
  const help = [];
  help.push.apply(help, dateHelpForText(text, settings.today));
  help.push.apply(help, wordHelpForText(text));
  return Array.from(new Set(help));
}

module.exports = {
  HARD_WORDS,
  wordHelpForText,
  dateHelpForText,
  helpForPart,
  meaningText,
  escapeRegExp
};
