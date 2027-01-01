'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const electronPath = require('electron');
const helperPath = path.join(__dirname, 'helpers', 'clipboard-electron.js');

const run = spawnSync(electronPath, [helperPath], {
  encoding: 'utf8',
  windowsHide: true,
  timeout: 60000,
  env: Object.assign({}, process.env, { WITA_CLIPBOARD_TEST: '1' })
});

const output = ((run.stdout || '') + '\n' + (run.stderr || '')).split(/\r?\n/);
const resultLine = output.find((line) => line.startsWith('CLIPBOARD_RESULT='));
let result = null;
if (resultLine) {
  try { result = JSON.parse(resultLine.slice('CLIPBOARD_RESULT='.length)); } catch (_error) { result = null; }
}

function results() {
  assert.ok(result, 'clipboard Electron check did not report a result (exit ' + run.status + ')');
  assert.ok(!result.error, 'clipboard Electron check error: ' + result.error);
  return result;
}

test('Paste a letter waits for a late clipboard answer and opens the letter', function () {
  const late = results().late;
  assert.equal(late.readsWhilePending, 1);
  assert.equal(late.pendingMessage, '');
  assert.equal(late.pasteDisabledWhileReading, true);
  assert.equal(late.introVisible, true);
  assert.equal(late.finalMessage, '');
});

test('Paste a letter shows the clipboard failure message', function () {
  const failed = results().failed;
  assert.equal(failed.reads, 1);
  assert.equal(failed.message, "I couldn't read the clipboard. Please try again.");
  assert.equal(failed.homeVisible, true);
  assert.equal(failed.pasteDisabled, false);
});

test('Paste a letter ignores a second press while the first is still reading', function () {
  const second = results().second;
  assert.equal(second.readsWhilePending, 1);
  assert.equal(second.readsAfterSecondPress, 1);
  assert.equal(second.secondCanceled, true);
  assert.equal(second.secondOk, false);
  assert.equal(second.firstIntroVisible, true);
});

test('Paste a letter ignores a late clipboard answer after another action', function () {
  const stale = results().stale;
  assert.equal(stale.reads, 1);
  assert.equal(stale.exampleIntroVisible, true);
  assert.equal(stale.staleDone, true);
  assert.equal(stale.staleCanceled, true);
  assert.equal(stale.staleOk, false);
  assert.equal(stale.introVisible, true);
});
