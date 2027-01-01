'use strict';

const { paragraphKey } = require('./paragraph-key');
const { splitSentenceText, endsWithSentenceEnd } = require('./sentence-text');

const JOIN_END_WORDS = new Set(['a', 'an', 'the', 'of', 'to', 'for', 'and', 'or', 'not', 'no', 'by', 'on', 'in', 'at', 'with', 'from', 'your', 'our', 'than', 'within', 'until', 'before', 'after', 'least', 'most', 'about']);

function normalizeLine(text) {
  return String(text || '').replace(/\s+/g, ' ').trim();
}

function normalizeDisplayLine(text) {
  const source = String(text || '').replace(/\r\n?/g, '\n').replace(/[\t\f\v]+/g, ' ');
  if (source.trim() === '') return '';
  const leadingMatch = /^ */.exec(source);
  const leading = leadingMatch ? leadingMatch[0] : '';
  const rest = source.slice(leading.length).replace(/ +/g, ' ').replace(/ +$/, '');
  return leading + rest;
}

function stripLeadingDecoration(text) {
  return String(text || '').replace(/^[\s>]+/, '');
}

function contentLine(text) {
  return normalizeLine(stripLeadingDecoration(text));
}

function compact(text) {
  return String(text || '').replace(/\s+/g, '');
}

function firstWordLength(text) {
  const match = /^(\S+)/.exec(contentLine(text));
  return match ? match[1].length : 0;
}

function lastWord(text) {
  const match = /([A-Za-z]+)[.,;:!?\"')\]\-]*$/.exec(contentLine(text));
  return match ? match[1].toLowerCase() : '';
}

function listMarkerInfo(text) {
  const t = contentLine(text);
  const bullet = /^([-*\u2022\u2013\u2014])\s+\S/.exec(t);
  if (bullet) return { type: 'bullet', value: 0, symbol: bullet[1] };
  let match = /^\(?(\d{1,3})[.)]\s+\S/.exec(t);
  if (match) return { type: 'number', value: Number(match[1]) };
  match = /^\(?([A-Za-z])[.)]\s+\S/.exec(t);
  if (match) return {
    type: 'letter',
    value: match[1].toLowerCase().charCodeAt(0),
    upper: /[A-Z]/.test(match[1])
  };
  return null;
}

function lineMarkerInfo(line) {
  return line.wordBullet ? { type: 'bullet', value: 0, symbol: line.wordBullet } : listMarkerInfo(line.text);
}

function lineStartsSmall(line) {
  return !line.wordBullet && startsWithSmallLetter(line.text);
}

function markerKind(info) {
  if (!info) return '';
  if (info.type === 'bullet') return 'bullet:' + info.symbol;
  if (info.type === 'number') return 'number';
  return 'letter:' + (info.upper ? 'U' : 'L');
}

function isValidListMarker(nextText, prevText) {
  const next = listMarkerInfo(nextText);
  if (!next) return null;
  if (next.type === 'bullet') return next;
  const prev = prevText ? listMarkerInfo(prevText) : null;
  if (next.type === 'number') {
    const expected = prev && prev.type === 'number' ? prev.value + 1 : 1;
    return next.value === expected ? next : null;
  }
  if (next.type === 'letter') {
    const expected = prev && prev.type === 'letter' ? prev.value + 1 : 'a'.charCodeAt(0);
    return next.value === expected ? next : null;
  }
  return null;
}

function sameList(prevText, nextText) {
  const prev = listMarkerInfo(prevText);
  const next = listMarkerInfo(nextText);
  if (!prev || !next || prev.type !== next.type) return false;
  if (prev.type === 'bullet') return prev.symbol === next.symbol;
  return next.value === prev.value + 1;
}

function startsWithSmallLetter(text) {
  const content = contentLine(text);
  if (!content) return false;
  if (listMarkerInfo(content)) return false;
  return /^[a-z]/.test(content);
}

function lineEndsSentence(prevText, nextText) {
  if (!endsWithSentenceEnd(contentLine(prevText))) return false;
  const prev = contentLine(prevText);
  const next = contentLine(nextText);
  if (/\d\.$/.test(prev) && /^\d/.test(next)) return false;
  return true;
}
function markValidListMarkers(zoneLines) {
  for (const line of zoneLines) line.validMarker = false;
  const markers = [];
  for (let i = 0; i < zoneLines.length; i += 1) {
    if (zoneLines[i].blank) continue;
    const info = lineMarkerInfo(zoneLines[i]);
    if (info) markers.push({ index: i, info: info });
  }
  const states = new Map();
  const finished = [];
  function finish(state) {
    if (state.list.length >= 2) finished.push(state.list.slice());
  }
  for (const marker of markers) {
    const key = markerKind(marker.info);
    let state = states.get(key);
    if (!state) {
      state = { list: [] };
      states.set(key, state);
    }
    if (marker.info.type === 'bullet') {
      state.list.push(marker);
    } else {
      const startValue = marker.info.type === 'number' ? 1 : 'a'.charCodeAt(0);
      if (!state.list.length) {
        if (marker.info.value === startValue) state.list.push(marker);
      } else if (marker.info.value === state.list[state.list.length - 1].info.value + 1) {
        state.list.push(marker);
      } else {
        finish(state);
        state.list = marker.info.value === startValue ? [marker] : [];
      }
    }
  }
  for (const state of states.values()) finish(state);
  for (const list of finished) {
    for (const marker of list) zoneLines[marker.index].validMarker = true;
  }
}

function buildParts(rawLines, options) {
  const lines = (Array.isArray(rawLines) ? rawLines : []).map(function (line, index) {
    if (line && typeof line === 'object') {
      const text = normalizeDisplayLine(line.text);
      return {
        number: Number.isInteger(line.number) ? line.number : index + 1,
        page: line.page || 1,
        text: text,
        blank: Boolean(line.blank) || !text,
        forceKind: line.forceKind || null,
        wordBullet: line.wordBullet || '',
        validMarker: false
      };
    }
    const text = normalizeDisplayLine(line);
    return { number: index + 1, page: 1, text: text, blank: !text, forceKind: null, validMarker: false };
  });

  // A line with only ">" marks is a blank line. Its marks move to the next line so nothing is lost.
  let marks = '';
  let lastWithWords = null;
  for (const line of lines) {
    if (line.blank) continue;
    if (!contentLine(line.text)) {
      marks += line.text.trim() + ' ';
      line.text = '';
      line.blank = true;
    } else {
      line.text = marks + line.text;
      marks = '';
      lastWithWords = line;
    }
  }
  if (marks && lastWithWords) lastWithWords.text += ' ' + marks.trim();

  // Copied paragraphs (Word, a web page): these lines start a new paragraph, unless one of them goes on in small letters.
  const copied = options && options.copiedParagraphs;
  const starts = new Set(Array.isArray(copied) ? copied : []);
  const startLines = new Set(lines.filter(function (line) {
    return !line.blank && (copied === true || starts.has(paragraphKey(contentLine(line.text))));
  }));
  if (lines.filter(function (line) { return !line.blank; }).slice(1).some(function (line) { return startLines.has(line) && lineStartsSmall(line); })) startLines.clear();

  const parts = [];

  function pushPart(text, kind) {
    const clean = normalizeDisplayLine(text);
    if (!contentLine(clean)) return;
    parts.push({ number: parts.length + 1, text: clean, kind: kind || 'sentence' });
  }
  function processBlock(source) {
    if (!source.length) return;
    let group = [source[0]];
    function flushGroup() {
      if (!group.length) return;
      const joined = normalizeDisplayLine(group.map(function (line) { return line.text; }).join(' '));
      const leadingMatch = /^ */.exec(group[0].text);
      const leading = leadingMatch ? leadingMatch[0] : '';
      const firstIsList = Boolean(lineMarkerInfo(group[0]));
      const pieces = splitSentenceText(joined);
      if (!pieces.length) return;
      if (pieces.length === 1) pushPart(leading + pieces[0], firstIsList ? 'list' : 'sentence');
      else pieces.forEach(function (piece, index) { pushPart((index === 0 ? leading : '') + piece, 'sentence'); });
      group = [];
    }

    const hasValidMarker = source.some(function (line) { return Boolean(line.validMarker); });
    const wrappedParagraph = !hasValidMarker && source.slice(1).some(lineStartsSmall);
    if (wrappedParagraph) {
      for (let i = 1; i < source.length; i += 1) {
        if (startLines.has(source[i]) || lineEndsSentence(source[i - 1].text, source[i].text)) {
          flushGroup();
          group = [source[i]];
        } else {
          group.push(source[i]);
        }
      }
      flushGroup();
      return;
    }

    const longest = source.reduce(function (max, line) {
      return Math.max(max, contentLine(line.text).length);
    }, 0);
    for (let i = 1; i < source.length; i += 1) {
      if (source[i].validMarker || startLines.has(source[i])) {
        flushGroup();
        group = [source[i]];
        continue;
      }
      const prev = contentLine(source[i - 1].text);
      const wrapped = prev.length + 1 + firstWordLength(source[i].text) > longest;
      const lowerNext = lineStartsSmall(source[i]);
      const nextContent = contentLine(source[i].text);
      const continuationToken = hasValidMarker && /^(?:\$|\d|[A-Z]{2,}\b)/.test(nextContent) && !lineEndsSentence(source[i - 1].text, source[i].text);
      const connector = /[,\-\u2014]$/.test(prev) || JOIN_END_WORDS.has(lastWord(source[i - 1].text));
      if (wrapped || lowerNext || connector || continuationToken) group.push(source[i]);
      else {
        flushGroup();
        group = [source[i]];
      }
    }
    flushGroup();
  }
  function processNormalLines(segmentLines) {
    if (!segmentLines.length) return;
    const blocks = [];
    let current = [];
    function flushBlock() {
      if (!current.length) return;
      blocks.push({ type: 'block', lines: current });
      current = [];
    }
    for (const line of segmentLines) {
      if (line.blank) {
        flushBlock();
        continue;
      }
      current.push(line);
    }
    flushBlock();
    if (!blocks.length) return;

    const oneLineBlocks = blocks.filter(function (item) { return item.lines.length === 1; }).length;
    const mostBlocksOneLine = oneLineBlocks > blocks.length / 2;
    const anyBlockStartsSmall = blocks.some(function (item) { return lineStartsSmall(item.lines[0]); });
    const blanksAreOrdinary = mostBlocksOneLine && anyBlockStartsSmall;

    let processed = [];
    if (blanksAreOrdinary) {
      let pending = null;
      for (const item of blocks) {
        if (!pending) pending = { type: 'block', lines: [] };
        pending.lines.push.apply(pending.lines, item.lines);
      }
      if (pending) processed.push(pending);
    } else {
      for (const item of blocks) {
        const previous = processed[processed.length - 1];
        const previousLast = previous ? previous.lines[previous.lines.length - 1] : null;
        const nextFirst = item.lines[0];
        if (previous && !nextFirst.validMarker && lineStartsSmall(nextFirst) && !lineEndsSentence(previousLast.text, nextFirst.text)) {
          previous.lines.push.apply(previous.lines, item.lines);
        } else {
          processed.push({ type: 'block', lines: item.lines.slice() });
        }
      }
    }
    for (const item of processed) processBlock(item.lines);
  }

  function processZone(zoneLines) {
    markValidListMarkers(zoneLines);
    processNormalLines(zoneLines);
  }

  const zones = [];
  let zone = [];
  for (const line of lines) {
    if (line.blank) {
      zone.push(line);
      continue;
    }
    if (line.forceKind) {
      zones.push({ type: 'lines', lines: zone });
      zone = [];
      zones.push({ type: 'forced', line: line });
      continue;
    }
    zone.push(line);
  }
  zones.push({ type: 'lines', lines: zone });
  for (const item of zones) {
    if (item.type === 'forced') pushPart(item.line.text, item.line.forceKind);
    else processZone(item.lines);
  }

  const expected = compact(lines.map(function (line) { return line.text; }).join(''));
  const actual = compact(parts.map(function (part) { return part.text; }).join(''));
  return { parts: parts, coversLetter: expected === actual };
}

module.exports = {
  buildParts,
  compact,
  normalizeLine,
  listMarkerInfo
};