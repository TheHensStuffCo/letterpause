'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { readTextString, paragraphStarts } = require('../src/main/letter-input');
const { buildGuide } = require('../src/main/guide');
const fixture = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'line-joins-expected.json'), 'utf8'));

function guideFor(letter) {
  const input = readTextString(letter.text);
  if (letter.html !== null && letter.html !== undefined) input.copiedParagraphs = paragraphStarts(letter.html);
  return buildGuide(input, { today: fixture.today });
}

for (const letter of fixture.letters) {
  test('line joins ' + letter.id + ': ' + letter.name, function () {
    const guide = guideFor(letter);
    assert.equal(guide.coversLetter, true, letter.name + ' covers letter');
    const actual = guide.parts.map((part) => part.text);
    if (letter.knownLimit) {
      assert.ok(letter.knownLimit.includes('Known limit'), 'known limit note present');
      assert.deepEqual(actual, letter.actualParts, letter.name + ' (known limit, not fixed)');
      assert.notDeepEqual(letter.expectedParts, letter.actualParts, letter.name + ' expected answer is still the target');
      return;
    }
    assert.deepEqual(actual, letter.expectedParts, letter.name);
  });
}