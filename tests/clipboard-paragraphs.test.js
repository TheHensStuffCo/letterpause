'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const electronPath = require('electron');
const helperPath = path.join(__dirname, 'helpers', 'clipboard-electron.js');
const spec = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'audit-round10-expected.json'), 'utf8'));

const run = spawnSync(electronPath, [helperPath], {
  encoding: 'utf8',
  windowsHide: true,
  timeout: 60000,
  env: Object.assign({}, process.env, { WITA_CLIPBOARD_TEST: '1', WITA_CLIPBOARD_EXTRA: '1' })
});

const output = ((run.stdout || '') + '\n' + (run.stderr || '')).split(/\r?\n/);
const resultLine = output.find((line) => line.startsWith('CLIPBOARD_RESULT='));
let result = null;
if (resultLine) {
  try { result = JSON.parse(resultLine.slice('CLIPBOARD_RESULT='.length)); } catch (_error) { result = null; }
}

function results() {
  assert.ok(result, 'clipboard paragraphs check did not report a result (exit ' + run.status + ')');
  assert.ok(!result.error, 'clipboard paragraphs check error: ' + result.error);
  return result;
}

test('paragraph HTML separates Word paragraphs and does not leak HTML to the guide', function () {
  const item = spec.wordParagraphs[0];
  const copied = results().paragraphHtml;
  assert.equal(copied.ok, true);
  assert.equal(copied.coversLetter, true);
  assert.deepEqual(copied.parts, item.paragraphParts);
  assert.equal(copied.htmlLeaked, false);
});

test('line-break HTML and no HTML keep the earlier 18f63c9 parts', function () {
  const item = spec.wordParagraphs[0];
  const lineBreaks = results().lineBreakHtml;
  const noHtml = results().noHtml;
  assert.equal(lineBreaks.ok, true);
  assert.equal(noHtml.ok, true);
  assert.equal(lineBreaks.coversLetter, true);
  assert.equal(noHtml.coversLetter, true);
  assert.deepEqual(lineBreaks.parts, item.lineParts);
  assert.deepEqual(noHtml.parts, item.lineParts);
});

test('a slow clipboard.read still opens the letter and does not leave Paste stuck', function () {
  const slow = results().slowRead;
  assert.ok(slow.htmlReadCalls >= 1);
  assert.ok(slow.pendingHtmlSeen >= 1);
  assert.equal(slow.duringMessage, '');
  assert.equal(slow.duringPasteDisabled, true);
  assert.equal(slow.introVisible, true);
  assert.equal(slow.finalMessage, '');
  assert.equal(slow.pasteDisabled, false);
  assert.equal(slow.secondStarted, true);
});

test('failed or empty clipboard.read still opens the plain text letter', function () {
  for (const key of ['failedHtmlRead', 'undefinedHtmlRead', 'emptyHtmlRead']) {
    const item = results()[key];
    assert.equal(item.htmlReadCalls, 1, key);
    assert.equal(item.introVisible, true, key);
    assert.equal(item.finalMessage, '', key);
    assert.equal(item.pasteDisabled, false, key);
  }
});
