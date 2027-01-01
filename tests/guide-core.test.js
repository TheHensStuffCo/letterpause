'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { readTextString, readLetterFile } = require('../src/main/letter-input');
const { buildGuide } = require('../src/main/guide');
const { HARD_WORDS } = require('../src/main/hard-words');

const FIXTURE_DIR = path.join(__dirname, 'fixtures', 'letters');
const TODAY = '2026-12-25';

function wrap40(text) {
  return text.replace(/\r\n/g, '\n').split('\n').map(function (line) {
    if (!line.trim()) return '';
    const rows = [];
    let row = '';
    for (const word of line.trim().split(/\s+/)) {
      if (!row) row = word;
      else if ((row + ' ' + word).length <= 40) row += ' ' + word;
      else {
        rows.push(row);
        row = word;
      }
    }
    if (row) rows.push(row);
    return rows.join('\n');
  }).join('\n');
}

function compact(text) {
  return String(text || '').replace(/\s+/g, '');
}

function signature(guide) {
  return guide.parts.map(function (part) {
    return {
      text: part.text,
      kind: part.kind,
      marks: part.marks.map(function (mark) { return mark.id; }),
      help: part.help
    };
  }).concat([guide.careful.parts]);
}

test('every part of every letter is shown once, in order, unchanged, even when wrapped', async function () {
  const files = fs.readdirSync(FIXTURE_DIR).filter((name) => /\.(txt|pdf)$/i.test(name)).sort();
  for (const name of files) {
    const input = await readLetterFile(path.join(FIXTURE_DIR, name));
    if (!input.ok) continue;
    const source = compact(input.rawLines.map((line) => line.text).join(''));
    const plain = buildGuide(input, { today: TODAY });
    assert.equal(plain.coversLetter, true, name);
    assert.equal(compact(plain.parts.map((part) => part.text).join('')), source, name);
    if (name.endsWith('.txt')) {
      const raw = fs.readFileSync(path.join(FIXTURE_DIR, name), 'utf8');
      const wrapped = buildGuide(readTextString(wrap40(raw)), { today: TODAY });
      assert.equal(wrapped.coversLetter, true, name + ' wrapped coverage');
      assert.equal(compact(wrapped.parts.map((part) => part.text).join('')), source, name + ' wrapped text');
    }
  }
});

test('marks cover may-ask, says-do-not, date/time, money, and phone with exact bold words', function () {
  const text = 'Please pay $45.00 by January 8, 2027. Do not send cash. Call 555-0142.';
  const guide = buildGuide(readTextString(text), { today: TODAY });
  const marks = guide.parts[0].marks || guide.parts.find((part) => part.text.includes('Please pay')).marks;
  const labels = marks.map((mark) => mark.label);
  assert.ok(labels.includes('May ask you to do something'));
  assert.ok(labels.includes('Money'));
  assert.ok(labels.includes('Date or time'));
  const sentencePart = guide.parts.find((part) => part.text.includes('Please pay $45.00 by January 8, 2027.'));
  assert.ok(sentencePart.marks.some((mark) => mark.label === 'May ask you to do something'));
  const notPart = guide.parts.find((part) => part.text.includes('Do not send cash.'));
  const noMark = notPart.marks.find((mark) => mark.label === "Has a 'not' in it. Read with care.");
  assert.equal(notPart.text.slice(noMark.spans[0].start, noMark.spans[0].end), 'not');
  const phonePart = guide.parts.find((part) => part.text.includes('Call 555-0142.'));
  const phoneMark = phonePart.marks.find((mark) => mark.label === 'Phone or fax');
  assert.equal(phonePart.text.slice(phoneMark.spans[0].start, phoneMark.spans[0].end), '555-0142');
});

test('questions such as Already paid and Need to reschedule get no ask mark', function () {
  const guide = buildGuide(readTextString('Already paid?\nNeed to reschedule?'), { today: TODAY });
  for (const part of guide.parts) {
    assert.ok(!part.marks.some((mark) => mark.id === 'ask'), part.text);
  }
});

test('date help uses weekday, in days, past, and missing year wording', function () {
  const guide = buildGuide(readTextString('Pay by January 8, 2027.\nThe party is on January 8.'), { today: TODAY });
  assert.ok(guide.parts[0].help.includes('January 8, 2027 is a Friday, in 14 days.'));
  assert.deepEqual(guide.parts[1].help, []);
  const past = buildGuide(readTextString('This was due December 1, 2026.'), { today: TODAY });
  assert.ok(past.parts[0].help.includes('December 1, 2026 is a Tuesday. This day has passed.'));
});

test('date sums are gone; a within phrase keeps its mark and gives no date sum help', function () {
  for (const text of ['Notice date: December 14, 2026\nPlease reply within 30 days of the notice date.', 'Reply within thirty-five days.', 'Reply within 10 business days.']) {
    const guide = buildGuide(readTextString(text), { today: TODAY });
    assert.ok(!guide.parts.some((part) => part.help.some((line) => /Call to check|days after/.test(line))), text);
  }
  const phrase = buildGuide(readTextString('Please reply within 30 days.'), { today: TODAY });
  assert.ok(phrase.parts[0].marks.some((mark) => mark.id === 'date-time'));
});

test('hard words stay unchanged in the letter and only safe entries give help', function () {
  assert.equal(HARD_WORDS.length, 35);
  const guide = buildGuide(readTextString('The plaintiff filed a subpoena.'), { today: TODAY });
  const help = guide.parts.flatMap((part) => part.help);
  assert.ok(help.includes('Plaintiff can mean the person or group that starts a court case.'));
  assert.ok(help.includes('Subpoena can mean a court order to give evidence or appear.'));
  assert.ok(guide.parts.some((part) => part.text === 'The plaintiff filed a subpoena.'));
  const plain = buildGuide(readTextString('Dinner is served to the patient in the room.'), { today: TODAY });
  assert.deepEqual(plain.parts.flatMap((part) => part.help), []);
});

