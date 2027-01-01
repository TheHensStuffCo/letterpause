'use strict';

// Reads the words on one picture of a page. Runs in its own process, so a bad picture cannot stop the app.
// It uses Tesseract, which is part of Letterpause. It has no network code.

const fs = require('node:fs');
const path = require('node:path');

const CORE = 'tesseract-core-simd-lstm';
const GOOD_CONFIDENCE = 70;
const SMALLEST_TILT = 0.005;
const COLOR_PNG = 0;
// The picture's own "this way up" numbers for a turn of 0, 90, 180 and 270 degrees.
const TURNS = [1, 6, 3, 8];

function orientationOf(bytes) {
  const match = /1 18 0 3 0 0 0 1 0 ([1-8])\b/.exec(Array.from(bytes.subarray(0, 500)).join(' ')) ||
    /18 1 3 0 1 0 0 0 ([1-8])\b/.exec(Array.from(bytes.subarray(0, 500)).join(' '));
  return match ? TURNS.indexOf(Number(match[1])) : 0;
}

function parseTsv(tsv) {
  const words = [];
  for (const row of String(tsv || '').split('\n')) {
    const cells = row.split('\t');
    if (cells[0] !== '5' || cells.length < 12) continue;
    const text = cells.slice(11).join(' ').trim();
    if (!text) continue;
    words.push({
      text: text,
      confidence: Number(cells[10]),
      paragraph: cells[2] + '.' + cells[3],
      line: cells[2] + '.' + cells[3] + '.' + cells[4],
      x: Number(cells[6]), y: Number(cells[7]), w: Number(cells[8]), h: Number(cells[9])
    });
  }
  return words;
}

async function readPage(readerDir, picturePath) {
  const Core = require(path.join(readerDir, CORE + '.js'));
  const reader = await Core({ wasmBinary: fs.readFileSync(path.join(readerDir, CORE + '.wasm')), print() {}, printErr() {} });
  reader.FS.writeFile('eng.traineddata', fs.readFileSync(path.join(readerDir, 'eng.traineddata')));
  const api = new reader.TessBaseAPI();
  if (api.Init(null, 'eng', 1) !== 0) return { ok: false, code: 'reader_failed' };
  const bytes = fs.readFileSync(picturePath);
  reader.FS.writeFile('/input', bytes);
  const base = Math.max(0, orientationOf(bytes));
  let best = null;
  for (let turn = 0; turn < 4; turn += 1) {
    const orientation = TURNS[(base + turn) % 4];
    if (api.SetImageFile(orientation, 0) === 1) return { ok: false, code: 'not_a_picture' };
    api.FindLines();
    const tilt = api.GetGradient ? api.GetGradient() : api.GetAngle();
    if (Math.abs(tilt) >= SMALLEST_TILT) api.SetImageFile(orientation, tilt);
    api.Recognize(null);
    const words = parseTsv(api.GetTSVText(0));
    const confidence = words.length ? api.MeanTextConf() : 0;
    if (!best || confidence > best.confidence) {
      api.WriteImage(COLOR_PNG, '/image.png');
      best = { confidence: confidence, turn: turn * 90, words: words, picture: Buffer.from(reader.FS.readFile('/image.png')) };
    }
    if (confidence >= GOOD_CONFIDENCE) break;
  }
  return Object.assign({ ok: true }, best);
}

if (process.send) {
  process.once('message', function (job) {
    readPage(job.readerDir, job.picturePath).then(
      function (answer) { process.send(answer, function () { process.exit(0); }); },
      function () { process.send({ ok: false, code: 'not_a_picture' }, function () { process.exit(0); }); }
    );
  });
}

module.exports = { readPage, parseTsv, orientationOf };
