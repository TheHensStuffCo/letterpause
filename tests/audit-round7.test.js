'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { readTextString } = require('../src/main/letter-input');
const { buildParts, compact } = require('../src/main/parts');
const { findFraudSignLine } = require('../src/main/fraud-signs');

const spec = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'audit-round7-expected.json'), 'utf8'));

function wrapLineWords(words, limitForLine) {
  const lines = [];
  let line = '';
  let lineIndex = 0;
  for (const word of words) {
    const limit = limitForLine(lineIndex);
    if (!line) line = word;
    else if ((line + ' ' + word).length <= limit) line += ' ' + word;
    else {
      lines.push(line);
      line = word;
      lineIndex += 1;
    }
  }
  if (line) lines.push(line);
  return lines;
}

function wrappedLetterLines(letter, width) {
  const out = [];
  for (const sourceLine of letter.input.split('\n')) {
    if (!sourceLine.trim()) {
      out.push('');
      continue;
    }
    const lines = wrapLineWords(sourceLine.trim().split(/\s+/), () => width);
    out.push.apply(out, lines);
  }
  return out;
}

function unevenLetterLines(letter, version) {
  const base = [9, 47, 13, 62, 16, 35, 54, 11];
  const out = [];
  let offset = version;
  for (const sourceLine of letter.input.split('\n')) {
    if (!sourceLine.trim()) {
      out.push('');
      continue;
    }
    const lines = wrapLineWords(sourceLine.trim().split(/\s+/), (index) => base[(index + offset) % base.length]);
    out.push.apply(out, lines);
    offset += 3;
  }
  return out;
}

function quoteLines(lines) {
  return lines.map((line) => (line.trim() ? '> ' + line : ''));
}

function blankBetweenLines(lines) {
  return lines.filter((line) => line.trim() !== '');
}

function letterVersions(letter) {
  const versions = [];
  const original = letter.input.split('\n');
  versions.push({ style: 'unwrapped', name: 'unwrapped', text: original.join('\n'), exact: true });
  for (let width = 24; width <= 80; width += 1) {
    versions.push({ style: 'wrapped', name: 'wrapped ' + width, text: wrappedLetterLines(letter, width).join('\n') });
  }
  versions.push({ style: 'quoted', name: 'quoted unwrapped', text: quoteLines(original).join('\n') });
  for (let width = 24; width <= 80; width += 1) {
    versions.push({ style: 'quoted', name: 'quoted wrapped ' + width, text: quoteLines(wrappedLetterLines(letter, width)).join('\n') });
  }
  for (let version = 0; version < 24; version += 1) {
    versions.push({ style: 'uneven', name: 'uneven ' + version, text: unevenLetterLines(letter, version).join('\n') });
  }
  versions.push({ style: 'blank', name: 'blank unwrapped', text: blankBetweenLines(original).join('\n\n') });
  for (let width = 24; width <= 80; width += 1) {
    versions.push({ style: 'blank', name: 'blank wrapped ' + width, text: blankBetweenLines(wrappedLetterLines(letter, width)).join('\n\n') });
  }
  return versions;
}

function sentenceEndsInPart(part) {
  const text = part.replace(/^\s*(?:>\s*)*[-*\u2022\u2013\u2014]\s+/, '').replace(/^\s*(?:>\s*)*\(?\d{1,3}[.)]\s+/, '');
  return (text.match(/[.!?](?=\s|$)/g) || []).length;
}

for (const [id, letter] of Object.entries(spec.letters)) {
  test('audit7 whole letter: ' + letter.name, function () {
    const versions = letterVersions(letter);
    assert.equal(versions.length, letter.versions, id + ' versions');
    const expectedCompact = letter.parts.map((part) => compact(part));
    for (const version of versions) {
      const built = buildParts(readTextString(version.text).rawLines);
      assert.equal(built.coversLetter, true, id + ' ' + version.name + ' covers letter');
      if (version.exact) {
        assert.deepEqual(built.parts.map((part) => part.text), letter.parts, id + ' unwrapped parts');
        const longest = Math.max.apply(null, built.parts.map((part) => part.text.trim().split(/\s+/).length));
        assert.equal(longest, letter.longestWords, id + ' longest part words');
        for (const part of built.parts) {
          assert.ok(sentenceEndsInPart(part.text) <= 1, id + ' normal part has one sentence: ' + part);
        }
      } else {
        const actualCompact = built.parts.map((part) => compact(part.text.replace(/>/g, '')));
        assert.deepEqual(actualCompact, expectedCompact, id + ' ' + version.name + ' parts');
      }
    }
  });
}

test('audit7 double-spaced text follows the blank-line rule', function () {
  for (const item of spec.doubleSpaced) {
    const built = buildParts(readTextString(item.input).rawLines);
    assert.equal(built.coversLetter, true, item.input);
    assert.deepEqual(built.parts.map((part) => part.text), item.parts, item.input);
  }
});

test('audit7 gift cards include named card brands and avoid ordinary card or TV wording', function () {
  for (const sentence of spec.fraud.positives) {
    assert.equal(findFraudSignLine(sentence), spec.fraud.giftCardsMessage, sentence);
  }
  for (const sentence of spec.fraud.negatives) {
    assert.equal(findFraudSignLine(sentence), '', sentence);
  }
  assert.ok(typeof spec.fraud.computerMessage === 'string');
});