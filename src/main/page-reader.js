'use strict';

const path = require('node:path');
const { fork } = require('node:child_process');

const READ_TIMEOUT_MS = 90000;
const WORKER_PATH = path.join(__dirname, 'page-reader-worker.js');

// Reads one picture in a separate process. Stops it after the time limit, or when the person cancels.
function readPicture(readerDir, picturePath, options) {
  const settings = options || {};
  return new Promise(function (resolve) {
    let child = null;
    let timer = null;
    let settled = false;
    function finish(answer) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (settings.signal) settings.signal.removeEventListener('abort', onAbort);
      if (child) {
        child.removeAllListeners();
        child.on('error', function () {});
        child.kill('SIGKILL');
      }
      resolve(answer);
    }
    function onAbort() { finish({ ok: false, code: 'cancelled' }); }
    if (settings.signal) {
      if (settings.signal.aborted) return resolve({ ok: false, code: 'cancelled' });
      settings.signal.addEventListener('abort', onAbort);
    }
    try {
      child = fork(settings.workerPath || WORKER_PATH, [], { execArgv: [], stdio: ['ignore', 'ignore', 'ignore', 'ipc'], serialization: 'advanced', windowsHide: true });
    } catch (_error) {
      return finish({ ok: false, code: 'reader_failed' });
    }
    timer = setTimeout(function () { finish({ ok: false, code: 'read_timeout' }); }, settings.timeoutMs || READ_TIMEOUT_MS);
    child.on('message', function (answer) { finish(answer && typeof answer === 'object' ? answer : { ok: false, code: 'reader_failed' }); });
    child.on('error', function () { finish({ ok: false, code: 'reader_failed' }); });
    child.on('exit', function () { finish({ ok: false, code: 'reader_failed' }); });
    child.send({ readerDir: readerDir, picturePath: picturePath }, function (error) { if (error) finish({ ok: false, code: 'reader_failed' }); });
  });
}

module.exports = { readPicture, READ_TIMEOUT_MS };
