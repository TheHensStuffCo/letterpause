'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { readTextString, readLetterFile } = require('../src/main/letter-input');
const { buildGuide } = require('../src/main/guide');
const { buildParts, compact } = require('../src/main/parts');
const { findFraudSignLine } = require('../src/main/fraud-signs');

const spec = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'audit-round5-expected.json'), 'utf8'));
const ROOT = path.join(__dirname, '..');
function read(rel) { return fs.readFileSync(path.join(ROOT, rel), 'utf8'); }
function guideText(text, today) { return buildGuide(readTextString(text), { today: today || spec.today }); }
function allHelp(guide) { return guide.parts.flatMap((part) => part.help.concat(part.moreHelp || [])); }
function allMarks(guide) { return guide.parts.flatMap((part) => part.marks); }

function splitWords(sentences) { return sentences.join(' ').split(/\s+/); }

function wrapByWordLimits(words, limitForLine) {
  const lines = [];
  let line = '';
  let lineIndex = 0;
  for (const word of words) {
    const limit = limitForLine(lineIndex);
    if (!line) line = word;
    else if ((line + ' ' + word).length <= limit) line += ' ' + word;
    else { lines.push(line); line = word; lineIndex += 1; }
  }
  if (line) lines.push(line);
  return lines;
}

function printedWordWidth(word) {
  let width = 0;
  for (const ch of word) {
    if (/[iljtfr]/.test(ch)) width += 1;
    else if (/[mwMW]/.test(ch)) width += 3;
    else if (/[A-Z0-9]/.test(ch)) width += 2;
    else width += 1.5;
  }
  return width;
}

function wrapByPrintedWidth(words, limit) {
  const lines = [];
  let line = '';
  let width = 0;
  for (const word of words) {
    const wordWidth = printedWordWidth(word);
    if (!line) { line = word; width = wordWidth; }
    else if (width + 1 + wordWidth <= limit) { line += ' ' + word; width += 1 + wordWidth; }
    else { lines.push(line); line = word; width = wordWidth; }
  }
  if (line) lines.push(line);
  return lines;
}

function withForcedFirstBreak(lines) {
  return lines.slice();
}

function versionsForStyle(key) {
  const sentences = spec.lineBreaks.styles[key].sentences;
  const words = splitWords(sentences);
  const first = words[0];
  const rest = words.slice(1);
  const versions = [];
  if (key === 'uneven') {
    const base = [9, 47, 13, 62, 16, 35, 54, 11];
    for (let v = 0; v < spec.lineBreaks.styles[key].versions; v += 1) {
      const lines = [first].concat(wrapByWordLimits(rest, (i) => base[(i + v) % base.length]));
      versions.push(withForcedFirstBreak(lines).join('\n'));
    }
  } else if (key === 'printedWidth') {
    for (let i = 0; i < spec.lineBreaks.styles[key].versions; i += 1) {
      const width = 140 + i * 10;
      const lines = [first].concat(wrapByPrintedWidth(rest, width));
      versions.push(withForcedFirstBreak(lines).join('\n'));
    }
  } else if (key === 'quotedEmail') {
    const prefixes = ['> ', '  > ', '> > ', ' > > '];
    for (let i = 0; i < spec.lineBreaks.styles[key].versions; i += 1) {
      const width = 24 + i * 2;
      const lines = [first].concat(wrapByWordLimits(rest, () => width));
      const prefix = prefixes[i % prefixes.length];
      versions.push(withForcedFirstBreak(lines).map((line) => prefix + line).join('\n'));
    }
  } else if (key === 'blankBetweenEveryLine') {
    for (let i = 0; i < spec.lineBreaks.styles[key].versions; i += 1) {
      const width = 20 + i * 2;
      const lines = [first].concat(wrapByWordLimits(rest, () => width));
      versions.push(withForcedFirstBreak(lines).join('\n\n'));
    }
  }
  return versions;
}

test('audit5 line breaks: exact odd-line examples and quoted lines still show markers', function () {
  for (const item of spec.lineBreaks.examples) {
    const input = readTextString(item.input);
    const built = buildParts(input.rawLines);
    assert.equal(built.coversLetter, true, item.name);
    assert.deepEqual(built.parts.map((part) => part.text), item.parts, item.name);
  }
});

for (const key of Object.keys(spec.lineBreaks.styles)) {
  test('audit5 line-break style: ' + spec.lineBreaks.styles[key].name, function () {
    const style = spec.lineBreaks.styles[key];
    const versions = versionsForStyle(key);
    assert.equal(versions.length, style.versions);
    let cut = 0;
    for (const version of versions) {
      const built = buildParts(readTextString(version).rawLines);
      assert.equal(built.coversLetter, true, key + ' covers letter');
      const parts = built.parts.map((part) => (key === 'quotedEmail' ? part.text.replace(/>/g, '') : part.text));
      for (const sentence of style.sentences) {
        const needle = compact(sentence);
        if (!parts.some((text) => compact(text).includes(needle))) cut += 1;
      }
    }
    assert.equal(cut, 0, key + ' sentences cut');
  });
}

test('audit5 date marks: bring back marks only, no help, and keep fractions out', function () {
  for (const item of spec.dates.markOnly) {
    const guide = guideText(item.text);
    const hasMark = allMarks(guide).some((mark) => mark.label === 'Date or time');
    assert.equal(hasMark, item.mark, item.text);
    assert.deepEqual(allHelp(guide), item.help, item.text);
  }
  for (const text of spec.dates.noMark) {
    const guide = guideText(text);
    assert.equal(allMarks(guide).some((mark) => mark.label === 'Date or time'), false, text);
  }
  for (const text of spec.dates.noHelp) {
    const guide = guideText(text);
    assert.deepEqual(allHelp(guide), [], text);
  }
  for (const item of spec.dates.stillHelp) {
    const guide = guideText(item.text);
    assert.deepEqual(allHelp(guide), item.help, item.text);
  }
});

test('audit5 PDF message: new wording for PDF files and txt files that start with %PDF', async function () {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wita-a5-pdf-'));
  try {
    const fake = path.join(dir, 'fake.txt');
    fs.writeFileSync(fake, spec.pdf.fakeTxt, 'utf8');
    const fromTxt = await readLetterFile(fake);
    assert.equal(fromTxt.ok, false);
    assert.equal(fromTxt.code, spec.pdf.code);
    assert.equal(fromTxt.message, spec.pdf.message);
    const fromPdf = await readLetterFile(path.join(__dirname, 'fixtures', 'letters', '11-two-page-benefits.pdf'));
    assert.equal(fromPdf.ok, false);
    assert.equal(fromPdf.code, spec.pdf.code);
    assert.equal(fromPdf.message, spec.pdf.message);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('audit5 fraud sign lines: clear requests get one general fact line per part', function () {
  const signs = spec.fraudSigns;
  for (const [key, sentences] of Object.entries(signs.positive)) {
    for (const sentence of sentences) {
      assert.equal(findFraudSignLine(sentence), signs.messages[key], sentence);
    }
  }
  for (const sentence of signs.noLine) {
    assert.equal(findFraudSignLine(sentence), '', sentence);
  }
  for (const sentence of signs.negative) {
    if (signs.positiveMustStandOut.includes(sentence)) continue;
    assert.equal(findFraudSignLine(sentence), '', sentence);
  }
  for (const sentence of signs.positiveMustStandOut) {
    assert.equal(findFraudSignLine(sentence), signs.messages.giftCards, sentence);
  }
  const guide = guideText(signs.positive.giftCards.slice(0, 2).join('\n\n') + '\n\nPlease bring your insurance card.');
  const lines = guide.parts.map((part) => part.fraudSign);
  assert.ok(lines.includes(signs.messages.giftCards));
  assert.ok(lines.includes(''));
  const clean = guideText('Please bring your insurance card to the front desk.');
  assert.deepEqual(clean.parts.map((part) => part.fraudSign), ['']);
});

test('audit5 fraud sign lines: zero false alarms on 60 ordinary sentences', function () {
  let falseAlarms = 0;
  for (const sentence of spec.fraudSigns.ordinary) {
    if (findFraudSignLine(sentence)) falseAlarms += 1;
  }
  assert.equal(falseAlarms, 0, 'false alarms: ' + falseAlarms);
  assert.ok(spec.fraudSigns.ordinary.length >= 60);
});

test('audit5 trick questions screen and result wording are present', function () {
  const signs = spec.fraudSigns;
  const html = read('src/renderer/index.html');
  const app = read('src/renderer/app.js');
  const combined = html + '\n' + app + '\n' + read('src/main/fraud-signs.js');
  for (const text of [signs.title].concat(signs.questions).concat(signs.answers).concat([signs.skipLabel, signs.resultStop, signs.resultAllNo])) {
    assert.ok(combined.includes(text), 'missing text: ' + text);
  }
  for (const message of Object.values(signs.messages)) assert.ok(combined.includes(message), 'missing sign line: ' + message);
  assert.ok(html.includes('>Yes<'));
  assert.ok(html.includes('>No<'));
  assert.ok(html.includes('>I\'m not sure<'));
  assert.ok(html.includes('>Skip<'));
  assert.ok(app.includes('trick'));
});