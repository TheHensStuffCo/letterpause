'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { readTextString, htmlHasParagraphs } = require('../src/main/letter-input');
const { buildParts } = require('../src/main/parts');
const spec = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'audit-round10-expected.json'), 'utf8'));
test('round ten Word paragraphs keep each line apart only with copied paragraphs', function () {
  assert.ok(spec.wordParagraphs.length >= 12);
  for (const item of spec.wordParagraphs) {
    const input = readTextString(item.input);
    const withParagraphs = buildParts(input.rawLines, { copiedParagraphs: true });
    assert.equal(withParagraphs.coversLetter, true, item.name + ' paragraphs covers letter');
    assert.deepEqual(withParagraphs.parts.map((part) => part.text), item.paragraphParts, item.name + ' paragraphs');
    const withoutParagraphs = buildParts(input.rawLines, { copiedParagraphs: false });
    assert.equal(withoutParagraphs.coversLetter, true, item.name + ' lines covers letter');
    assert.deepEqual(withoutParagraphs.parts.map((part) => part.text), item.lineParts, item.name + ' lines');
    const noOptions = buildParts(input.rawLines);
    assert.deepEqual(noOptions.parts.map((part) => part.text), item.lineParts, item.name + ' no html');
  }
});
test('round ten quoted email blank > lines separate parts and keep marks', function () {
  assert.ok(spec.quoted.length >= 4);
  for (const item of spec.quoted) {
    const built = buildParts(readTextString(item.input).rawLines);
    assert.equal(built.coversLetter, true, item.name + ' covers letter');
    assert.deepEqual(built.parts.map((part) => part.text), item.parts, item.name);
  }
});
test('round ten HTML paragraph detection checks tags only', function () {
  for (const item of spec.htmlTags) {
    assert.equal(htmlHasParagraphs(item.html), item.paragraphs, item.name);
  }
});
