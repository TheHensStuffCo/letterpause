'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { MARK_LABELS } = require('../src/main/marks');

const ROOT = path.join(__dirname, '..');
function read(rel) { return fs.readFileSync(path.join(ROOT, rel), 'utf8'); }

test('the app has the guided parts screens and the fixed buttons', function () {
  const html = read('src/renderer/index.html');
  for (const id of ['home-screen', 'intro-screen', 'reader-screen', 'done-screen', 'part-count', 'part-marks', 'part-text', 'part-help', 'part-scroll', 'part-more-button', 'part-up-button', 'whole-dialog', 'whole-text', 'keep-button', 'done-start-over-button']) {
    assert.ok(html.includes('id="' + id + '"'), 'missing ' + id);
  }
  for (const label of ['Back', 'Read it to me', 'Stop', 'Keep this part', 'Whole letter', 'Next', 'More', 'Up']) {
    assert.ok(html.includes('>' + label + '<'), 'missing label ' + label);
  }
  for (const label of Object.values(MARK_LABELS)) assert.ok(html.includes(label) || read('src/main/marks.js').includes(label));
  assert.match(html, /Some letters are tricks\. Before you pay, or share a password or code, ask someone you trust\./);
  assert.match(html, /Check this with someone you trust before you pay, sign or send anything\./);
  assert.match(html, /I can't tell if a letter is real\./);
  assert.match(html, /<h2 class="help-title">Help<\/h2>/);
  assert.doesNotMatch(read('src/renderer/app.js'), /Part 0 of/);
  assert.doesNotMatch(html, /ai-enabled|check-ai-button|Make wording simpler/);
});

test('part text never shrinks and can scroll with More and Up buttons', function () {
  const css = read('src/renderer/styles.css');
  assert.match(css, /--card-font: 48px/);
  assert.match(css, /\.part-text\s*\{[^}]*font-size:\s*var\(--card-font\)/);
  assert.match(css, /\.part-scroll\s*\{[^}]*overflow-y:\s*auto/);
  assert.match(css, /\.scroll-button\s*\{[^}]*min-height:\s*56px/);
  assert.match(css, /\.card-controls\s*\{[^}]*grid-template-columns:\s*repeat\(6/);
  assert.doesNotMatch(css, /\.part-help\s*\{[^}]*overflow-y:\s*auto/);
  assert.match(css, /\.help-item\s*\{[^}]*font-size:\s*24px/);
  const app = read('src/renderer/app.js');
  assert.match(app, /reader\.read\(pieces\)/);
  assert.match(app, /This letter has ' \+ state\.guide\.totalParts \+ \(state\.guide\.totalParts === 1 \? ' part\.' : ' parts\.'\) \+ ' I will show you one part at a time\./);
  assert.match(app, /const pieces = \[els\['part-count'\], els\['part-marks'\], els\['part-text'\], els\['part-check'\], els\['part-fraud'\], els\['part-help'\]\];/);
  assert.match(app, /kept-heading/);
});

test('settings have no AI switch and keep only the listed controls', function () {
  const html = read('src/renderer/index.html');
  for (const id of ['voice-select', 'speed-slower', 'speed-faster', 'volume-quieter', 'volume-louder', 'size-smaller', 'size-larger', 'high-contrast', 'repeat-shorter', 'repeat-longer']) {
    assert.ok(html.includes('id="' + id + '"'), id);
  }
  const app = read('src/renderer/app.js');
  assert.doesNotMatch(app, /aiEnabled|startAi|checkAi|cancelAi|reword/i);
  assert.match(html, /Read a letter one part at a time, with reminders about common tricks\./);
});

test('the display name is only in the brand file, including the page title', function () {
  const displayName = require('../src/brand').appName;
  for (const file of ['src/renderer/index.html', 'src/renderer/app.js', 'src/main/main.js', 'tests/helpers/electron-smoke.js']) {
    const text = read(file);
    assert.ok(!text.includes(displayName), file);
  }
  const html = read('src/renderer/index.html');
  assert.match(html, /<title><\/title>/);
  assert.match(html, /id="app-title"[^>]*><\/h1>/);
  assert.match(read('src/renderer/app.js'), /document\.title\s*=\s*state\.info\.appName/);
});

test('the app never claims to explain, simplify, or find every deadline', function () {
  const html = read('src/renderer/index.html');
  const app = read('src/renderer/app.js');
  const readme = read('README.md');
  for (const text of [html, app, readme]) {
    assert.doesNotMatch(text, /explains? (?:the )?letter|simplif(?:y|ies)|finds? every deadline|what the letter means|decides what/i);
  }
});