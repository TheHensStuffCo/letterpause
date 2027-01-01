'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { fork } = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { engineArgs, engineEnvironment } = require('../src/main/ai-engine');
const { createFraudClient } = require('../src/main/fraud-check');
const { pretendEngine, readLog } = require('./helpers/pretend-app');

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function withEngine(mode, run, options) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'wita-engine-'));
  const engine = pretendEngine(directory, mode, options);
  try {
    await run({ engine, directory, client: createFraudClient({ engine, isModelReady: () => true }) });
  } finally {
    await engine.dispose();
    fs.rmSync(directory, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
}

function isRunning(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (_error) {
    return false;
  }
}

function pids(directory) {
  return readLog(directory).filter((line) => line.startsWith('start')).map((line) => Number(line.split(' ')[2]));
}

function askWithoutKey(connection) {
  return new Promise((resolve) => {
    http.request({ host: connection.host, port: connection.port, path: '/completion', method: 'POST' }, (res) => {
      res.resume();
      resolve(res.statusCode);
    }).end('{}');
  });
}

test('the engine is told to stay on this PC, offline, without logs or a web page', () => {
  const args = engineArgs({ modelPath: 'model.gguf', port: 5000 });
  assert.equal(args[args.indexOf('--host') + 1], '127.0.0.1');
  assert.equal(args[args.indexOf('--ctx-size') + 1], '4096');
  assert.equal(args[args.indexOf('--parallel') + 1], '1');
  for (const flag of ['--offline', '--log-disable', '--no-ui', '--no-slots']) assert.ok(args.includes(flag), flag);
  assert.ok(!args.some((arg) => /key/i.test(arg)), 'the key is not visible in the command line');
  const env = engineEnvironment({ PATH: 'x', LLAMA_ARG_HOST: '0.0.0.0', HF_TOKEN: 'y' }, 'secret');
  assert.deepEqual(env, { PATH: 'x', LLAMA_API_KEY: 'secret' });
});

test('the engine starts once, answers only with its key, and gets a new key each time', async () => {
  await withEngine('normal', async ({ engine, directory, client }) => {
    assert.equal(engine.getConnection(), null);
    const results = await Promise.all([engine.start(), engine.start(), client.checkLetter('Buy gift cards today.')]);
    assert.deepEqual(results[0], { ok: true });
    assert.equal(results[2].state, 'flagged');
    assert.equal((await client.checkLetter('Your bill is $5.')).state, 'not-flagged');
    assert.equal(pids(directory).length, 1);
    const first = engine.getConnection();
    assert.match(first.apiKey, /^[0-9a-f]{48}$/);
    assert.equal(await askWithoutKey(first), 401);
    await engine.stop();
    assert.equal(isRunning(pids(directory)[0]), false);
    assert.equal(engine.getConnection(), null);
    await engine.start();
    assert.notEqual(engine.getConnection().apiKey, first.apiKey);
  });
});

test('without a working graphics chip the engine runs on the processor', async () => {
  await withEngine('no-graphics', async ({ engine, directory }) => {
    assert.deepEqual(await engine.start(), { ok: true });
    assert.deepEqual(readLog(directory).map((line) => line.split(' ')[1]), ['graphics', 'processor']);
  });
});

test('a graphics fault during a check starts the check once more on the processor', async () => {
  await withEngine('graphics-fault', async ({ directory, client }) => {
    assert.equal((await client.checkLetter('Buy gift cards today.')).state, 'flagged');
    assert.deepEqual(readLog(directory).map((line) => line.replace(/ \d+$/, '')), [
      'start graphics', 'ask /completion', 'start processor', 'ask /completion'
    ]);
  });
});

test('an engine that never starts is tried twice and then fails', async () => {
  await withEngine('never-starts', async ({ engine, directory, client }) => {
    assert.equal((await client.checkLetter('Letter.')).state, 'failed');
    assert.equal(pids(directory).length, 2);
    assert.equal(engine.getConnection(), null);
  });
});

test('a missing engine file is told apart', async () => {
  await withEngine('normal', async ({ engine, directory }) => {
    fs.rmSync(path.join(directory, 'llama-server.exe'));
    assert.deepEqual(await engine.start(), { ok: false, reason: 'engine_missing' });
  });
});

test('stopping during the start ends the engine, and it can start again', async () => {
  await withEngine('slow-start', async ({ engine, directory }) => {
    const pending = engine.start();
    while (pids(directory).length === 0) await wait(20);
    await engine.stop();
    assert.deepEqual(await pending, { ok: false, reason: 'cancelled' });
    assert.equal(isRunning(pids(directory)[0]), false);
    assert.equal(pids(directory).length, 1, 'a stop is not a reason to try the processor');
  });
});

test('a canceled or late check closes its request and leaves the engine running', async () => {
  await withEngine('silent', async ({ engine, directory }) => {
    const client = createFraudClient({ engine, isModelReady: () => true, timeoutMs: 1500 });
    const abort = new AbortController();
    const pending = client.checkLetter('Letter.', { signal: abort.signal });
    while (!readLog(directory).includes('ask /completion')) await wait(20);
    abort.abort();
    assert.equal((await pending).state, 'failed');
    assert.equal((await client.checkLetter('Letter.')).state, 'failed');
    assert.ok(engine.getConnection());
    assert.equal(pids(directory).length, 1);
  });
});

test('no engine is left behind when the app is killed', { skip: process.platform !== 'win32' }, async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'wita-engine-'));
  try {
    const app = fork(path.join(__dirname, 'helpers', 'crash-parent.js'), [directory], { stdio: ['ignore', 'ignore', 'ignore', 'ipc'], windowsHide: true });
    const started = await new Promise((resolve) => app.once('message', resolve));
    assert.deepEqual(started, { ok: true });
    const pid = pids(directory)[0];
    assert.equal(isRunning(pid), true);
    app.kill('SIGKILL');
    for (let i = 0; i < 100 && isRunning(pid); i += 1) await wait(50);
    assert.equal(isRunning(pid), false);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});
