'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { readLetterFile } = require('../src/main/letter-input');
const { runPdfProcess, PDF_TIMEOUT_MS, PDF_MEMORY_MB, PDF_HEAP_MB } = require('../src/main/pdf-process');
const { makePdf } = require('./helpers/pdf-builder');

const FIXTURE_DIR = path.join(__dirname, 'fixtures', 'letters');

function tempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'wita-test-'));
}

test('two-page PDF is read in order with a page count', async function () {
  const input = await readLetterFile(path.join(FIXTURE_DIR, '11-two-page-benefits.pdf'), { pdfEnabled: true });
  assert.equal(input.ok, true);
  assert.equal(input.pageCount, 2);
  assert.equal(input.readSummary, 'I read 2 pages.');
  assert.deepEqual(input.warnings, []);
  assert.ok(input.lines.some((line) => line.page === 1 && line.text.includes('BENEFITS NOTICE')));
  assert.ok(input.lines.some((line) => line.page === 2 && line.text.includes('TTY: (555) 555-0156')));
  assert.deepEqual(input.lines.map((line) => line.number), input.lines.map((_, index) => index + 1));
});

test('PDF with no text gives the exact picture message', async function () {
  const input = await readLetterFile(path.join(FIXTURE_DIR, '12-picture-only.pdf'), { pdfEnabled: true });
  assert.equal(input.ok, false);
  assert.equal(input.code, 'no_text');
  assert.equal(input.message, 'This file is a picture of a letter. I can\'t read pictures yet.');
});

test('mixed PDF names the picture page and keeps a warning', async function () {
  const input = await readLetterFile(path.join(FIXTURE_DIR, '16-mixed-pages.pdf'), { pdfEnabled: true });
  assert.equal(input.ok, true);
  assert.equal(input.pageCount, 2);
  assert.equal(input.readSummary, 'I read 1 page.');
  assert.deepEqual(input.pagesWithoutText, [2]);
  assert.deepEqual(input.warnings, ['Page 2 is a picture and was not read. This letter may be incomplete.']);
  assert.ok(input.lines.every((line) => line.page === 1));
});

test('PDF extraction runs in a separate process with memory and time limits', async function () {
  assert.equal(PDF_MEMORY_MB, 400);
  assert.ok(PDF_HEAP_MB <= PDF_MEMORY_MB);
  assert.equal(PDF_TIMEOUT_MS, 20000);
  const result = await runPdfProcess(path.join(FIXTURE_DIR, '11-two-page-benefits.pdf'));
  assert.equal(result.ok, true);
  assert.ok(Number.isInteger(result.pid));
  assert.notEqual(result.pid, process.pid);
});

test('over-page-limit PDF is rejected without partial results', async function () {
  const dir = tempDir();
  try {
    const file = path.join(dir, 'too-many-pages.pdf');
    const pages = [];
    for (let i = 0; i < 11; i += 1) pages.push({ lines: ['Page ' + (i + 1) + ' text.'] });
    fs.writeFileSync(file, makePdf(pages));
    const input = await readLetterFile(file, { pdfEnabled: true });
    assert.equal(input.ok, false);
    assert.equal(input.code, 'page_limit');
    assert.equal(input.pageCount, 11);
    assert.match(input.message, /11 pages/);
    assert.equal(input.lines, undefined);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('over-character-limit text and PDF are rejected without partial results', async function () {
  const dir = tempDir();
  try {
    const textFile = path.join(dir, 'long.txt');
    fs.writeFileSync(textFile, 'A'.repeat(20001), 'utf8');
    const textInput = await readLetterFile(textFile, { pdfEnabled: true });
    assert.equal(textInput.ok, false);
    assert.equal(textInput.code, 'char_limit');
    assert.match(textInput.message, /20,001 characters/);
    assert.equal(textInput.lines, undefined);

    const pdfFile = path.join(dir, 'long.pdf');
    const pages = [];
    for (let p = 0; p < 10; p += 1) {
      const lines = [];
      for (let i = 0; i < 40; i += 1) lines.push('This line makes the PDF longer than the character limit.');
      pages.push({ lines: lines });
    }
    fs.writeFileSync(pdfFile, makePdf(pages));
    const pdfInput = await readLetterFile(pdfFile, { pdfEnabled: true });
    assert.equal(pdfInput.ok, false);
    assert.equal(pdfInput.code, 'char_limit');
    assert.equal(pdfInput.lines, undefined);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('files over 25 MB are refused before reading and errors never contain the file name', async function () {
  const dir = tempDir();
  try {
    const file = path.join(dir, 'PrivateSecretLetterName.txt');
    fs.writeFileSync(file, 'x');
    fs.truncateSync(file, 25 * 1024 * 1024 + 1);
    const input = await readLetterFile(file, { pdfEnabled: true });
    assert.equal(input.ok, false);
    assert.equal(input.code, 'too_large');
    assert.equal(input.message, 'This file is larger than 25 MB. I can\'t open it.');
    assert.ok(!JSON.stringify(input).includes('PrivateSecretLetterName'));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('empty and unsupported files get generic messages', async function () {
  const dir = tempDir();
  try {
    const empty = path.join(dir, 'empty.txt');
    fs.writeFileSync(empty, '   \n\n', 'utf8');
    const emptyInput = await readLetterFile(empty);
    assert.equal(emptyInput.ok, false);
    assert.equal(emptyInput.code, 'empty');

    const other = path.join(dir, 'letter.docx');
    fs.writeFileSync(other, 'not supported', 'utf8');
    const otherInput = await readLetterFile(other);
    assert.equal(otherInput.ok, false);
    assert.equal(otherInput.code, 'unsupported');
    assert.ok(!otherInput.message.includes('letter.docx'));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('a slow PDF read can be stopped by the PDF timeout', async function () {
  const result = await runPdfProcess(path.join(FIXTURE_DIR, '11-two-page-benefits.pdf'), { timeoutMs: 5 });
  assert.equal(result.ok, false);
  assert.equal(result.code, 'pdf_timeout');
});
