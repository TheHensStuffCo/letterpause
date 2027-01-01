'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const electronPath = require('electron');
const helperPath = path.join(__dirname, 'helpers', 'name-electron.js');
const spec = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'audit-round11-expected.json'), 'utf8'));
const ROOT = path.join(__dirname, '..');

const run = spawnSync(electronPath, [helperPath], {
  encoding: 'utf8',
  windowsHide: true,
  timeout: 60000
});
const output = ((run.stdout || '') + '\n' + (run.stderr || '')).split(/\r?\n/);
const resultLine = output.find((line) => line.startsWith('NAME_RESULT='));
let result = null;
if (resultLine) {
  try { result = JSON.parse(resultLine.slice('NAME_RESULT='.length)); } catch (_error) { result = null; }
}

function results() {
  assert.ok(result, 'name check did not report a result (exit ' + run.status + ')');
  assert.ok(!result.error, 'name check error: ' + result.error);
  return result;
}

function hasOldName(text) {
  const lower = String(text || '').toLowerCase();
  return spec.oldNames.some((name) => lower.includes(name.toLowerCase()));
}

function sourceFiles(dir) {
  const files = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === '.git') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) files.push.apply(files, sourceFiles(full));
    else if (/\.(js|html|css|json|md)$/i.test(entry.name)) files.push(full);
  }
  return files;
}

test('the real window title, heading, and visible text say Letterpause with the new tagline', function () {
  const item = results();
  assert.equal(item.documentTitle, spec.name);
  assert.equal(item.appTitle, spec.name);
  assert.equal(item.homeLead, spec.tagline);
  assert.equal(item.info.appName, spec.name);
});

test('no old name is in the real window text, labels, or app info', function () {
  const item = results();
  const all = [item.documentTitle, item.appTitle, item.homeLead, item.bodyText, item.visibleText, item.labelText, JSON.stringify(item.info)].join(' ');
  for (const name of spec.oldNames) {
    assert.equal(all.toLowerCase().includes(name.toLowerCase()), false, name);
  }
});

test('README, package files, and source files use Letterpause and the exact tagline', function () {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  const lock = JSON.parse(fs.readFileSync(path.join(ROOT, 'package-lock.json'), 'utf8'));
  const readme = fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8');
  assert.equal(pkg.name, spec.lowerName);
  assert.ok(pkg.description.includes(spec.name));
  assert.equal(hasOldName(pkg.description), false);
  assert.equal(lock.name, spec.lowerName);
  assert.equal(lock.packages[''].name, spec.lowerName);
  assert.equal(lock.version, pkg.version);
  assert.equal(lock.packages[''].version, pkg.version);
  assert.ok(readme.startsWith('# ' + spec.name + '\n\n' + spec.tagline + '\n'));
  for (const file of sourceFiles(path.join(ROOT, 'src'))) {
    assert.equal(hasOldName(fs.readFileSync(file, 'utf8')), false, path.relative(ROOT, file));
  }
  for (const name of ['README.md', 'package.json', 'package-lock.json']) {
    assert.equal(hasOldName(fs.readFileSync(path.join(ROOT, name), 'utf8')), false, name);
  }
});
