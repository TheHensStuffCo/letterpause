'use strict';

const path = require('node:path');
const { fork } = require('node:child_process');

const PDF_TIMEOUT_MS = 20000;
const PDF_MEMORY_MB = 400;
const PDF_HEAP_MB = 384;
const WORKER_PATH = path.join(__dirname, 'pdf-worker.js');

function runPdfProcess(filePath, options) {
  const settings = options || {};
  const timeoutMs = Number.isFinite(settings.timeoutMs) && settings.timeoutMs > 0 ? settings.timeoutMs : PDF_TIMEOUT_MS;
  const memoryLimitMb = Number.isFinite(settings.memoryLimitMb) && settings.memoryLimitMb > 0 ? settings.memoryLimitMb : PDF_MEMORY_MB;

  return new Promise((resolve) => {
    let settled = false;
    let timer = null;
    let child = null;

    function finish(result) {
      if (settled) return;
      settled = true;
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      if (child) {
        child.removeAllListeners();
        if (!child.killed) {
          try { child.kill('SIGKILL'); } catch (_error) {}
        }
      }
      resolve(result);
    }

    try {
      child = fork(WORKER_PATH, [], {
        execArgv: ['--max-old-space-size=' + PDF_HEAP_MB],
        stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
        windowsHide: true
      });
    } catch (_error) {
      resolve({ ok: false, code: 'pdf_failed' });
      return;
    }

    timer = setTimeout(() => finish({ ok: false, code: 'pdf_timeout' }), timeoutMs);

    child.on('message', (message) => {
      if (!message || typeof message !== 'object') {
        finish({ ok: false, code: 'pdf_failed' });
        return;
      }
      finish(message);
    });
    child.on('error', () => finish({ ok: false, code: 'pdf_failed' }));
    child.on('exit', (code) => {
      if (settled) return;
      if (code === 134 || code === 137 || code === 3) {
        finish({ ok: false, code: 'pdf_failed' });
      } else {
        finish({ ok: false, code: 'pdf_failed' });
      }
    });

    try {
      child.send({ filePath: filePath, memoryLimitMb: memoryLimitMb });
    } catch (_error) {
      finish({ ok: false, code: 'pdf_failed' });
    }
  });
}

module.exports = {
  runPdfProcess,
  PDF_TIMEOUT_MS,
  PDF_MEMORY_MB,
  PDF_HEAP_MB,
  WORKER_PATH
};
