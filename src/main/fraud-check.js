'use strict';

const http = require('node:http');
const { buildRequest } = require('./fraud-prompt');

const COMPLETION_PATH = '/completion';
const MAX_REPLY_BYTES = 1024 * 1024;
// The engine counts exactly and refuses a letter that does not fit.
// This limit only keeps letters that could never fit from being sent.
const MAX_CHARS = 20000;
// Covers starting the engine and reading the letter on a slow PC.
const TIMEOUT_MS = 180000;
const EXIT_WAIT_MS = 500;
const STATE_WORDS = Object.freeze(['running', 'flagged', 'not-flagged', 'failed']);

const DEFAULT_CLOCK = Object.freeze({
  setTimeout: function (fn, ms) { return setTimeout(fn, ms); },
  clearTimeout: function (id) { clearTimeout(id); }
});

function isTooLong(letter) {
  return typeof letter !== 'string' || letter.length > MAX_CHARS;
}

function readVerdict(reply) {
  if (!reply || typeof reply !== 'object' || Array.isArray(reply)) return 'failed';
  if (reply.error || reply.stop !== true || reply.truncated !== false || reply.stop_type === 'limit') return 'failed';
  if (typeof reply.content !== 'string') return 'failed';
  let parsed;
  try { parsed = JSON.parse(reply.content); } catch (_error) { return 'failed'; }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return 'failed';
  const keys = Object.keys(parsed);
  if (keys.length !== 1 || keys[0] !== 'verdict') return 'failed';
  if (parsed.verdict === 'fraud') return 'flagged';
  if (parsed.verdict === 'genuine') return 'not-flagged';
  return 'failed';
}

function createFraudClient(options) {
  const engine = options.engine;
  const isModelReady = options.isModelReady;
  const timeoutMs = Number.isFinite(options.timeoutMs) && options.timeoutMs > 0 ? options.timeoutMs : TIMEOUT_MS;
  const clock = options.clock || DEFAULT_CLOCK;

  // Resolves with the engine's reply, {} for an answer that cannot be used,
  // or null when the connection was lost.
  function ask(connection, body, signal) {
    return new Promise(function (resolve) {
      const payload = Buffer.from(body, 'utf8');
      const req = http.request({
        host: connection.host,
        port: connection.port,
        method: 'POST',
        path: COMPLETION_PATH,
        agent: false,
        signal: signal,
        headers: {
          Accept: 'application/json',
          Authorization: 'Bearer ' + connection.apiKey,
          'Content-Type': 'application/json',
          'Content-Length': String(payload.length)
        }
      }, function (res) {
        const chunks = [];
        let bytes = 0;
        res.on('error', function () { resolve(null); });
        res.on('close', function () { resolve(null); });
        if (res.statusCode !== 200) { res.resume(); resolve({}); return; }
        res.on('data', function (chunk) {
          bytes += chunk.length;
          if (bytes > MAX_REPLY_BYTES) { resolve({}); req.destroy(); return; }
          chunks.push(chunk);
        });
        res.on('end', function () {
          if (!res.complete) { resolve(null); return; }
          try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); } catch (_error) { resolve({}); }
        });
      });
      req.on('error', function () { resolve(null); });
      req.end(payload);
    });
  }

  async function run(body, signal) {
    // A graphics fault can end the engine during a check. It gets one more try,
    // which then runs on the processor.
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const started = await engine.start();
      if (signal.aborted || !started.ok) return 'failed';
      const connection = engine.getConnection();
      if (!connection) continue;
      const reply = await ask(connection, body, signal);
      if (signal.aborted) return 'failed';
      if (reply !== null) return readVerdict(reply);
      // Windows reports the end of the engine a moment after the connection drops.
      await new Promise(function (resolve) { setTimeout(resolve, EXIT_WAIT_MS); });
      if (engine.getConnection()) return 'failed';
    }
    return 'failed';
  }

  function checkLetter(letter, requestOptions) {
    const outer = requestOptions && requestOptions.signal ? requestOptions.signal : null;
    const failed = { state: 'failed' };
    if (typeof letter !== 'string' || letter.length === 0 || isTooLong(letter)) return Promise.resolve(failed);
    if ((outer && outer.aborted) || !isModelReady()) return Promise.resolve(failed);
    return new Promise(function (resolve) {
      const controller = new AbortController();
      const stop = function () { controller.abort(); finish(failed); };
      const timer = clock.setTimeout(stop, timeoutMs);
      function finish(result) {
        clock.clearTimeout(timer);
        if (outer) outer.removeEventListener('abort', stop);
        resolve(result);
      }
      if (outer) outer.addEventListener('abort', stop, { once: true });
      run(JSON.stringify(buildRequest(letter)), controller.signal).then(
        function (state) { finish({ state: state }); },
        function () { finish(failed); }
      );
    });
  }

  return { checkLetter: checkLetter };
}

function createFraudController(client, sendState) {
  let token = 0;
  let state = null;
  let active = null;

  function emit(word) {
    if (STATE_WORDS.indexOf(word) === -1) return;
    if (typeof sendState !== 'function') return;
    try { sendState(word); } catch (_error) {}
  }

  function cancel() {
    token += 1;
    if (active) {
      try { active.controller.abort(); } catch (_error) {}
      active = null;
    }
    state = null;
  }

  function start(letter) {
    cancel();
    const myToken = token;
    state = 'running';
    emit('running');
    if (typeof letter !== 'string' || letter.length === 0 || isTooLong(letter)) {
      state = 'failed';
      emit('failed');
      return Promise.resolve('failed');
    }
    const controller = new AbortController();
    active = { controller: controller };
    let pending;
    try {
      pending = Promise.resolve(client.checkLetter(letter, { signal: controller.signal }));
    } catch (_error) {
      pending = Promise.reject(_error);
    }
    return pending.then(function (result) {
      if (myToken !== token) return state;
      active = null;
      state = result && (result.state === 'flagged' || result.state === 'not-flagged') ? result.state : 'failed';
      emit(state);
      return state;
    }, function () {
      if (myToken !== token) return state;
      active = null;
      state = 'failed';
      emit('failed');
      return state;
    });
  }

  return { start: start, cancel: cancel, getState: function () { return state; } };
}

function createFraudService(options) {
  const isEnabled = typeof options.isEnabled === 'function' ? options.isEnabled : function () { return false; };
  const controller = createFraudController(options.client, options.sendState);
  let currentLetter = null;

  function openLetter(letter) {
    currentLetter = typeof letter === 'string' ? letter : null;
    if (!isEnabled() || currentLetter === null) {
      controller.cancel();
      return Promise.resolve(null);
    }
    return controller.start(currentLetter);
  }

  function clearLetter() {
    currentLetter = null;
    controller.cancel();
  }

  function setEnabled(enabled) {
    if (!enabled) controller.cancel();
    else if (isEnabled() && currentLetter !== null) controller.start(currentLetter);
  }

  function getState() {
    return isEnabled() ? controller.getState() : null;
  }

  return {
    openLetter: openLetter,
    clearLetter: clearLetter,
    setEnabled: setEnabled,
    getState: getState,
    close: clearLetter
  };
}

module.exports = {
  COMPLETION_PATH: COMPLETION_PATH,
  MAX_REPLY_BYTES: MAX_REPLY_BYTES,
  MAX_CHARS: MAX_CHARS,
  TIMEOUT_MS: TIMEOUT_MS,
  STATE_WORDS: STATE_WORDS,
  isTooLong: isTooLong,
  readVerdict: readVerdict,
  createFraudClient: createFraudClient,
  createFraudController: createFraudController,
  createFraudService: createFraudService
};
