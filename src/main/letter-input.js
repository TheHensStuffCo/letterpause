'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { LIMITS } = require('../shared/constants');
const { runPdfProcess } = require('./pdf-process');
const { normalizeText } = require('./date-utils');
const { PDF_READING_ENABLED } = require('./features');
const { paragraphKey } = require('./paragraph-key');

const MAX_PAGES = LIMITS.pages;
const MAX_CHARS = LIMITS.characters;
const MAX_FILE_BYTES = LIMITS.fileBytes;

// Word copies sub-bullets as "o", "\u00b7" or "\u00a7" and a wide gap. One plain space is not enough.
const WORD_BULLET = /^[\s>]*([o\u00b7\u00a7])(?:\t|[ \u00a0]{2})\s*\S/;

function normalizePageRawLines(text) {
  return String(text || '')
    .replace(/^\uFEFF/, '')
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map(function (line) {
      const bullet = WORD_BULLET.exec(line);
      const expanded = line.replace(/\t/g, ' ').replace(/[\f\v]+/g, ' ');
      if (expanded.trim() === '') return { text: '', blank: true };
      const leadingMatch = /^ */.exec(expanded);
      const leading = leadingMatch ? leadingMatch[0] : '';
      const clean = leading + expanded.slice(leading.length).replace(/\s+/g, ' ').replace(/\s+$/, '');
      return { text: clean, blank: false, wordBullet: bullet ? bullet[1] : '' };
    });
}

function normalizePageLines(text) {
  return normalizePageRawLines(text).filter((line) => !line.blank).map((line) => line.text);
}

function joinWithAnd(values) {
  const items = values.map(String);
  if (items.length <= 1) return items.join('');
  if (items.length === 2) return items[0] + ' and ' + items[1];
  return items.slice(0, -1).join(', ') + ', and ' + items[items.length - 1];
}

function warningForPages(pages) {
  if (!pages.length) return '';
  if (pages.length === 1) {
    return 'Page ' + pages[0] + ' is a picture and was not read. This letter may be incomplete.';
  }
  return 'Pages ' + joinWithAnd(pages) + ' are pictures and were not read. This letter may be incomplete.';
}

function buildFromPages(pages) {
  const normalizedPages = (Array.isArray(pages) ? pages : []).map((page) => ({
    pageNumber: Number.isInteger(page.pageNumber) ? page.pageNumber : 1,
    raw: normalizePageRawLines(page.text),
    extras: Array.isArray(page.extras) ? page.extras : [],
    unreadable: Boolean(page.unreadable),
    layoutUnclear: Boolean(page.layoutUnclear),
    pieces: Array.isArray(page.pieces) ? page.pieces : []
  }));

  const pageCount = normalizedPages.length;
  const totalChars = normalizedPages.reduce(function (sum, page) {
    const text = page.raw.filter((line) => !line.blank).map((line) => line.text).join('\n').length;
    const extra = page.extras.map((item) => String(item.text || '')).join('').length;
    return sum + text + extra;
  }, 0);

  if (pageCount > MAX_PAGES) {
    return { ok: false, code: 'page_limit', pageCount: pageCount, message: 'This letter has ' + pageCount + ' pages. I can read up to ' + MAX_PAGES + ' pages.' };
  }
  if (totalChars > MAX_CHARS) {
    return { ok: false, code: 'char_limit', charCount: totalChars, message: 'This letter has ' + totalChars.toLocaleString('en-US') + ' characters. I can read up to ' + MAX_CHARS.toLocaleString('en-US') + ' characters.' };
  }

  const pagesWithText = normalizedPages.filter((page) => page.raw.some((line) => !line.blank) || page.extras.length > 0).map((page) => page.pageNumber);
  const pagesWithoutText = normalizedPages.filter((page) => !page.raw.some((line) => !line.blank) && page.extras.length === 0).map((page) => page.pageNumber);

  if (pagesWithText.length === 0) {
    return { ok: false, code: 'no_text', pageCount: pageCount, message: 'This file is a picture of a letter. I can\'t read pictures yet.' };
  }

  const rawLines = [];
  for (const page of normalizedPages) {
    for (const item of page.raw) {
      rawLines.push({ number: rawLines.length + 1, page: page.pageNumber, text: item.text, blank: item.blank, wordBullet: item.wordBullet });
    }
    for (const extra of page.extras) {
      const clean = String(extra.text || '').replace(/\s+/g, ' ').trim();
      if (!clean) continue;
      rawLines.push({ number: rawLines.length + 1, page: page.pageNumber, text: clean, blank: false, forceKind: extra.kind === 'note' ? 'note' : 'form' });
    }
  }
  const lines = rawLines.filter((line) => !line.blank).map(function (line) {
    return { number: line.number, page: line.page, text: line.text };
  });

  const warnings = pagesWithoutText.length ? [warningForPages(pagesWithoutText)] : [];
  const layoutPages = normalizedPages.filter((page) => page.layoutUnclear).map((page) => page.pageNumber);
  if (layoutPages.length) warnings.push('The order of the words may be wrong. Check your paper letter.');
  const unreadablePages = normalizedPages.filter((page) => page.unreadable).map((page) => page.pageNumber);
  if (unreadablePages.length) warnings.push('Some filled-in fields or notes on page ' + joinWithAnd(unreadablePages) + ' could not be read.');
  const readPages = pagesWithText.length;
  const readSummary = readPages === 1 ? 'I read 1 page.' : 'I read ' + readPages + ' pages.';

  const pieces = [];
  for (const page of normalizedPages) {
    for (const piece of page.pieces) pieces.push(piece);
  }

  return {
    ok: true,
    rawLines: rawLines,
    lines: lines,
    pageCount: pageCount,
    pagesWithText: pagesWithText,
    pagesWithoutText: pagesWithoutText,
    charCount: totalChars,
    readSummary: readSummary,
    warnings: warnings,
    pdfTextPieces: pieces
  };
}

function genericErrorMessage(code) {
  if (code === 'no_text') return 'This file is a picture of a letter. I can\'t read pictures yet.';
  if (code === 'empty') return 'I could not find any words in this letter.';
  if (code === 'too_large') return 'This file is larger than 25 MB. I can\'t open it.';
  if (code === 'unsupported') return 'I can only open plain text files. Copy the words and use Paste a letter.';
  if (code === 'pdf_timeout') return 'This PDF took too long to read. I stopped.';
  if (code === 'pdf_disabled') return "I can't read PDF files yet. Ask someone to help you copy the letter.";
  if (code === 'pdf_failed' || code === 'pdf_memory') return 'I could not read this PDF.';
  if (code === 'file_read') return 'I could not open this file.';
  if (code === 'char_limit') return 'This letter is longer than 20,000 characters. I can read up to 20,000 characters.';
  if (code === 'page_limit') return 'This letter has more than 10 pages. I can read up to 10 pages.';
  return 'I could not open this letter.';
}

function failure(code, extra) {
  const result = Object.assign({ ok: false, code: code, message: genericErrorMessage(code) }, extra || {});
  if (code === 'page_limit' && extra && Number.isInteger(extra.pageCount)) {
    result.message = 'This letter has ' + extra.pageCount + ' pages. I can read up to ' + MAX_PAGES + ' pages.';
  }
  if (code === 'char_limit' && extra && Number.isInteger(extra.charCount)) {
    result.message = 'This letter has ' + extra.charCount.toLocaleString('en-US') + ' characters. I can read up to ' + MAX_CHARS.toLocaleString('en-US') + ' characters.';
  }
  return result;
}

function decodeUtf16BigEndian(buffer) {
  try {
    return new TextDecoder('utf-16be').decode(buffer);
  } catch (_error) {
    const swapped = Buffer.from(buffer);
    for (let i = 0; i + 1 < swapped.length; i += 2) {
      const first = swapped[i];
      swapped[i] = swapped[i + 1];
      swapped[i + 1] = first;
    }
    return swapped.toString('utf16le');
  }
}

function decodeTextBuffer(buffer) {
  const bytes = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);
  let text;
  if (bytes.length >= 2 && bytes[0] === 0xFF && bytes[1] === 0xFE) {
    text = new TextDecoder('utf-16le').decode(bytes);
    return String(text || '').replace(/^\uFEFF/, '');
  }
  if (bytes.length >= 2 && bytes[0] === 0xFE && bytes[1] === 0xFF) {
    text = decodeUtf16BigEndian(bytes);
    return String(text || '').replace(/^\uFEFF/, '');
  }
  if (bytes.length >= 3 && bytes[0] === 0xEF && bytes[1] === 0xBB && bytes[2] === 0xBF) {
    text = new TextDecoder('utf-8').decode(bytes);
    return String(text || '').replace(/^\uFEFF/, '');
  }
  if (bytes.length >= 4) {
    const sample = bytes.slice(0, Math.min(bytes.length, 400));
    let oddZeros = 0;
    let evenZeros = 0;
    let pairs = 0;
    for (let i = 0; i + 1 < sample.length; i += 2) {
      pairs += 1;
      if (sample[i] === 0) evenZeros += 1;
      if (sample[i + 1] === 0) oddZeros += 1;
    }
    if (pairs > 0 && oddZeros / pairs >= 0.3 && evenZeros / pairs < 0.05) {
      return String(new TextDecoder('utf-16le').decode(bytes) || '').replace(/^\uFEFF/, '');
    }
    if (pairs > 0 && evenZeros / pairs >= 0.3 && oddZeros / pairs < 0.05) {
      return String(decodeUtf16BigEndian(bytes) || '').replace(/^\uFEFF/, '');
    }
  }
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    return String(text || '').replace(/^\uFEFF/, '');
  } catch (_error) {
    const looseUtf8 = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
    if (/[^\x00-\x7F\uFFFD]/.test(looseUtf8)) {
      return String(looseUtf8 || '').replace(/^\uFEFF/, '');
    }
    try {
      text = new TextDecoder('windows-1252').decode(bytes);
    } catch (_fallbackError) {
      text = bytes.toString('latin1');
    }
    return String(text || '').replace(/^\uFEFF/, '');
  }
}

async function readTextFile(filePath) {
  let stat;
  try {
    stat = await fs.promises.stat(filePath);
  } catch (_error) {
    return failure('file_read');
  }
  if (!stat.isFile()) return failure('file_read');
  if (stat.size > MAX_FILE_BYTES) return failure('too_large');
  let text;
  try {
    const buffer = await fs.promises.readFile(filePath);
    text = decodeTextBuffer(buffer);
  } catch (_error) {
    return failure('file_read');
  }
  if (text.startsWith('%PDF')) return failure('pdf_disabled');
  if (text.indexOf('\u0000') !== -1) return failure('unsupported');
  if (text.trim() === '') return failure('empty');
  const built = buildFromPages([{ pageNumber: 1, text: text }]);
  if (!built.ok) return built;
  return built;
}

async function readPdfFile(filePath) {
  let stat;
  try {
    stat = await fs.promises.stat(filePath);
  } catch (_error) {
    return failure('file_read');
  }
  if (!stat.isFile()) return failure('file_read');
  if (stat.size > MAX_FILE_BYTES) return failure('too_large');

  const extracted = await runPdfProcess(filePath);
  if (!extracted.ok) {
    return failure(extracted.code || 'pdf_failed', extracted);
  }
  const built = buildFromPages(extracted.pages);
  if (built.ok) built.isPdf = true;
  return built;
}

async function readLetterFile(filePath, options) {
  if (typeof filePath !== 'string' || filePath.trim() === '') return failure('file_read');
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.txt') return readTextFile(filePath);
  if (ext === '.pdf') {
    const enabled = options && typeof options.pdfEnabled === 'boolean' ? options.pdfEnabled : PDF_READING_ENABLED;
    if (!enabled) return failure('pdf_disabled');
    return readPdfFile(filePath);
  }
  return failure('unsupported');
}

function readTextString(text) {
  if (typeof text !== 'string' || text.trim() === '') return failure('empty');
  const built = buildFromPages([{ pageNumber: 1, text: text }]);
  if (!built.ok) return built;
  return built;
}

const MAIL_HEADER = /^(?:From|Sent|Date|To|Cc|Subject):/;
const HTML_ENTITIES = {
  nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", lsquo: '\u2018', rsquo: '\u2019',
  ldquo: '\u201c', rdquo: '\u201d', ndash: '\u2013', mdash: '\u2014', bull: '\u2022', middot: '\u00b7', sect: '\u00a7'
};

function htmlText(text) {
  return text.replace(/&(?:#(\d{1,6})|#x([0-9a-f]{1,5})|([a-z]+));/gi, function (all, decimal, hex, name) {
    if (name) return HTML_ENTITIES[name] || all;
    return String.fromCodePoint(Math.min(decimal ? Number(decimal) : parseInt(hex, 16), 0x10ffff));
  });
}

// Lists the lines that start a paragraph in copied HTML. A line after a line break is left out, unless it is a
// forwarded mail header, because plain-text email arrives as wrapped lines with line breaks.
function paragraphStarts(html) {
  const source = String(html || '');
  const starts = new Set();
  if (!/<(?:p|li)[\s>]/i.test(source) || /MsoPlainText/i.test(source)) return [];
  let line = '';
  let row = '';
  let startsParagraph = true;
  function endLine() {
    const words = line.trim();
    if (words) {
      if (startsParagraph || MAIL_HEADER.test(words)) starts.add(paragraphKey(words));
      startsParagraph = false;
    }
    line = '';
  }
  for (const token of source.match(/<[^<>]*>|[^<]+|</g) || []) {
    if (!/^<[!/a-z]/i.test(token)) {
      const words = htmlText(token);
      line += words;
      row += words;
    } else if (/^<br[\s/>]/i.test(token)) {
      endLine();
    } else if (/^<\/?(?:p|div|li|ul|ol|table|tr|td|th|h[1-6]|blockquote|body)[\s>]/i.test(token)) {
      endLine();
      startsParagraph = true;
      if (/^<tr/i.test(token)) row = '';
      if (/^<\/tr/i.test(token)) starts.add(paragraphKey(row));
    }
  }
  endLine();
  starts.delete('');
  return Array.from(starts);
}

function htmlHasParagraphs(html) {
  return paragraphStarts(html).length > 0;
}

module.exports = {
  htmlHasParagraphs,
  paragraphStarts,
  MAX_PAGES,
  MAX_CHARS,
  MAX_FILE_BYTES,
  normalizePageRawLines,
  normalizePageLines,
  buildFromPages,
  readLetterFile,
  readTextString,
  decodeTextBuffer,
  genericErrorMessage,
  failure
};
