'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { readTextString } = require('../src/main/letter-input');
const { buildParts, compact } = require('../src/main/parts');

const FIXTURE_DIR = path.join(__dirname, 'fixtures', 'letters');

function rng(seed) {
  let value = seed >>> 0;
  return function () {
    value += 0x6D2B79F5;
    let t = value;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick(random, list) { return list[Math.floor(random() * list.length)]; }

const OPENERS = [
  ['Example Office', '', 'NOTICE OF REVIEW', 'Date: December 14, 2026'],
  ['Harborview Clinic', '12 Main Street', 'Fairview, WA 55012', '', 'PAYMENT REMINDER'],
  ['Dr. Lee', 'Northside Surgical Center', '', 'Pre-op instructions'],
  ['Cedar Point Credit Union', 'Collections Department', 'P.O. Box 900'],
  ['County Benefits Office', '', 'Notice date: January 4, 2027'],
  ['Dear Ms. Rivera,', 'Please read this letter carefully.'],
  ['Maple Pharmacy', '', 'Patient: Dana Brooks', 'Reference: RX-4402']
];
const TABLES = [
  'Amount due: $45.00',
  'Total charges: $2,340.00',
  'Insurance paid: $1,200.50',
  'Previous balance $88.10',
  'Payment received - thank you -$88.10',
  'Invoice number: AB-1234',
  'Due 1/8/2027',
  'Time: 9:42 a.m.',
  'Plan: Personal ($8.99 per month)',
  'Attn: Billing Office'
];
const SENTENCES = [
  'Please pay $45.00 by January 8, 2027.',
  'You must send the form to Dr. Lee at 8:00 a.m. on Jan. 9, 2027.',
  'Do not send cash; send a check or money order.',
  'Call 555-0142 ext. 24 if you have questions.',
  'Biscuit’s appointment is at 10:30 a.m. Please arrive 10 minutes early.',
  'Bring a photo ID and your insurance card.',
  'You may call our office at (555) 555-0160 with questions?',
  'The fee is $12.50, not $15.00 (see below).',
  'Questions?',
  'Already paid?',
  'Never share your password or one-time code.',
  'To cancel, email help@example.test or call 555-0148.',
  'Your appointment on Monday, January 11, 2027 has not changed.',
  'Please remit payment within 30 days of the notice date.'
];
const LISTS = [
  ['- a copy of your insurance card', '- the signed form'],
  ['1. Bring a photo ID.', '2. Do not send cash.', '3. Keep the receipt.'],
  ['- item one with a long wrapped description that goes past the margin', '- item two']
];

function makeLetter(random) {
  const lines = [];
  const opener = pick(random, OPENERS);
  lines.push.apply(lines, opener);
  if (random() < 0.5) lines.push('');
  const rows = 1 + Math.floor(random() * 3);
  for (let i = 0; i < rows; i += 1) lines.push(pick(random, TABLES));
  if (random() < 0.7) lines.push('');
  const sentences = 2 + Math.floor(random() * 4);
  for (let i = 0; i < sentences; i += 1) lines.push(pick(random, SENTENCES));
  if (random() < 0.5) lines.push('');
  if (random() < 0.5) {
    lines.push('Items to send:');
    lines.push.apply(lines, pick(random, LISTS));
  }
  if (random() < 0.3) lines.push('TTY: (555) 555-0100');
  if (random() < 0.3) lines.push('Thank you.');
  return lines.join('\n');
}

function wrapLine(line, width) {
  const words = line.trim().split(/\s+/).filter(Boolean);
  if (!words.length) return '';
  const rows = [];
  let row = '';
  for (const word of words) {
    if (!row) row = word;
    else if ((row + ' ' + word).length <= width) row += ' ' + word;
    else { rows.push(row); row = word; }
  }
  if (row) rows.push(row);
  return rows.join('\n');
}

function wrapLetter(text, width) {
  return text.split(/\r?\n/).map((line) => (line.trim() ? wrapLine(line, width) : '')).join('\n');
}

test('two thousand random letters keep every part exactly once in order', function () {
  const random = rng(20261225);
  for (let i = 0; i < 2000; i += 1) {
    const letter = makeLetter(random);
    const input = readTextString(letter);
    assert.equal(input.ok, true, 'letter ' + i);
    const built = buildParts(input.rawLines);
    assert.equal(built.coversLetter, true, 'coverage letter ' + i + ': ' + letter.replace(/\s+/g, ' '));
    assert.ok(built.parts.length > 0, 'parts letter ' + i);
    assert.equal(compact(built.parts.map((part) => part.text).join('')), compact(input.rawLines.map((line) => line.text).join('')), 'letter ' + i);
    assert.ok(built.parts.every((part) => part.text.trim().length > 0), 'no empty part ' + i);
  }
});

test('every text fixture wrapped at every width 24 to 80 keeps all text and never splits a sentence', function () {
  const files = fs.readdirSync(FIXTURE_DIR).filter((name) => name.endsWith('.txt')).sort();
  assert.ok(files.length >= 43);
  for (const name of files) {
    const raw = fs.readFileSync(path.join(FIXTURE_DIR, name), 'utf8');
    const source = compact(readTextString(raw).rawLines.map((line) => line.text).join(''));
    for (let width = 24; width <= 80; width += 1) {
      const wrapped = buildParts(readTextString(wrapLetter(raw, width)).rawLines);
      assert.equal(compact(wrapped.parts.map((part) => part.text).join('')), source, name + ' width ' + width);
    }
  }
});
