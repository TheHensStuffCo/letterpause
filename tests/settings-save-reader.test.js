'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const spec = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'settings-save-reader-expected.json'), 'utf8'));
const { createSettingsStore, applySettingsPatch, normalizeSettings } = require('../src/main/settings-store');
const { DEFAULT_SETTINGS } = require('../src/shared/constants');

const ROOT = path.join(__dirname, '..');
function read(rel) { return fs.readFileSync(path.join(ROOT, rel), 'utf8'); }
function baseSettings(fraudCheckEnabled) {
  return normalizeSettings(Object.assign({}, DEFAULT_SETTINGS, { fraudCheckEnabled: fraudCheckEnabled }), DEFAULT_SETTINGS, true);
}
function unwritableStore() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wita-unwritable-'));
  fs.mkdirSync(path.join(dir, 'settings.json'));
  return { dir: dir, store: createSettingsStore({ directory: dir, fraudCheck: true }) };
}

test('turning the AI switch off stops the check at once and shows off when saving fails', function () {
  const item = spec.switchTruth.turnOff;
  const setup = unwritableStore();
  try {
    const calls = [];
    const result = applySettingsPatch(setup.store, baseSettings(item.before), { fraudCheckEnabled: item.patch }, function (enabled) {
      calls.push(enabled);
    });
    assert.equal(result.settings.fraudCheckEnabled, item.after);
    assert.equal(result.saveFailed, item.saveFailed);
    assert.deepEqual(calls, [item.after]);
  } finally {
    fs.rmSync(setup.dir, { recursive: true, force: true });
  }
});

test('turning the AI switch on runs the check and shows on when saving fails', function () {
  const item = spec.switchTruth.turnOn;
  const setup = unwritableStore();
  try {
    const calls = [];
    const result = applySettingsPatch(setup.store, baseSettings(item.before), { fraudCheckEnabled: item.patch }, function (enabled) {
      calls.push(enabled);
    });
    assert.equal(result.settings.fraudCheckEnabled, item.after);
    assert.equal(result.saveFailed, item.saveFailed);
    assert.deepEqual(calls, [item.after]);
  } finally {
    fs.rmSync(setup.dir, { recursive: true, force: true });
  }
});
test('the settings dialog has the exact save failure line under the AI switch', function () {
  const html = read('src/renderer/index.html');
  const app = read('src/renderer/app.js');
  assert.ok(html.includes('id="fraud-check-save-error"'));
  assert.ok(html.includes(spec.saveErrorText));
  assert.ok(html.indexOf('id="fraud-check-save-error"') > html.indexOf('id="fraud-check-enabled"'));
  assert.ok(app.includes('settingsSaveFailed'));
  assert.ok(app.includes('saveFailed'));
});
test('the result text is a polite status region that updates without moving or reading', function () {
  const html = read('src/renderer/index.html');
  const app = read('src/renderer/app.js');
  const tag = /<p id="fraud-text"[^>]*>/.exec(html);
  assert.ok(tag, 'fraud text element present');
  assert.match(tag[0], new RegExp('role="' + spec.announcement.role + '"'));
  assert.match(tag[0], new RegExp('aria-live="' + spec.announcement.ariaLive + '"'));
  assert.match(tag[0], new RegExp('aria-atomic="' + spec.announcement.ariaAtomic + '"'));
  const start = app.indexOf('function updateFraudScreen()');
  const end = app.indexOf('function showFraudScreen()');
  assert.ok(start >= 0 && end > start, 'updateFraudScreen present');
  const updateBody = app.slice(start, end);
  assert.doesNotMatch(updateBody, /reader\.read|\.focus\(/);
  const listenerStart = app.indexOf('onFraudState(function');
  const listenerEnd = app.indexOf('try {', listenerStart);
  assert.ok(listenerStart >= 0 && listenerEnd > listenerStart, 'state listener present');
  const listenerBody = app.slice(listenerStart, listenerEnd);
  assert.doesNotMatch(listenerBody, /reader\.read|\.focus\(/);
});