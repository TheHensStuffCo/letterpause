'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { readTextString } = require('../src/main/letter-input');
const { buildParts } = require('../src/main/parts');
const { findFraudSignLine } = require('../src/main/fraud-signs');
const spec = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'audit-round8-expected.json'), 'utf8'));
function checkParts(item) {
  const built = buildParts(readTextString(item.input).rawLines);
  assert.equal(built.coversLetter, true, item.name + ' covers letter');
  assert.deepEqual(built.parts.map((part) => part.text), item.parts, item.name);
}
test('audit8 blank line ends a part except before a small letter without a sentence end', function () {
  for (const item of spec.blankLine) checkParts(item);
});
test('audit8 a letter with a blank line between every line keeps its joining rules', function () {
  for (const item of spec.blankEveryLine) checkParts(item);
});
test('audit8 gift card brands need the word gift except Google Play and Steam', function () {
  for (const sentence of spec.fraud.positives) {
    assert.equal(findFraudSignLine(sentence), spec.fraud.giftCardsMessage, sentence);
  }
  for (const sentence of spec.fraud.negatives) {
    assert.equal(findFraudSignLine(sentence), '', sentence);
  }
});
