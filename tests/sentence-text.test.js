'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { splitSentenceText, endsWithSentenceEnd } = require('../src/main/sentence-text');

test('splitting does not break at ext., Dr., a.m., No., or a decimal point', function () {
  const pieces = splitSentenceText('Call Dr. Lee at 555-0142 ext. 24 at 8:00 a.m. No. 5 costs $12.50 today.');
  assert.equal(pieces.length, 1);
  assert.match(pieces[0], /ext\. 24/);
  assert.match(pieces[0], /a\.m\./);
  assert.match(pieces[0], /\$12\.50/);
  assert.equal(endsWithSentenceEnd('Dr.'), false);
  assert.equal(endsWithSentenceEnd('today.'), true);
});

test('one long sentence stays one sentence piece', function () {
  const text = 'Please send ' + Array.from({ length: 70 }, (_, i) => 'word' + i).join(' ') + ' by January 8, 2027.';
  const pieces = splitSentenceText(text);
  assert.equal(pieces.length, 1);
  assert.equal(pieces[0], text);
});