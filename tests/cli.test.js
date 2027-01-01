'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { parseArgs, explainFile, USAGE } = require('../scripts/explain');

const FIXTURE_DIR = path.join(__dirname, 'fixtures', 'letters');

test('explain argument parser requires --today and no longer accepts --no-ai', function () {
  assert.equal(parseArgs(['letter.txt', '--today', '2026-12-25']).ok, true);
  assert.equal(parseArgs(['letter.txt', '--today=2026-12-25']).ok, true);
  assert.equal(parseArgs(['letter.txt']).ok, false);
  assert.equal(parseArgs(['letter.txt', '--today', '2026-12-25', '--no-ai']).ok, false);
  assert.doesNotMatch(USAGE, /no-ai/);
});

test('explain prints parts, marks, and help as JSON without a window', async function () {
  const result = await explainFile({ file: path.join(FIXTURE_DIR, '18-audit-L2-county-benefits.txt'), today: '2026-12-25' });
  assert.equal(result.ok, true);
  assert.equal(result.summary.totalParts, result.parts.length);
  assert.ok(result.parts.length > 0);
  const reply = result.parts.find((part) => part.text.includes('Mail or bring'));
  assert.ok(reply);
  assert.ok(reply.marks.some((mark) => mark.label === 'May ask you to do something'));
  assert.ok(reply.marks.some((mark) => mark.label === 'Date or time'));
  assert.ok(!reply.help.some((line) => line.includes('Call to check')));
  assert.equal(reply.help.length,0);
});

test('explain refuses PDF files with the exact off message', async function () {
  for (const name of ['16-mixed-pages.pdf', '12-picture-only.pdf']) {
    const pdf = await explainFile({ file: path.join(FIXTURE_DIR, name), today: '2026-12-25' });
    assert.equal(pdf.ok, false);
    assert.equal(pdf.error.code, 'pdf_disabled');
    assert.equal(pdf.error.message, "I can't read PDF files yet. Ask someone to help you copy the letter.");
  }
});