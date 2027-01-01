'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { readTextString } = require('../src/main/letter-input');
const { buildGuide } = require('../src/main/guide');
const { buildParts, compact } = require('../src/main/parts');
const { findFraudSignLine, FRAUD_SIGN_MESSAGES } = require('../src/main/fraud-signs');

const spec = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'audit-round6-expected.json'), 'utf8'));
const ROOT = path.join(__dirname, '..');
function read(rel) { return fs.readFileSync(path.join(ROOT, rel), 'utf8'); }
function guideText(text) { return buildGuide(readTextString(text), { today: spec.today }); }
function allHelp(guide) { return guide.parts.flatMap((part) => part.help.concat(part.moreHelp || [])); }
function allMarks(guide) { return guide.parts.flatMap((part) => part.marks); }

function wrapItem(marker, text, limitForLine) {
  const words = text.split(/\s+/).filter(Boolean);
  const lines = [];
  let line = marker + ' ' + (words[0] || '');
  let lineIndex = 0;
  for (let i = 1; i < words.length; i += 1) {
    const limit = typeof limitForLine === 'function' ? limitForLine(lineIndex) : limitForLine;
    if ((line + ' ' + words[i]).length <= limit) line += ' ' + words[i];
    else {
      lines.push(line);
      line = words[i];
      lineIndex += 1;
    }
  }
  if (line) lines.push(line);
  return lines;
}

function plainLines(style, width) {
  const lines = [];
  for (const item of style.items) {
    const wrapped = width ? wrapItem(item.marker, item.text, width) : [item.marker + ' ' + item.text];
    lines.push.apply(lines, wrapped);
  }
  return lines;
}

function unevenLines(style, version) {
  const base = [9, 47, 13, 62, 16, 35, 54, 11];
  const lines = [];
  for (const item of style.items) {
    const wrapped = wrapItem(item.marker, item.text, (index) => base[(index + version) % base.length]);
    lines.push.apply(lines, wrapped);
  }
  return lines;
}

function listVersions(style) {
  const versions = [];
  versions.push({ name: 'unwrapped', text: plainLines(style).join('\n'), quoted: false });
  for (let width = 24; width <= 80; width += 1) {
    versions.push({ name: 'wrapped ' + width, text: plainLines(style, width).join('\n'), quoted: false });
  }
  versions.push({ name: 'quoted unwrapped', text: plainLines(style).map((line) => '> ' + line).join('\n'), quoted: true });
  for (let width = 24; width <= 80; width += 1) {
    versions.push({ name: 'quoted wrapped ' + width, text: plainLines(style, width).map((line) => '> ' + line).join('\n'), quoted: true });
  }
  for (let version = 0; version < 24; version += 1) {
    versions.push({ name: 'uneven ' + version, text: unevenLines(style, version).join('\n'), quoted: false });
  }
  versions.push({ name: 'blank unwrapped', text: plainLines(style).join('\n\n'), quoted: false });
  for (let width = 24; width <= 80; width += 1) {
    versions.push({ name: 'blank wrapped ' + width, text: plainLines(style, width).join('\n\n'), quoted: false });
  }
  return versions;
}

test('audit6 list cases: wrapped markers, nested lists, quotes, and single markers', function () {
  for (const item of spec.lists.cases) {
    const input = readTextString(item.input);
    const built = buildParts(input.rawLines);
    assert.equal(built.coversLetter, true, item.name);
    assert.deepEqual(built.parts.map((part) => part.text), item.parts, item.name);
  }
});

for (const key of Object.keys(spec.lists.styles)) {
  test('audit6 list style: ' + spec.lists.styles[key].name, function () {
    const style = spec.lists.styles[key];
    const versions = listVersions(style);
    assert.equal(versions.length, style.versions, style.name + ' versions');
    const expected = style.items.map((item) => compact(item.marker + ' ' + item.text));
    let broken = 0;
    for (const version of versions) {
      const built = buildParts(readTextString(version.text).rawLines);
      assert.equal(built.coversLetter, true, style.name + ' ' + version.name + ' covers letter');
      const actual = built.parts.map((part) => compact(part.text.replace(/>/g, '')));
      for (let i = 0; i < expected.length; i += 1) {
        if (actual[i] !== expected[i]) broken += 1;
      }
      if (actual.length !== expected.length) broken += Math.abs(actual.length - expected.length);
    }
    assert.equal(broken, 0, style.name + ' list items broken');
  });
}

test('audit6 quoted email ignores quote marks before abbreviations and sentence ends', function () {
  for (const item of spec.quoted.cases) {
    const input = readTextString(item.input);
    const built = buildParts(input.rawLines);
    assert.equal(built.coversLetter, true, item.input);
    assert.deepEqual(built.parts.map((part) => part.text), item.parts, item.input);
  }
});

test('audit6 line connectors join than, within, until, before, after, least, most, and about', function () {
  for (const item of spec.quoted.connectors) {
    const input = readTextString(item.input);
    const built = buildParts(input.rawLines);
    assert.equal(built.coversLetter, true, item.input);
    assert.deepEqual(built.parts.map((part) => part.text), item.parts, item.input);
  }
});

test('audit6 fraud signs: keep five kinds, remove codes and secrets, and catch the store gift-card request', function () {
  const fraud = spec.fraud;
  assert.deepEqual(Object.keys(FRAUD_SIGN_MESSAGES).sort(), Object.keys(fraud.messages).sort());
  for (const [key, sentences] of Object.entries(fraud.positive)) {
    for (const sentence of sentences) assert.equal(findFraudSignLine(sentence), fraud.messages[key], sentence);
  }
  assert.ok(fraud.positive.giftCards.includes('Go to the store and buy three $200 gift cards today.'));
  for (const sentence of fraud.removedKinds) assert.equal(findFraudSignLine(sentence), '', sentence);
});

test('audit6 fraud signs: zero false alarms on 41 tricky ordinary sentences', function () {
  let falseAlarms = 0;
  for (const sentence of spec.fraud.trickyOrdinary) {
    if (findFraudSignLine(sentence)) falseAlarms += 1;
  }
  assert.equal(falseAlarms, 0, 'false alarms: ' + falseAlarms);
  assert.equal(spec.fraud.trickyOrdinary.length, 41);
  const html = read('src/renderer/index.html');
  const app = read('src/renderer/app.js');
  assert.ok((html + '\n' + app).includes(spec.fraud.title));
  assert.ok((html + '\n' + app).includes(spec.fraud.resultStop));
  assert.ok((html + '\n' + app).includes(spec.fraud.resultAllNo));
});

test('audit6 trick screens have Back on every question and on the result', function () {
  const html = read('src/renderer/index.html');
  const app = read('src/renderer/app.js');
  const start = html.indexOf('id="trick-screen"');
  const resultStart = html.indexOf('id="trick-result-screen"');
  const end = html.indexOf('id="done-screen"');
  const questionHtml = html.slice(start, resultStart);
  const resultHtml = html.slice(resultStart, end);
  assert.ok(questionHtml.includes('id="' + spec.trick.questionBackId + '"'), 'question back id');
  assert.ok(questionHtml.includes('>' + spec.trick.backLabel + '<'), 'question back label');
  assert.ok(resultHtml.includes('id="' + spec.trick.resultBackId + '"'), 'result back id');
  assert.ok(resultHtml.includes('>' + spec.trick.backLabel + '<'), 'result back label');
  assert.ok(app.includes(spec.trick.questionBackId));
  assert.ok(app.includes(spec.trick.resultBackId));
});

test('audit6 small: new date marks without help and fraud line font size grows from 24px', function () {
  for (const item of spec.small.dates) {
    const guide = guideText(item.text);
    assert.equal(allMarks(guide).some((mark) => mark.label === 'Date or time'), item.mark, item.text);
    assert.deepEqual(allHelp(guide), item.help, item.text);
  }
  const css = read('src/renderer/styles.css');
  const blocks = css.match(/\.part-fraud\s*\{[^}]*\}/g) || [];
  assert.ok(blocks.length >= 1);
  assert.match(blocks[0], /font-size:\s*max\(24px,\s*calc\(var\(--card-font\)/);
  for (const block of blocks) {
    const match = /font-size:\s*([^;]+);/.exec(block);
    if (!match) continue;
    if (/px/.test(match[1]) && !/max\(24px/.test(match[1])) {
      assert.ok(Number(match[1].replace(/px/g, '')) >= 24, 'fraud font stays at least 24px: ' + match[1]);
    }
  }
});