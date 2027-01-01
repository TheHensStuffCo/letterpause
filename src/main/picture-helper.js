'use strict';

const childProcess = require('node:child_process');
const path = require('node:path');

const HELPER_EXE = 'letterpause-picture-helper.exe';
const MAX_ANSWER_BYTES = 8 * 1024 * 1024;
const TIME_LIMITS = Object.freeze({ list: 20000, scan: 180000, read: 30000 });

// Runs the small Windows program that lists scanners, scans a page, or reads a picture as a second opinion.
function createPictureHelper(options) {
  const exePath = path.join(options.readerDir, HELPER_EXE);
  const execFile = options.execFile || childProcess.execFile;

  function run(args, signal) {
    return new Promise(function (resolve) {
      if (signal && signal.aborted) return resolve({ ok: false, error: 'cancelled' });
      execFile(exePath, args, { timeout: TIME_LIMITS[args[0]], maxBuffer: MAX_ANSWER_BYTES, windowsHide: true, killSignal: 'SIGKILL', signal: signal, encoding: 'utf8' }, function (error, stdout) {
        if (signal && signal.aborted) return resolve({ ok: false, error: 'cancelled' });
        let answer = null;
        try { answer = JSON.parse(stdout); } catch (_error) { /* The program stopped before it answered. */ }
        if (answer && typeof answer.ok === 'boolean') return resolve(answer);
        resolve({ ok: false, error: error && error.killed ? 'timeout' : error && error.code === 'ENOENT' ? 'helper_missing' : 'failed' });
      });
    });
  }

  return {
    list: (signal) => run(['list'], signal),
    scan: (id, outFile, feederOnly, signal) => run(['scan', id, outFile, 'color'].concat(feederOnly ? ['feeder'] : []), signal),
    read: (picturePath, turn, signal) => run(['read', picturePath, String(turn)], signal)
  };
}

module.exports = { createPictureHelper, HELPER_EXE, TIME_LIMITS };
