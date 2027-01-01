'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { decodeTextBuffer } = require('../src/main/letter-input');

test('UTF-16 text files with a byte order mark are read', function () {
  const text = 'Notice date: December 14, 2026\nPlease pay $45.00.';
  const le = Buffer.concat([Buffer.from([0xFF, 0xFE]), Buffer.from(text, 'utf16le')]);
  assert.equal(decodeTextBuffer(le), text);
  const beBody = Buffer.from(text, 'utf16le');
  const be = Buffer.alloc(beBody.length);
  for (let i = 0; i + 1 < beBody.length; i += 2) {
    be[i] = beBody[i + 1];
    be[i + 1] = beBody[i];
  }
  assert.equal(decodeTextBuffer(Buffer.concat([Buffer.from([0xFE, 0xFF]), be])), text);
  assert.equal(decodeTextBuffer(Buffer.from(text, 'utf16le')), text);
  assert.equal(decodeTextBuffer(be), text);
});

test('one bad byte in a UTF-8 file does not garble the rest', function () {
  const good = Buffer.from('Café letter: please pay $45.00 by January 8, 2027. ');
  const bytes = Buffer.concat([good, Buffer.from([0xFF]), Buffer.from(' Thank you.')]);
  const decoded = decodeTextBuffer(bytes);
  assert.ok(decoded.includes('Café letter: please pay $45.00 by January 8, 2027.'));
  assert.ok(decoded.includes('Thank you.'));
  assert.ok(!decoded.includes('Ã'));
  assert.ok(decoded.includes('\uFFFD'));
});

test('Windows-1252 punctuation still decodes without a broken character', function () {
  const buffer = Buffer.from([0x59, 0x6f, 0x75, 0x20, 0x64, 0x6f, 0x6e, 0x92, 0x74, 0x20, 0x70, 0x61, 0x79, 0x2e]);
  const decoded = decodeTextBuffer(buffer);
  assert.equal(decoded, 'You don\u2019t pay.');
  assert.ok(!decoded.includes('\uFFFD'));
});