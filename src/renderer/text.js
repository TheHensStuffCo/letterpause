(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.WitaText = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const ABBREVIATIONS = new Set([
    'mr', 'mrs', 'ms', 'dr', 'st', 'ave', 'blvd', 'rd', 'ln', 'apt', 'ste',
    'jan', 'feb', 'mar', 'apr', 'jun', 'jul', 'aug', 'sep', 'sept', 'oct', 'nov', 'dec',
    'inc', 'llc', 'ltd', 'co', 'corp', 'no', 'vs', 'etc', 'e.g', 'i.e', 'u.s', 'u.s.a'
  ]);

  function splitSentences(text) {
    const source = typeof text === 'string' ? text : '';
    const results = [];
    let start = 0;
    let i = 0;

    function push(end) {
      const raw = source.slice(start, end);
      const trimmed = raw.trim();
      if (trimmed) {
        const leading = raw.indexOf(trimmed);
        results.push({
          text: trimmed,
          start: start + Math.max(0, leading),
          end: start + Math.max(0, leading) + trimmed.length
        });
      }
      start = end;
    }

    while (i < source.length) {
      const ch = source[i];
      if (ch === '.' || ch === '!' || ch === '?') {
        let j = i + 1;
        while (j < source.length && (source[j] === '"' || source[j] === '\'' || source[j] === ')' || source[j] === ']')) j += 1;
        const next = source[j];
        const isBoundary = next === undefined || /\s/.test(next);
        if (isBoundary) {
          let isAbbreviation = false;
          if (ch === '.') {
            const before = source.slice(start, i);
            const match = before.match(/([A-Za-z][A-Za-z.]*)$/);
            if (match) {
              const token = match[1].toLowerCase().replace(/\.+$/, '');
              if (ABBREVIATIONS.has(token)) isAbbreviation = true;
            }
          }
          if (!isAbbreviation) {
            push(j);
            i = j;
            continue;
          }
        }
      }
      i += 1;
    }
    if (start < source.length) push(source.length);
    return results;
  }

  function wordRanges(text) {
    const source = typeof text === 'string' ? text : '';
    const ranges = [];
    const pattern = /\S+/g;
    let match;
    while ((match = pattern.exec(source)) !== null) {
      ranges.push({ text: match[0], start: match.index, end: match.index + match[0].length });
    }
    return ranges;
  }

  function speechPartsFromTexts(texts) {
    const parts = [];
    (texts || []).forEach(function (text, textIndex) {
      const sentences = splitSentences(text);
      sentences.forEach(function (sentence, sentenceIndex) {
        parts.push({
          text: sentence.text,
          textIndex: textIndex,
          sentenceIndex: sentenceIndex,
          start: sentence.start,
          end: sentence.end
        });
      });
    });
    return parts;
  }

  return { splitSentences, wordRanges, speechPartsFromTexts };
});
