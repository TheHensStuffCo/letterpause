'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { readTextString, readLetterFile } = require('../src/main/letter-input');
const { buildGuide } = require('../src/main/guide');

const FIXTURE_DIR = path.join(__dirname, 'fixtures', 'letters');
const expected = JSON.parse(fs.readFileSync(path.join(FIXTURE_DIR, 'expected.json'), 'utf8'));

function compact(text) { return String(text || '').replace(/\s+/g, ''); }

async function guideFor(entry) {
  const file = path.join(FIXTURE_DIR, entry.file);
  const input = entry.file.endsWith('.pdf') ? await readLetterFile(file) : readTextString(fs.readFileSync(file, 'utf8'));
  return { input: input, guide: input.ok ? buildGuide(input, { today: expected.today }) : null };
}

test('all 46 letters have expected parts, marks, and help', function () {
  const names = Object.keys(expected.letters);
  assert.equal(names.length, 46);
  const newNames = names.filter((name) => /^(3[7-9]|4[0-6])-/.test(name));
  assert.equal(newNames.length, 10, 'ten new letters in new styles');
  for (const name of names) {
    const entry = expected.letters[name];
    assert.ok(fs.existsSync(path.join(FIXTURE_DIR, entry.file)), name);
    assert.ok(Array.isArray(entry.parts) || entry.error, name);
  }
});

for (const [name, entry] of Object.entries(expected.letters)) {
  test('expected parts, marks, and help: ' + name, async function () {
    const result = await guideFor(entry);
    if (entry.error) {
      assert.equal(result.input.ok, false, name);
      assert.equal(result.input.code, entry.error.code, name);
      assert.equal(result.input.message, entry.error.message, name);
      return;
    }
    assert.equal(result.input.ok, true, name);
    const guide = result.guide;
    assert.equal(guide.coversLetter, true, name + ' covers the whole letter');
    assert.equal(compact(guide.parts.map((part) => part.text).join('')), compact(result.input.rawLines.map((line) => line.text).join('')), name + ' unchanged');
    assert.deepEqual(guide.parts.map((part) => ({
      text: part.text,
      marks: part.marks.map((mark) => mark.label),
      help: part.help.slice(),
      moreHelp: (part.moreHelp || []).slice()
    })), entry.parts, name);
    assert.deepEqual(guide.warnings, entry.warnings, name + ' warnings');
  });
}

test('mark count across all letters: missed and extra against expected', async function () {
  let missed = 0;
  let extra = 0;
  for (const entry of Object.values(expected.letters)) {
    const result = await guideFor(entry);
    if (!result.guide) continue;
    result.guide.parts.forEach(function (part, index) {
      const actual = part.marks.map((mark) => mark.label);
      const wanted = entry.parts[index].marks;
      for (const label of wanted) if (!actual.includes(label)) missed += 1;
      for (const label of actual) if (!wanted.includes(label)) extra += 1;
    });
  }
  assert.equal(missed, 0, 'missed marks');
  assert.equal(extra, 0, 'extra marks');
});