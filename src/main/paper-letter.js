'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { buildPage, wordsForParts } = require('./page-text');
const { buildFromPages, MAX_PAGES, MAX_FILE_BYTES } = require('./letter-input');

const TEMP_PREFIX = 'letterpause-scan-';
const PICTURE_TYPES = Object.freeze(['jpg', 'jpeg', 'png']);
const BOX_MARGIN = 24;
const PICTURE_WIDTH = 1400;
const MOST_NUMBERS = 3;
const CHECK_PAPER = 'Check this against your paper letter.';
const MESSAGES = Object.freeze({
  no_scanner: 'I could not find a scanner. Turn the scanner on, check its cable or Wi-Fi, and try again.',
  offline: 'The scanner is not answering. Check that it is on, and try again.',
  busy: 'The scanner is busy. Wait a moment, and try again.',
  warming_up: 'The scanner is warming up. Wait a moment, and try again.',
  paper_empty: 'The scanner has no paper in it. Put the letter in, and try again.',
  paper_jam: 'The paper is stuck in the scanner. Take it out, and try again.',
  paper_problem: 'The scanner has a problem with the paper. Put it in again, and try again.',
  cover_open: 'The scanner is open. Close it, and try again.',
  needs_attention: 'The scanner needs help. Look at its lights or screen, and try again.',
  timeout: 'The scanner took too long. Check it, and try again.',
  scan_failed: 'I could not scan the letter. Check the scanner, and try again.',
  unreadable: 'I could not read this page. Put it flat and straight, with the printed side facing the scanner, and try again.',
  picture_unreadable: 'I could not read this picture. Use a sharp picture of the whole page, flat and in good light, with no shadow.',
  not_a_picture: 'I could not open this picture. Use a JPG or PNG picture.',
  picture_too_large: 'This picture is larger than 25 MB. I can\'t open it.',
  too_many: 'I can read up to ' + MAX_PAGES + ' pages.',
  no_access: 'The scanner is not answering. Check that it is on and connected, and try again.',
  helper_missing: 'A part of Letterpause is missing, so I can\'t scan. Install Letterpause again.',
  reader_failed: 'I could not read this page. Please try again.'
});

function listOf(numbers) {
  const some = numbers.slice(0, MOST_NUMBERS);
  const text = some.length > 1 ? some.slice(0, -1).join(', ') + ' and ' + some[some.length - 1] : some[0];
  return numbers.length > MOST_NUMBERS ? text + ' and other numbers' : text;
}

function failure(code) {
  return { ok: false, code: code, message: MESSAGES[code] || MESSAGES.scan_failed };
}

// Keeps the pages of one paper letter in memory. Nothing is saved: a scan is a temporary file until it is read.
function createPaperLetter(options) {
  const helper = options.helper;
  const readPicture = options.readPicture;
  const cropPicture = options.cropPicture;
  const onProgress = options.onProgress || function () {};
  const tempRoot = options.tempRoot || os.tmpdir();
  let pages = [];
  let parts = null;
  let running = null;

  function clear() {
    pages = [];
    parts = null;
  }

  function cancel() {
    if (running) running.abort();
  }

  // A scan left behind by a crash or a power cut is removed the next time the app starts.
  function removeLeftovers() {
    let names = [];
    try { names = fs.readdirSync(tempRoot); } catch (_error) { return; }
    for (const name of names) {
      if (name.startsWith(TEMP_PREFIX)) fs.rmSync(path.join(tempRoot, name), { recursive: true, force: true, maxRetries: 2 });
    }
  }

  async function readPage(picturePath, signal) {
    const first = await readPicture(picturePath, signal);
    if (!first.ok) return first;
    const second = await helper.read(picturePath, first.turn, signal);
    if (signal.aborted) return { ok: false, code: 'cancelled' };
    const page = buildPage(first.words, first.confidence, second.ok ? second.words : null);
    return { ok: true, page: Object.assign(page, { picture: page.readable ? first.picture : null }) };
  }

  function toInput(allPages, feederFull) {
    const input = buildFromPages(allPages.map((page, index) => ({ pageNumber: index + 1, text: page.text })));
    if (!input.ok) return input;
    const warnings = [];
    allPages.forEach(function (page, index) {
      const where = allPages.length > 1 ? ' on page ' + (index + 1) : '';
      if (!page.readable) warnings.push('I could not read page ' + (index + 1) + '. This letter may be incomplete.');
      if (page.notes.includes('number')) warnings.push('I may have missed a number' + where + '. Look for ' + listOf(page.missed) + ' on the paper.');
      if (page.notes.includes('not')) warnings.push('I may have missed the word \u201cnot\u201d' + where + '. Check the paper.');
      if (page.notes.includes('alone')) warnings.push('Check every number' + where + ' on the paper.');
    });
    if (feederFull) warnings.push('I read ' + MAX_PAGES + ' pages. That is the most I can read. If your letter has more pages, they are not here.');
    return Object.assign(input, { warnings: warnings, isPaper: true, copiedParagraphs: allPages.flatMap((page) => page.starts) });
  }

  // Runs one job at a time. Pages are kept only when the whole job worked.
  async function start(add, job) {
    if (running) return { ok: false, code: 'cancelled' };
    const mine = new AbortController();
    running = mine;
    const before = add ? pages : [];
    try {
      const found = await job(before.length, mine.signal);
      if (mine.signal.aborted) return { ok: false, code: 'cancelled' };
      if (!found.ok) return found;
      const all = before.concat(found.pages);
      const input = toInput(all, Boolean(found.feederFull));
      if (input.ok) {
        pages = all;
        parts = null;
      }
      return input;
    } finally {
      running = null;
    }
  }

  function scan(scannerId, add) {
    return start(add, async function (pagesBefore, signal) {
      const folder = fs.mkdtempSync(path.join(tempRoot, TEMP_PREFIX));
      const found = [];
      let feederOnly = false;
      try {
        while (pagesBefore + found.length < MAX_PAGES) {
          const number = pagesBefore + found.length + 1;
          const file = path.join(folder, 'page-' + number + '.png');
          onProgress({ step: 'scan', page: number });
          const scanned = await helper.scan(scannerId, file, feederOnly, signal);
          if (signal.aborted) return failure('cancelled');
          if (!scanned.ok) {
            // An empty feeder after the first page means that every page is done.
            if (feederOnly && scanned.error === 'paper_empty') break;
            return failure(MESSAGES[scanned.error] ? scanned.error : scanned.error === 'scanner_not_found' ? 'no_scanner' : 'scan_failed');
          }
          onProgress({ step: 'read', page: number });
          const read = await readPage(file, signal);
          fs.rmSync(file, { force: true });
          if (!read.ok) return failure(read.code === 'cancelled' ? 'cancelled' : 'reader_failed');
          found.push(read.page);
          if (scanned.source !== 'feeder') break;
          feederOnly = true;
        }
      } finally {
        fs.rmSync(folder, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 });
      }
      if (!found.length) return failure('too_many');
      const feederFull = feederOnly && pagesBefore + found.length === MAX_PAGES;
      return found.some((page) => page.readable) ? { ok: true, pages: found, feederFull: feederFull } : failure('unreadable');
    });
  }

  function openPictures(files, add) {
    return start(add, async function (pagesBefore, signal) {
      if (pagesBefore + files.length > MAX_PAGES) return failure('too_many');
      const found = [];
      for (const file of files) {
        if (!PICTURE_TYPES.includes(path.extname(file).slice(1).toLowerCase())) return failure('not_a_picture');
        try { if (fs.statSync(file).size > MAX_FILE_BYTES) return failure('picture_too_large'); } catch (_error) { return failure('not_a_picture'); }
        onProgress({ step: 'read', page: pagesBefore + found.length + 1 });
        const read = await readPage(file, signal);
        if (!read.ok) return failure(read.code === 'cancelled' ? 'cancelled' : read.code === 'not_a_picture' ? 'not_a_picture' : 'picture_unreadable');
        found.push(read.page);
      }
      return found.some((page) => page.readable) ? { ok: true, pages: found } : failure('picture_unreadable');
    });
  }

  // Adds the words to check to each part of the guide.
  function describeGuide(guide) {
    parts = wordsForParts(guide.parts, pages);
    guide.paper = { pageCount: pages.length, canAdd: pages.length < MAX_PAGES };
    guide.pdfNotice = CHECK_PAPER;
    guide.parts.forEach(function (part, index) {
      part.checks = parts ? parts[index].checks : [];
      part.hasPicture = Boolean(parts && parts[index].boxes.length);
    });
    return guide;
  }

  // The piece of the page that holds one part, as pictures for the window.
  function partPictures(number) {
    const part = parts && parts[number - 1];
    if (!part) return [];
    return part.boxes.map(function (box) {
      const left = Math.max(0, Math.floor(box.left - BOX_MARGIN));
      const top = Math.max(0, Math.floor(box.top - BOX_MARGIN));
      return cropPicture(pages[box.page].picture, {
        x: left, y: top, width: Math.ceil(box.right + BOX_MARGIN) - left, height: Math.ceil(box.bottom + BOX_MARGIN) - top
      }, PICTURE_WIDTH);
    }).filter(Boolean);
  }

  return { scan, openPictures, describeGuide, partPictures, cancel, clear, removeLeftovers };
}

module.exports = { createPaperLetter, failure, MESSAGES, PICTURE_TYPES, TEMP_PREFIX };
