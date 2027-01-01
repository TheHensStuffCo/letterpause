'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { buildPage, wordsForParts } = require('../src/main/page-text');
const { createPaperLetter, MESSAGES, TEMP_PREFIX } = require('../src/main/paper-letter');
const { createPictureHelper, HELPER_EXE } = require('../src/main/picture-helper');
const { readPicture } = require('../src/main/page-reader');
const { parseTsv, orientationOf } = require('../src/main/page-reader-worker');
const { buildGuide } = require('../src/main/guide');
const reader = require('../scripts/get-reader');

const ROOT = path.join(__dirname, '..');
const BILL = path.join(__dirname, 'fixtures', 'pictures', 'made-up-bill.png');
const TODAY = { today: '2027-01-01' };
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');

// Lays words out as a page: each line is text, "  |  " is a wide gap, and "~" in front makes a word unsure.
function page(lines) {
  const words = [];
  lines.forEach(function (line, index) {
    let x = 50;
    for (const piece of line.text.split(' ')) {
      if (piece === '|') { x += 400; continue; }
      const unsure = piece.startsWith('~');
      const text = unsure ? piece.slice(1) : piece;
      words.push({ text, confidence: unsure ? 50 : 95, paragraph: String(line.paragraph || 1), line: 'l' + index, x, y: 50 + index * 40, w: text.length * 15, h: 25 });
      x += text.length * 15 + 12;
    }
  });
  return words;
}
const second = (text) => text.split(' ').map((word) => ({ text: word }));

function tempRoot(t) {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'letterpause-test-'));
  t.after(() => fs.rmSync(folder, { recursive: true, force: true }));
  return folder;
}

// A pretend scanner and a pretend reader. Each scanned page is one list of lines.
function setup(t, scans, options) {
  const root = tempRoot(t);
  const calls = [];
  const letter = createPaperLetter(Object.assign({
    tempRoot: root,
    cropPicture: (picture, box, widest) => ({ picture, box, widest }),
    readPicture: async (file) => {
      const lines = JSON.parse(fs.readFileSync(file, 'utf8'));
      return { ok: true, confidence: lines.confidence || 95, turn: 0, words: page(lines.lines || lines), picture: 'picture ' + path.basename(file) };
    },
    helper: {
      scan: async (id, file, feederOnly) => {
        calls.push({ id, feederOnly, name: path.basename(file) });
        const next = scans.shift() || { error: 'paper_empty' };
        if (next.error) return { ok: false, error: next.error };
        fs.writeFileSync(file, JSON.stringify(next.lines));
        return { ok: true, source: next.source || 'flatbed' };
      },
      read: async (file) => {
        const lines = JSON.parse(fs.readFileSync(file, 'utf8'));
        return { ok: true, words: (lines.lines || lines).flatMap((line) => second(line.text.replace(/~|\| /g, ''))) };
      }
    }
  }, options));
  return { letter, calls, root };
}

const PAGE_ONE = [{ text: 'Dear Ms. Carter,' }, { text: 'Please pay $20.00 by January 12, 2027.', paragraph: 2 }];
const PAGE_TWO = [{ text: 'NORTHFIELD WATER SERVICE' }, { text: 'Call 555-0168 with questions.', paragraph: 2 }];

test('a number the two readers disagree on is marked, and a wrong digit is not called missing', function () {
  const built = buildPage(page([{ text: 'Sewer | $2856' }, { text: 'Total due | $74.63' }]), 90, second('Sewer $28.56 Total due $74.63'));
  assert.deepEqual(built.words.filter((word) => word.check).map((word) => word.text), ['$2856']);
  assert.deepEqual(built.notes, []);
});

test('a number only the second reader saw is named, even when a stray mark was read as a number', function () {
  const built = buildPage(page([{ text: 'A missed visit costs 4' }]), 90, second('A missed visit costs $35.00'));
  assert.deepEqual(built.notes, ['number']);
  assert.deepEqual(built.missed, ['$35.00']);
  assert.equal(built.words.find((word) => word.text === '4').check, true);
});

test('a number that Windows cut in two is the same number, but two numbers side by side are not one', function () {
  const same = buildPage(page([{ text: 'Please pay $1,284.50 today' }]), 90, second('Please pay $1, 284.50 today'));
  assert.deepEqual(same.notes, []);
  assert.ok(same.words.every((word) => !word.check));
  const other = buildPage(page([{ text: 'Please take 1020 mg today' }]), 90, second('Please take 10 20 mg today'));
  assert.equal(other.words.find((word) => word.text === '1020').check, true);
});

test('a page is refused when Windows sees far more words on it', function () {
  const words = page([{ text: 'Dear Ms. Carter, please call us.' }]);
  assert.equal(buildPage(words, 90, second('Dear Ms. Carter, please call us.')).readable, true);
  assert.equal(buildPage(words, 90, second('Dear Ms. Carter, please call us. Do not take your pills today.')).readable, false);
});

test('a page with very many doubtful words is refused, and a few doubtful words are only marked', function () {
  const line = (unsure) => Array.from({ length: 40 }, (_, index) => (index < unsure ? '~' : '') + 'word').join(' ');
  assert.equal(buildPage(page([{ text: line(10) }]), 80, null).readable, true);
  assert.equal(buildPage(page([{ text: line(11) }]), 80, null).readable, false);
  assert.equal(buildPage(page([{ text: '~Pay ~this ~bill now' }]), 80, null).readable, true);
});

test('a "not" only the second reader saw gives a warning', function () {
  const built = buildPage(page([{ text: 'You may drive home after the test.' }]), 90, second('You may not drive home after the test.'));
  assert.deepEqual(built.notes, ['not']);
});

test('without a second reader, less certain numbers are marked and the page says so', function () {
  const words = page([{ text: 'Pay $20.00 by Friday' }]);
  words[1].confidence = 85;
  const built = buildPage(words, 90, null);
  assert.equal(built.words[1].check, true);
  assert.deepEqual(built.notes, ['alone']);
});

test('pages that are empty or read badly are refused, and lines of stray marks are left out', function () {
  assert.equal(buildPage([], 0, null).readable, false);
  assert.equal(buildPage(page([{ text: 'one two three four' }]), 45, null).readable, false);
  const built = buildPage(page([{ text: 'Dear Ms. Carter,' }, { text: '; |' }, { text: 'Please call us.' }]), 90, second('Dear Ms. Carter, Please call us.'));
  assert.doesNotMatch(built.text, /;/);
});

test('rows of a bill and short lines stay apart, and wrapped sentences stay together', function () {
  const lines = [
    { text: 'Water used | $41.07' }, { text: 'Late fee | $5.00' }, { text: 'Total due | $74.63' },
    { text: 'We will not shut off your water before the first day of', paragraph: 2 }, { text: 'February. Please call us if you need more time to pay.', paragraph: 2 }
  ];
  const input = { built: buildPage(page(lines), 90, null) };
  assert.deepEqual(input.built.text.split(/\n\n/).map((block) => block.trim()).filter(Boolean), [
    'Water used $41.07', 'Late fee $5.00', 'Total due $74.63',
    'We will not shut off your water before the first day of\nFebruary. Please call us if you need more time to pay.'
  ]);
});

test('one press scans a page, opens the letter, and deletes the scan', async function (t) {
  const { letter, calls, root } = setup(t, [{ lines: PAGE_ONE }]);
  const input = await letter.scan('scanner-1', false);
  assert.equal(input.ok, true);
  assert.deepEqual(calls, [{ id: 'scanner-1', feederOnly: false, name: 'page-1.png' }]);
  assert.deepEqual(fs.readdirSync(root), []);
  const guide = letter.describeGuide(buildGuide(input, TODAY));
  assert.deepEqual(guide.parts.map((part) => part.text), ['Dear Ms. Carter,', 'Please pay $20.00 by January 12, 2027.']);
  assert.ok(guide.parts.every((part) => part.hasPicture));
  assert.equal(letter.partPictures(1)[0].picture, 'picture page-1.png');
  letter.clear();
  assert.deepEqual(letter.partPictures(1), []);
});

test('a feeder is read until it is empty, and a new page always starts a new part', async function (t) {
  const first = [{ text: 'Sincerely,' }, { text: 'Lakeside Clinic Scheduling' }];
  const { letter, calls } = setup(t, [{ lines: first, source: 'feeder' }, { lines: PAGE_TWO, source: 'feeder' }]);
  const input = await letter.scan('scanner-1', false);
  assert.deepEqual(calls.map((call) => call.feederOnly), [false, true, true]);
  const texts = letter.describeGuide(buildGuide(input, TODAY)).parts.map((part) => part.text);
  assert.ok(texts.includes('NORTHFIELD WATER SERVICE'), texts.join(' / '));
});

test('a feeder letter that fills all ten pages says that there may be more', async function (t) {
  const { letter, calls, root } = setup(t, Array.from({ length: 12 }, () => ({ lines: PAGE_TWO, source: 'feeder' })));
  const input = await letter.scan('scanner-1', false);
  assert.equal(input.pageCount, 10);
  assert.equal(calls.length, 10);
  assert.ok(input.warnings.includes('I read 10 pages. That is the most I can read. If your letter has more pages, they are not here.'));
  assert.deepEqual(fs.readdirSync(root), []);
  const short = setup(t, [{ lines: PAGE_TWO, source: 'feeder' }]);
  assert.deepEqual((await short.letter.scan('scanner-1', false)).warnings, []);
});

test('another page is added after the first, and a failed page keeps the letter', async function (t) {
  const { letter, root } = setup(t, [{ lines: PAGE_ONE }, { error: 'paper_jam' }, { lines: PAGE_TWO }]);
  await letter.scan('scanner-1', false);
  const failed = await letter.scan('scanner-1', true);
  assert.equal(failed.message, MESSAGES.paper_jam);
  assert.deepEqual(fs.readdirSync(root), []);
  const input = await letter.scan('scanner-1', true);
  assert.equal(input.pageCount, 2);
  assert.equal(letter.describeGuide(buildGuide(input, TODAY)).paper.pageCount, 2);
});

test('cancelling a scan deletes it and opens nothing', async function (t) {
  const { letter, root } = setup(t, [], {
    helper: {
      scan: (id, file, feederOnly, signal) => new Promise(function (resolve) {
        fs.writeFileSync(file, 'half a page');
        signal.addEventListener('abort', () => resolve({ ok: false, error: 'cancelled' }));
      })
    }
  });
  const running = letter.scan('scanner-1', false);
  letter.cancel();
  assert.equal((await running).code, 'cancelled');
  assert.deepEqual(fs.readdirSync(root), []);
});

test('scans left by a crash are removed, and nothing else is', function (t) {
  const { letter, root } = setup(t, []);
  fs.mkdirSync(path.join(root, TEMP_PREFIX + 'abc'));
  fs.writeFileSync(path.join(root, TEMP_PREFIX + 'abc', 'page-1.png'), 'x');
  fs.writeFileSync(path.join(root, 'something-else.txt'), 'x');
  letter.removeLeftovers();
  assert.deepEqual(fs.readdirSync(root), ['something-else.txt']);
});

test('only JPG and PNG pictures of a fair size are opened, up to ten pages, and they are never deleted', async function (t) {
  const { letter, root } = setup(t, []);
  const file = (name, lines) => { const full = path.join(root, name); fs.writeFileSync(full, JSON.stringify(lines)); return full; };
  const good = file('one.JPG', PAGE_ONE);
  assert.equal((await letter.openPictures([good, file('two.png', PAGE_TWO)], false)).pageCount, 2);
  assert.ok(fs.existsSync(good));
  assert.equal((await letter.openPictures([file('three.gif', PAGE_ONE)], false)).code, 'not_a_picture');
  assert.equal((await letter.openPictures([path.join(root, 'gone.png')], false)).code, 'not_a_picture');
  assert.equal((await letter.openPictures(Array(11).fill(good), false)).code, 'too_many');
  assert.equal((await letter.openPictures([file('bad.png', { confidence: 40, lines: PAGE_ONE })], false)).code, 'picture_unreadable');
});

test('every part finds its own words on the page, also when a word appears twice', function () {
  const words = page([{ text: 'Pay ~20 now' }, { text: 'Pay 20 later' }]);
  const built = buildPage(words, 90, second('Pay 20 now Pay 20 later'));
  const found = wordsForParts([{ text: 'Pay 20 now' }, { text: 'Pay 20 later' }], [built]);
  assert.deepEqual(found[0].checks, [{ start: 4, end: 6, text: '20' }]);
  assert.deepEqual(found[1].checks, []);
  assert.ok(found[1].boxes[0].top > found[0].boxes[0].top);
  assert.equal(wordsForParts([{ text: 'Other words' }], [built]), null);
});

test('the helper is started without a shell, with time limits, and a broken answer is a failure', async function () {
  const calls = [];
  let answer = [null, '{"ok":true,"scanners":[]}'];
  const helper = createPictureHelper({ readerDir: 'X', execFile: (file, args, options, done) => { calls.push({ file, args, options }); done(answer[0], answer[1]); } });
  assert.deepEqual(await helper.list(), { ok: true, scanners: [] });
  await helper.scan('id', 'out.png', false);
  await helper.scan('id', 'out.png', true);
  await helper.read('in.png', 90);
  assert.deepEqual(calls.map((call) => call.args), [['list'], ['scan', 'id', 'out.png', 'color'], ['scan', 'id', 'out.png', 'color', 'feeder'], ['read', 'in.png', '90']]);
  for (const call of calls) {
    assert.equal(call.file, path.join('X', HELPER_EXE));
    assert.equal(call.options.shell, undefined);
    assert.ok(call.options.timeout > 0);
  }
  answer = [new Error('stopped'), 'not JSON'];
  assert.deepEqual(await helper.list(), { ok: false, error: 'failed' });
  answer = [Object.assign(new Error('slow'), { killed: true }), ''];
  assert.deepEqual(await helper.list(), { ok: false, error: 'timeout' });
  answer = [Object.assign(new Error('gone'), { code: 'ENOENT' }), ''];
  assert.deepEqual(await helper.list(), { ok: false, error: 'helper_missing' });
});

test('the reader really reads a made-up bill with the files that are shipped', { timeout: 120000 }, async function (t) {
  const folder = tempRoot(t);
  reader.copyReadingFiles(folder);
  const answer = await readPicture(folder, BILL, {});
  assert.equal(answer.ok, true);
  assert.equal(answer.turn, 0);
  const text = answer.words.map((word) => word.text).join(' ');
  for (const expected of ['January 12, 2027', 'We will not shut off', '$41.07', '$74.63', '555-0168']) assert.ok(text.includes(expected), expected + ' in ' + text);
  assert.equal(answer.picture.subarray(1, 4).toString(), 'PNG');
  const broken = path.join(folder, 'broken.png');
  fs.writeFileSync(broken, 'this is not a picture');
  assert.deepEqual(await readPicture(folder, broken, {}), { ok: false, code: 'not_a_picture' });
  assert.equal((await readPicture(folder, BILL, { signal: AbortSignal.abort() })).code, 'cancelled');
  assert.equal((await readPicture(folder, BILL, { timeoutMs: 1 })).code, 'read_timeout');
});

test('the word list and the way up are read from what the reader and the camera say', function () {
  assert.deepEqual(parseTsv('1\t1\t0\t0\t0\t0\t0\t0\t9\t9\t-1\t\n5\t1\t2\t1\t3\t1\t10\t20\t30\t40\t91.5\tDear\n'), [
    { text: 'Dear', confidence: 91.5, paragraph: '2.1', line: '2.1.3', x: 10, y: 20, w: 30, h: 40 }
  ]);
  assert.equal(orientationOf(Buffer.from([1, 18, 0, 3, 0, 0, 0, 1, 0, 6, 0, 0])), 1);
  assert.equal(orientationOf(Buffer.from('no camera note')), 0);
});

test('the reader is a fixed set of files, and the reading code has no network and keeps nothing', function () {
  assert.deepEqual(reader.READING_FILES.map((file) => file.name), ['tesseract-core-simd-lstm.js', 'tesseract-core-simd-lstm.wasm', 'eng.traineddata']);
  const pkg = JSON.parse(read('package.json'));
  assert.equal(pkg.devDependencies['tesseract.js-core'], '7.0.0');
  assert.equal(pkg.devDependencies['@tesseract.js-data/eng'], '1.0.0');
  for (const name of ['Apache License', 'Leptonica', 'Independent JPEG Group', 'libpng', 'zlib', 'libtiff', 'libwebp', 'giflib', 'openlibm']) {
    assert.match(read('third-party/LICENSE-page-reader.txt'), new RegExp(name, 'i'), name);
  }
  // The worker writes only into the reader's own memory, never to the disk.
  const worker = read('src/main/page-reader-worker.js');
  assert.deepEqual(worker.match(/\S*writeFile\S*\(/g), ['reader.FS.writeFile(', 'reader.FS.writeFile(']);
  const helper = read('helper/letterpause-picture-helper.cs');
  assert.doesNotMatch(helper, /System\.Net|HttpClient|WebClient|Socket|Process\.Start|Registry/);
});

test('the home screen has the two paper buttons', function () {
  const html = read('src/renderer/index.html');
  assert.match(html, /id="scan-button"[\s\S]{0,600}?Import from scanner/);
  assert.match(html, /id="picture-button"[\s\S]{0,600}?Select an image/);
});
