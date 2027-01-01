'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createAiSetup, MESSAGES } = require('../src/main/ai-setup');
const { ENGINE_FILES, RUNTIME_FILES, SOURCES } = require('../scripts/get-engine');

const ROOT = path.join(__dirname, '..');

function make(options) {
  const settings = options || {};
  const calls = [];
  const states = [];
  let whole = Boolean(settings.ready);
  let part = settings.part || 0;
  const modelFile = {
    isReady: () => whole,
    percentDone: () => (whole ? 100 : part),
    hasFiles: () => whole || part > 0,
    removePart: () => { calls.push('remove part'); part = 0; },
    remove: () => {
      calls.push('remove');
      if (settings.locked) throw new Error('locked');
      whole = false;
      part = 0;
    },
    download: async (input) => {
      calls.push('download');
      if (settings.download) return settings.download(input, (percent) => { part = percent; });
      part = 40;
      input.onProgress(40);
      input.onVerify();
      whole = true;
      return { ok: true };
    }
  };
  const engine = {
    isInstalled: () => !settings.noEngine,
    start: async () => { calls.push('start'); return settings.start || { ok: true }; },
    stop: async () => { calls.push('stop'); }
  };
  const setup = createAiSetup({ engine, modelFile, onState: (state) => states.push(state.status) });
  return { setup, calls, states };
}

const untilStopped = (input, setPart) => new Promise((resolve) => {
  setPart(30);
  input.onProgress(30);
  input.signal.addEventListener('abort', () => setTimeout(() => resolve({ ok: false, reason: 'cancelled' }), 20));
});

test('asking for the state downloads and starts nothing', () => {
  for (const [options, status] of [[{}, 'missing'], [{ part: 20 }, 'paused'], [{ ready: true }, 'ready'], [{ noEngine: true }, 'error']]) {
    const { setup, calls } = make(options);
    assert.equal(setup.getState().status, status);
    assert.deepEqual(calls, []);
  }
});

test('Download gets the model, checks it, starts the engine, and says Ready', async () => {
  const { setup, calls, states } = make();
  const first = setup.download();
  assert.equal(setup.getState().status, 'downloading', 'the press shows at once');
  assert.equal(setup.download(), first, 'a second press joins the first');
  await first;
  assert.deepEqual(states, ['downloading', 'downloading', 'downloading', 'verifying', 'starting', 'ready']);
  assert.deepEqual(calls, ['download', 'start']);
  assert.deepEqual(setup.getState(), { status: 'ready', message: 'Ready.', percent: 100, hasFiles: true });
});

test('Pause keeps the part, Cancel removes it, and a new download waits for the old one', async () => {
  const { setup, calls } = make({ download: untilStopped });
  setup.download();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(setup.getState().percent, 30);
  setup.pause();
  assert.equal(setup.getState().status, 'paused');
  setup.download();
  assert.deepEqual(calls, ['download'], 'the second download waits');
  await new Promise((resolve) => setTimeout(resolve, 60));
  assert.deepEqual(calls, ['download', 'download']);
  await setup.cancel();
  assert.deepEqual(calls, ['download', 'download', 'remove part']);
  assert.equal(setup.getState().status, 'missing');
});

test('each problem has its own plain message', async () => {
  for (const reason of ['no_internet', 'disk_space', 'cannot_save', 'bad_file', 'other']) {
    const { setup } = make({ download: async () => ({ ok: false, reason }) });
    await setup.download();
    assert.equal(setup.getState().status, 'error');
    assert.equal(setup.getState().message, MESSAGES[reason]);
  }
  const { setup } = make({ ready: true, start: { ok: false, reason: 'timeout' } });
  await setup.download();
  assert.equal(setup.getState().message, MESSAGES.start_failed);
});

test('Remove stops the engine before it deletes the model, and says when Windows refuses', async () => {
  const good = make({ ready: true });
  await good.setup.removeModel();
  assert.deepEqual(good.calls, ['stop', 'remove']);
  assert.equal(good.setup.getState().status, 'missing');
  const bad = make({ ready: true, locked: true });
  await bad.setup.removeModel();
  assert.equal(bad.setup.getState().message, MESSAGES.cannot_remove);
});

test('the engine files come from fixed, checked downloads, and every license is there', () => {
  for (const source of SOURCES) {
    assert.match(source.url, /^https:\/\/(github\.com\/ggml-org\/llama\.cpp|files\.pythonhosted\.org)\//);
    assert.match(source.sha256, /^[0-9a-f]{64}$/);
  }
  assert.ok(ENGINE_FILES.includes('llama-server.exe'));
  assert.equal(RUNTIME_FILES.length, 3);
  for (const name of ['NOTICE.txt', 'LICENSE-llama.cpp.txt', 'LICENSE-LLVM-OpenMP.txt', 'LICENSE-cpp-httplib.txt', 'LICENSE-jsonhpp.txt', 'LICENSE-shaderc.txt']) {
    assert.ok(fs.existsSync(path.join(ROOT, 'third-party', name)), name);
  }
  assert.match(fs.readFileSync(path.join(ROOT, '.gitignore'), 'utf8'), /^vendor\/$/m);
});
