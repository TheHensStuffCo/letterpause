'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { ENGINE_FILES, RUNTIME_FILES, SOURCES } = require('../scripts/get-engine');
const { MODEL } = require('../src/main/ai-model-file');
const { PDF_READING_ENABLED } = require('../src/main/features');
const brand = require('../src/brand');

const ROOT = path.join(__dirname, '..');
function read(relative) { return fs.readFileSync(path.join(ROOT, relative), 'utf8'); }
const pkg = JSON.parse(read('package.json'));
const build = pkg.build;

test('the default build is an unsigned per-user x64 installer with a pinned builder and no publishing', function () {
  assert.equal(pkg.version, '0.1.0-beta.2');
  assert.equal(pkg.devDependencies['electron-builder'], '26.18.0');
  assert.equal(pkg.scripts.test, 'node --test');
  assert.equal(pkg.scripts['dist:win'], 'node scripts/get-engine.js && node scripts/get-reader.js && electron-builder --win --publish never');
  assert.equal(build.appId, brand.appId);
  assert.equal(build.productName, brand.appName);
  assert.equal(build.artifactName, 'Letterpause-Setup-${version}.${ext}');
  assert.equal(build.asar, true);
  assert.deepEqual(build.publish, []);
  assert.equal(build.directories.output, 'dist');
  assert.deepEqual(build.win, { icon: 'build/icon.ico', target: [{ target: 'nsis', arch: ['x64'] }] });
  assert.deepEqual(build.nsis, {
    include: 'build/installer.nsh', oneClick: true, perMachine: false, allowElevation: false,
    createDesktopShortcut: true, createStartMenuShortcut: true, shortcutName: 'Letterpause',
    uninstallDisplayName: 'Letterpause ' + pkg.version, deleteAppDataOnUninstall: false, runAfterFinish: true
  });
  assert.doesNotMatch(read('package.json'), /electron-updater|sentry|telemetry/i);
});

test('only the app, its license, the AI engine and the page reader are packaged', function () {
  // The PDF package is left out while PDF reading is off. Turning it on needs the package again.
  assert.equal(PDF_READING_ENABLED, false);
  assert.deepEqual(build.files, ['src/**/*', 'package.json', 'LICENSE', '!node_modules/**/*']);
  assert.deepEqual(build.extraResources, [{ from: 'vendor/engine', to: 'engine' }, { from: 'vendor/reader', to: 'reader' }]);
  for (const line of ['dist/', 'dist-signed/', 'vendor/', 'node_modules/']) {
    assert.ok(read('.gitignore').split(/\r?\n/).includes(line), line);
  }
});

test('the AI engine is a fixed, checked download with its licenses', function () {
  assert.deepEqual(SOURCES.flatMap((source) => source.take), [...ENGINE_FILES, ...RUNTIME_FILES]);
  for (const source of SOURCES) {
    assert.match(source.url, /^https:\/\/(github\.com\/ggml-org\/llama\.cpp|files\.pythonhosted\.org)\//);
    assert.match(source.sha256, /^[0-9a-f]{64}$/);
  }
  for (const name of ['llama.cpp', 'LLVM-OpenMP', 'cpp-httplib', 'jsonhpp', 'shaderc']) {
    assert.ok(read('third-party/LICENSE-' + name + '.txt').length > 500, name);
  }
});

test('the installer script removes the updater copy, and the AI model only in a real uninstall', function () {
  const nsh = read('build/installer.nsh');
  const body = (macro) => {
    const start = nsh.indexOf('!macro ' + macro + '\n');
    assert.ok(start >= 0, macro);
    return nsh.slice(start, nsh.indexOf('!macroend', start)).split('\n').map((line) => line.trim())
      .filter((line) => line && !line.startsWith(';')).slice(1);
  };
  const updater = ['Delete "$LOCALAPPDATA\\letterpause-updater\\installer.exe"', 'RMDir "$LOCALAPPDATA\\letterpause-updater"'];
  const models = '$LOCALAPPDATA\\Letterpause\\models';
  assert.deepEqual(body('customInstall'), updater);
  assert.deepEqual(body('customUnInstall'), [
    ...updater,
    '${GetParameters} $R0',
    'ClearErrors',
    '${GetOptions} $R0 "/KEEP_APP_DATA" $R1',
    '${If} ${Errors}',
    `Delete "${models}\\${MODEL.fileName}"`,
    `Delete "${models}\\${MODEL.fileName}.part"`,
    `RMDir "${models}"`,
    'RMDir "$LOCALAPPDATA\\Letterpause"',
    '${EndIf}'
  ]);
});

test('the public documents name this version and ask for low-stakes letters', function () {
  const notes = read('docs/release-notes/v' + pkg.version + '.md');
  for (const text of [read('README.md'), notes]) {
    assert.ok(text.includes('Letterpause-Setup-' + pkg.version + '.exe'));
    assert.match(text, /Please use made-up letters, or letters where a mistake would not matter\./);
    assert.match(text, /someone you trust/);
    assert.match(text, /SHA256SUMS\.txt/);
  }
  assert.ok(read('CHANGELOG.md').startsWith('# Changelog\n\n## ' + pkg.version + '\n'));
  assert.match(read('SECURITY.md'), /Report a vulnerability/);
  assert.match(read('LICENSE'), /GNU AFFERO GENERAL PUBLIC LICENSE\s+Version 3, 19 November 2007/);
});

test('the check on GitHub can only read, and uses fixed action versions', function () {
  const workflow = read('.github/workflows/ci.yml');
  assert.match(workflow, /^permissions:\n  contents: read\n\n/m);
  assert.doesNotMatch(workflow, /write|secrets/);
  assert.ok(workflow.indexOf('npx --no install-electron') < workflow.indexOf('run: npm test'));
  for (const line of workflow.match(/uses: .*/g)) assert.match(line, /@[0-9a-f]{40}$/);
});

test('the icon has every Windows size', function () {
  const ico = fs.readFileSync(path.join(ROOT, 'build', 'icon.ico'));
  const sizes = [];
  for (let i = 0; i < ico.readUInt16LE(4); i += 1) sizes.push(ico[6 + i * 16] || 256);
  assert.deepEqual(sizes, [16, 20, 24, 32, 40, 48, 64, 128, 256]);
  assert.equal(fs.readFileSync(path.join(ROOT, 'build', 'icon.png')).readUInt32BE(16), 256);
});
