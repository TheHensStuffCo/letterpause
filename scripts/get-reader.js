'use strict';

// Puts the page reader into vendor/reader for the installer. The reading files come from the
// pinned npm packages and are checked with SHA-256. The helper is built from helper/ with the
// C# compiler that is part of Windows. Nothing is downloaded here.

const { execFileSync } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const ROOT = path.join(__dirname, '..');
const READER = path.join(ROOT, 'vendor', 'reader');
const HELPER_SOURCE = path.join(ROOT, 'helper', 'letterpause-picture-helper.cs');
const HELPER_EXE = 'letterpause-picture-helper.exe';

const READING_FILES = Object.freeze([
  Object.freeze({
    name: 'tesseract-core-simd-lstm.js',
    from: 'node_modules/tesseract.js-core/tesseract-core-simd-lstm.js',
    sha256: 'e48e2f02ddae3716c8dd24bf41cd290d4efa96892d689cdc4013c2545d63f469'
  }),
  Object.freeze({
    name: 'tesseract-core-simd-lstm.wasm',
    from: 'node_modules/tesseract.js-core/tesseract-core-simd-lstm.wasm',
    sha256: '34e8d50cac216427d86bf397d610fdd9f49492539bbcdfbfccc4eda20c810bea'
  }),
  Object.freeze({
    name: 'eng.traineddata',
    from: 'node_modules/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz',
    sha256: '5dc5d8d640a212c9d6184921ba103b186f50e0fed9ee716c53e6b312b400d747'
  })
]);
const LICENSE_FILES = Object.freeze(['LICENSE-page-reader.txt', 'NOTICE.txt']);

function copyReadingFiles(target) {
  fs.mkdirSync(target, { recursive: true });
  for (const file of READING_FILES) {
    const source = path.join(ROOT, file.from);
    if (!fs.existsSync(source)) throw new Error(file.from + ' is missing. Run npm ci first.');
    const stored = fs.readFileSync(source);
    const bytes = file.from.endsWith('.gz') ? zlib.gunzipSync(stored) : stored;
    if (crypto.createHash('sha256').update(bytes).digest('hex') !== file.sha256) throw new Error(file.name + ' does not match its SHA-256.');
    fs.writeFileSync(path.join(target, file.name), bytes);
  }
}

function findSystemRuntime(windows) {
  const folder = path.join(windows, 'Microsoft.NET', 'assembly', 'GAC_MSIL', 'System.Runtime');
  const found = fs.readdirSync(folder).map((name) => path.join(folder, name, 'System.Runtime.dll')).find((file) => fs.existsSync(file));
  if (!found) throw new Error('System.Runtime.dll was not found in Windows.');
  return found;
}

function buildHelper(target) {
  const windows = process.env.SystemRoot || 'C:\\Windows';
  const net = path.join(windows, 'Microsoft.NET', 'Framework64', 'v4.0.30319');
  const references = ['System.Runtime.WindowsRuntime.dll', 'Microsoft.CSharp.dll', 'System.Core.dll', 'System.Drawing.dll'].map((name) => path.join(net, name));
  references.push(findSystemRuntime(windows));
  for (const name of ['Foundation', 'Globalization', 'Graphics', 'Media', 'Storage']) {
    references.push(path.join(windows, 'System32', 'WinMetadata', 'Windows.' + name + '.winmd'));
  }
  execFileSync(path.join(net, 'csc.exe'), ['/nologo', '/target:exe', '/platform:x64', '/optimize+', '/warn:4', '/out:' + path.join(target, HELPER_EXE)]
    .concat(references.map((file) => '/r:' + file), HELPER_SOURCE), { stdio: 'inherit', windowsHide: true });
}

function main() {
  fs.rmSync(READER, { recursive: true, force: true });
  copyReadingFiles(READER);
  buildHelper(READER);
  for (const name of LICENSE_FILES) fs.copyFileSync(path.join(ROOT, 'third-party', name), path.join(READER, name));
  console.log('The page reader is in vendor/reader.');
}

if (require.main === module) {
  try {
    main();
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

module.exports = { READING_FILES, LICENSE_FILES, HELPER_EXE, copyReadingFiles };
