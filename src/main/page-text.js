'use strict';

// Turns the words found on a picture into lines of text, and finds the words a person should check on the paper.

const { paragraphKey } = require('./paragraph-key');

const LOW_CONFIDENCE = 75;
const LOW_CONFIDENCE_ALONE = 90;
const NOISE_CONFIDENCE = 30;
const READABLE_CONFIDENCE = 70;
const MIN_WORDS = 3;
const COLUMN_GAP = 3;
// Windows can see words that the main reader lost, such as half a page in a shadow.
const SMALLEST_SHARE = 0.8;
// With this many doubtful words, such as in a blurred picture, some wrong words are not marked either.
const MOST_DOUBTFUL = 0.25;
const FEW_DOUBTFUL = 8;

function numbersIn(text) {
  return String(text || '').match(/-?\$?\d(?:[\d.,/:-]*\d)?/g) || [];
}

function countNots(text) {
  return (String(text || '').match(/\bnot\b|n['\u2019]t\b/gi) || []).length;
}

function groupLines(words) {
  const lines = [];
  for (const word of words) {
    const last = lines[lines.length - 1];
    if (last && last.id === word.line) last.words.push(word);
    else lines.push({ id: word.line, paragraph: word.paragraph, words: [word] });
  }
  return lines;
}

// A mark on the paper, such as a fold or part of a logo, can look like a line of nonsense letters.
function isNoise(line) {
  return line.words.every((word) => word.confidence < NOISE_CONFIDENCE || !/[\p{L}\p{N}]/u.test(word.text));
}

// "$28.56" read as "$2856" is the same number read wrong. "4" and "$35.00" are two different things.
function looksAlike(one, other) {
  const a = one.replace(/\D/g, '');
  const b = other.replace(/\D/g, '');
  if (Math.abs(a.length - b.length) > 1) return false;
  let same = 0;
  while (same < a.length && a[same] === b[same]) same += 1;
  let end = 0;
  while (end < Math.min(a.length, b.length) - same && a[a.length - 1 - end] === b[b.length - 1 - end]) end += 1;
  return (same + end) * 2 >= Math.max(a.length, b.length);
}

function edges(line) {
  return {
    left: Math.min(...line.words.map((word) => word.x)),
    right: Math.max(...line.words.map((word) => word.x + word.w)),
    height: Math.max(...line.words.map((word) => word.h))
  };
}

// A row of a bill or a table: the amount stands far from its label.
function hasColumns(line) {
  const wide = edges(line).height * COLUMN_GAP;
  return line.words.some((word, index) => index > 0 && word.x - (line.words[index - 1].x + line.words[index - 1].w) > wide);
}

// A line goes on from the line above only when its first word had no room left there.
function startsNew(lines, index) {
  const line = lines[index];
  const above = lines[index - 1];
  if (!above || above.paragraph !== line.paragraph) return true;
  if (hasColumns(line) || hasColumns(above)) return true;
  const right = Math.max(...lines.filter((item) => item.paragraph === line.paragraph).map((item) => edges(item).right));
  return edges(above).right + line.words[0].w + edges(line).height < right;
}

// secondWords is what Windows read on the same page, or null when it could not read it.
function buildPage(words, confidence, secondWords) {
  const lines = groupLines(Array.isArray(words) ? words : []).filter((line) => !isNoise(line));
  const kept = lines.flatMap((line) => line.words);
  if (kept.length < MIN_WORDS || confidence < READABLE_CONFIDENCE) return { readable: false, text: '', starts: [], words: [], notes: [], missed: [] };

  const secondTexts = Array.isArray(secondWords) && secondWords.length ? secondWords.map((word) => word.text) : null;
  const second = secondTexts && secondTexts.join(' ');
  if (secondTexts && kept.length < secondTexts.length * SMALLEST_SHARE) return { readable: false, text: '', starts: [], words: [], notes: [], missed: [] };
  const left = new Map();
  for (const number of second === null ? [] : numbersIn(second)) left.set(number, (left.get(number) || 0) + 1);
  const wrong = [];
  for (const word of kept) {
    const numbers = numbersIn(word.text);
    word.check = word.confidence < LOW_CONFIDENCE || (second === null && numbers.length > 0 && word.confidence < LOW_CONFIDENCE_ALONE);
    for (const number of second === null ? [] : numbers) {
      if (left.get(number) > 0) left.set(number, left.get(number) - 1);
      else if (!takeCutNumber(secondTexts, number, left)) {
        word.check = true;
        wrong.push(number);
      }
    }
  }
  const doubtful = kept.filter((word) => word.check).length;
  if (doubtful > FEW_DOUBTFUL && doubtful > kept.length * MOST_DOUBTFUL) return { readable: false, text: '', starts: [], words: [], notes: [], missed: [] };
  const notes = [];
  const missed = [];
  for (const [number, count] of left) {
    for (let i = 0; i < count; i += 1) {
      const at = wrong.findIndex((item) => looksAlike(item, number));
      if (at >= 0) wrong.splice(at, 1);
      else missed.push(number);
    }
  }
  if (missed.length) notes.push('number');
  if (second === null) notes.push('alone');
  else if (countNots(second) > countNots(kept.map((word) => word.text).join(' '))) notes.push('not');

  const text = [];
  const starts = [];
  lines.forEach(function (line, index) {
    const words = line.words.map((word) => word.text).join(' ');
    if (startsNew(lines, index)) {
      text.push('');
      // A line in small letters goes on from the line above, even after a gap.
      if (!/^[^\p{L}\p{N}]*\p{Ll}/u.test(words)) starts.push(paragraphKey(words));
    }
    text.push(words);
  });
  return { readable: true, text: text.join('\n'), starts: starts, words: kept, notes: notes, missed: missed };
}

// Windows can cut one number in two, such as "$1," and "284.50". Together they are the same number.
// The cut must be at a mark inside the number, so "10 20" is never taken for "1020".
function takeCutNumber(words, number, left) {
  for (let i = 0; i + 1 < words.length; i += 1) {
    if (!/[.,/:-]$/.test(words[i]) && !/^[.,/:-]/.test(words[i + 1])) continue;
    if (!numbersIn(words[i] + words[i + 1]).includes(number)) continue;
    const pieces = numbersIn(words[i]).concat(numbersIn(words[i + 1]));
    if (pieces.length !== 2 || !pieces.every((piece) => left.get(piece) > 0)) continue;
    for (const piece of pieces) left.set(piece, left.get(piece) - 1);
    return true;
  }
  return false;
}

function compactLength(text) {
  return String(text || '').replace(/\s+/g, '').length;
}

// Finds which words on the paper belong to each part. The parts hold every word once, in order.
function wordsForParts(parts, pages) {
  const all = [];
  let at = 0;
  pages.forEach(function (page, pageIndex) {
    for (const word of page.words) {
      const size = compactLength(word.text);
      all.push({ word: word, page: pageIndex, start: at, end: at + size });
      at += size;
    }
  });
  if (parts.reduce((sum, part) => sum + compactLength(part.text), 0) !== at) return null;
  let partStart = 0;
  let first = 0;
  return parts.map(function (part) {
    const partEnd = partStart + compactLength(part.text);
    while (first < all.length && all[first].end <= partStart) first += 1;
    const found = [];
    for (let i = first; i < all.length && all[i].start < partEnd; i += 1) found.push(all[i]);
    const checks = [];
    let cursor = 0;
    for (const item of found) {
      if (!item.word.check) continue;
      const start = part.text.indexOf(item.word.text, cursor);
      if (start < 0) continue;
      cursor = start + item.word.text.length;
      checks.push({ start: start, end: cursor, text: item.word.text });
    }
    partStart = partEnd;
    const boxes = [];
    for (const item of found) {
      const word = item.word;
      let box = boxes[boxes.length - 1];
      if (!box || box.page !== item.page) {
        box = { page: item.page, left: word.x, top: word.y, right: word.x + word.w, bottom: word.y + word.h };
        boxes.push(box);
      }
      box.left = Math.min(box.left, word.x);
      box.top = Math.min(box.top, word.y);
      box.right = Math.max(box.right, word.x + word.w);
      box.bottom = Math.max(box.bottom, word.y + word.h);
    }
    return { checks: checks, boxes: boxes };
  });
}

module.exports = { buildPage, wordsForParts, numbersIn };
