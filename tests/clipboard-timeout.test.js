'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const electronPath = require('electron');
const helperPath = path.join(__dirname, 'helpers', 'clipboard-electron.js');
const expected = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'audit-round11-expected.json'), 'utf8'));
const round10 = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'audit-round10-expected.json'), 'utf8'));

const run = spawnSync(electronPath, [helperPath], {
  encoding: 'utf8',
  windowsHide: true,
  timeout: 60000,
  env: Object.assign({}, process.env, { WITA_CLIPBOARD_TEST: '1', WITA_CLIPBOARD_TIMEOUT: '1' })
});

const output = ((run.stdout || '') + '\n' + (run.stderr || '')).split(/\r?\n/);
const resultLine = output.find((line) => line.startsWith('CLIPBOARD_RESULT='));
let result = null;
if (resultLine) {
  try { result = JSON.parse(resultLine.slice('CLIPBOARD_RESULT='.length)); } catch (_error) { result = null; }
}

function results() {
  assert.ok(result, 'clipboard timeout check did not report a result (exit ' + run.status + ')');
  assert.ok(!result.error, 'clipboard timeout check error: ' + result.error);
  return result;
}

test('an HTML check that never finishes still opens the plain text letter and ignores a late answer', function () {
  const item = results().htmlNever;
  assert.ok(item.pendingHtmlSeen >= 1);
  assert.equal(item.introVisible, true);
  assert.equal(item.message, '');
  assert.equal(item.pasteDisabled, false);
  assert.equal(item.beforeLatePresent, true);
  assert.equal(item.beforeLatePart, round10.wordParagraphs[0].lineParts[0]);
  assert.equal(item.afterLatePart, item.beforeLatePart);
  assert.equal(item.afterLateReaderVisible, true);
  assert.equal(item.afterLateIntroVisible, false);
});

test('a plain text read that never finishes shows the message, enables all buttons, and ignores a late answer', function () {
  const item = results().plainNever;
  assert.equal(item.message, expected.pasteTimeoutMessage);
  assert.equal(item.introVisible, false);
  assert.equal(item.pasteDisabled, false);
  assert.equal(item.openDisabled, false);
  assert.equal(item.exampleDisabled, false);
  assert.equal(item.exampleReaderVisible, true);
  assert.ok(item.examplePart.length > 0);
  assert.equal(item.afterLatePart, item.examplePart);
  assert.equal(item.afterLateReaderVisible, true);
  assert.equal(item.afterLateIntroVisible, false);
});
