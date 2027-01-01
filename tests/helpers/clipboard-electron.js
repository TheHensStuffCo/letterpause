'use strict';

const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const electron = require('electron');
const { app, BrowserWindow } = electron;

const TEST_LETTER = 'Please pay $45.00 by January 5, 2027. Call 555-0100 with questions.';
const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wita-clipboard-'));
app.setPath('userData', tempDir);

let readCalls = 0;
let pendingReads = [];
let htmlReadCalls = 0;
let htmlReadMode = 'empty';
let htmlReadValue = '';
let pendingHtmlReads = [];

electron.clipboard.readText = function () {
  readCalls += 1;
  let resolveRead;
  let rejectRead;
  const promise = new Promise(function (resolve, reject) {
    resolveRead = resolve;
    rejectRead = reject;
  });
  promise.catch(function () {});
  pendingReads.push({ promise: promise, resolve: resolveRead, reject: rejectRead });
  return promise;
};

function htmlItem(html) {
  return {
    types: ['text/html'],
    getType: function () {
      return Promise.resolve({ text: function () { return Promise.resolve(html); } });
    }
  };
}

electron.clipboard.read = function () {
  htmlReadCalls += 1;
  if (htmlReadMode === 'slow') {
    return new Promise(function (resolve) { pendingHtmlReads.push(resolve); });
  }
  if (htmlReadMode === 'fail') return Promise.reject(new Error('HTML clipboard unavailable'));
  if (htmlReadMode === 'undefined') return Promise.resolve(undefined);
  if (htmlReadMode === 'html') return Promise.resolve([htmlItem(htmlReadValue)]);
  return Promise.resolve([]);
};

app.on('browser-window-created', function (_event, win) {
  win.show = function () {};
  win.focus = function () {};
});

require('../../src/main/main.js');

function sleep(ms) {
  return new Promise(function (resolve) { setTimeout(resolve, ms); });
}

async function waitForHome(win) {
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    if (!win || win.isDestroyed()) break;
    try {
      const ready = await win.webContents.executeJavaScript(
        "Boolean(document.readyState === 'complete' && window.wita && document.getElementById('app-title') && document.getElementById('app-title').textContent && document.getElementById('home-screen') && !document.getElementById('home-screen').hidden)"
      );
      if (ready) {
        await sleep(100);
        return;
      }
    } catch (_error) {}
    await sleep(50);
  }
  throw new Error('app window did not become ready');
}

async function waitForWindow() {
  const deadline = Date.now() + 20000;
  while (Date.now() < deadline) {
    const win = BrowserWindow.getAllWindows()[0];
    if (win && !win.isDestroyed()) {
      try {
        await waitForHome(win);
        return win;
      } catch (_error) {}
    }
    await sleep(50);
  }
  throw new Error('app window did not open');
}

function reload(win) {
  return new Promise(function (resolve) {
    let finished = false;
    function done() {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      win.webContents.removeListener('did-finish-load', done);
      resolve();
    }
    const timer = setTimeout(done, 5000);
    win.webContents.once('did-finish-load', done);
    win.webContents.reload();
  });
}

async function reset(win) {
  readCalls = 0;
  pendingReads = [];
  htmlReadCalls = 0;
  htmlReadMode = 'empty';
  htmlReadValue = '';
  pendingHtmlReads = [];
  await reload(win);
  await waitForHome(win);
}

function page(win, source) {
  return win.webContents.executeJavaScript(source);
}

async function scenarioLate(win) {
  await reset(win);
  const pendingState = await page(win, `(async function () {
    document.getElementById('paste-button').click();
    await new Promise(function (resolve) { setTimeout(resolve, 150); });
    return {
      message: document.getElementById('home-message').textContent,
      pasteDisabled: document.getElementById('paste-button').disabled
    };
  })()`);
  const readsWhilePending = readCalls;
  if (pendingReads[0]) pendingReads[0].resolve(TEST_LETTER);
  await sleep(400);
  const after = await page(win, `(async function () {
    const deadline = Date.now() + 2500;
    while (Date.now() < deadline) {
      if (!document.getElementById('intro-screen').hidden || document.getElementById('home-message').textContent) break;
      await new Promise(function (resolve) { setTimeout(resolve, 25); });
    }
    return {
      introVisible: !document.getElementById('intro-screen').hidden,
      message: document.getElementById('home-message').textContent
    };
  })()`);
  return {
    readsWhilePending: readsWhilePending,
    pendingMessage: pendingState.message,
    pasteDisabledWhileReading: pendingState.pasteDisabled,
    introVisible: after.introVisible,
    finalMessage: after.message
  };
}

async function scenarioFailed(win) {
  await reset(win);
  await page(win, `(async function () {
    document.getElementById('paste-button').click();
    await new Promise(function (resolve) { setTimeout(resolve, 150); });
  })()`);
  const reads = readCalls;
  if (pendingReads[0]) pendingReads[0].reject(new Error('clipboard unavailable'));
  await sleep(250);
  const after = await page(win, `(async function () {
    const deadline = Date.now() + 2000;
    while (Date.now() < deadline && !document.getElementById('home-message').textContent) {
      await new Promise(function (resolve) { setTimeout(resolve, 25); });
    }
    return {
      message: document.getElementById('home-message').textContent,
      homeVisible: !document.getElementById('home-screen').hidden,
      pasteDisabled: document.getElementById('paste-button').disabled
    };
  })()`);
  return {
    reads: reads,
    message: after.message,
    homeVisible: after.homeVisible,
    pasteDisabled: after.pasteDisabled
  };
}

async function scenarioSecond(win) {
  await reset(win);
  await page(win, `(async function () {
    document.getElementById('paste-button').click();
    await new Promise(function (resolve) { setTimeout(resolve, 150); });
  })()`);
  const readsWhilePending = readCalls;
  const second = await page(win, `(async function () {
    document.getElementById('paste-button').click();
    const answer = await Promise.race([
      window.wita.readClipboard(),
      new Promise(function (resolve) { setTimeout(function () { resolve({ timeout: true }); }, 600); })
    ]);
    return {
      ok: Boolean(answer && answer.ok),
      canceled: Boolean(answer && answer.canceled),
      code: answer && answer.error ? String(answer.error.code || '') : '',
      timeout: Boolean(answer && answer.timeout)
    };
  })()`);
  const readsAfterSecondPress = readCalls;
  if (pendingReads[0]) pendingReads[0].resolve(TEST_LETTER);
  await sleep(400);
  const after = await page(win, `(async function () {
    const deadline = Date.now() + 2500;
    while (Date.now() < deadline) {
      if (!document.getElementById('intro-screen').hidden || document.getElementById('home-message').textContent) break;
      await new Promise(function (resolve) { setTimeout(resolve, 25); });
    }
    return { introVisible: !document.getElementById('intro-screen').hidden };
  })()`);
  return {
    readsWhilePending: readsWhilePending,
    readsAfterSecondPress: readsAfterSecondPress,
    secondOk: second.ok,
    secondCanceled: second.canceled,
    secondTimeout: second.timeout,
    firstIntroVisible: after.introVisible
  };
}

async function scenarioStale(win) {
  await reset(win);
  await page(win, `(function () {
    window.__witaStale = { done: false, result: null };
    window.wita.readClipboard().then(function (answer) {
      window.__witaStale = { done: true, result: answer };
    }, function () {
      window.__witaStale = { done: true, result: { ok: false, error: { code: 'threw' } } };
    });
    document.getElementById('example-button').click();
    return true;
  })()`);
  await sleep(350);
  const reads = readCalls;
  const exampleIntroVisible = await page(win, "!document.getElementById('intro-screen').hidden");
  if (pendingReads[0]) pendingReads[0].resolve(TEST_LETTER);
  await sleep(350);
  const after = await page(win, `(async function () {
    const deadline = Date.now() + 2000;
    while (Date.now() < deadline && !window.__witaStale.done) {
      await new Promise(function (resolve) { setTimeout(resolve, 25); });
    }
    const stale = window.__witaStale;
    return {
      done: Boolean(stale && stale.done),
      ok: Boolean(stale && stale.result && stale.result.ok),
      canceled: Boolean(stale && stale.result && stale.result.canceled),
      introVisible: !document.getElementById('intro-screen').hidden
    };
  })()`);
  return {
    reads: reads,
    exampleIntroVisible: exampleIntroVisible,
    staleDone: after.done,
    staleOk: after.ok,
    staleCanceled: after.canceled,
    introVisible: after.introVisible
  };
}

async function scenarioHtmlAnswer(win, text, mode, htmlValue) {
  await reset(win);
  htmlReadMode = mode;
  htmlReadValue = htmlValue || '';
  await page(win, `(function () {
    window.__witaAnswer = null;
    window.wita.readClipboard().then(function (answer) {
      window.__witaAnswer = answer;
    }, function () {
      window.__witaAnswer = { ok: false, error: { code: 'threw' } };
    });
    return true;
  })()`);
  await sleep(120);
  if (pendingReads[0]) pendingReads[0].resolve(text);
  const answer = await page(win, `(async function () {
    const deadline = Date.now() + 3000;
    while (Date.now() < deadline && !window.__witaAnswer) {
      await new Promise(function (resolve) { setTimeout(resolve, 20); });
    }
    return window.__witaAnswer;
  })()`);
  const result = answer && answer.ok ? answer.result : null;
  return {
    ok: Boolean(answer && answer.ok),
    parts: result ? result.parts.map(function (part) { return part.text; }) : [],
    coversLetter: Boolean(result && result.coversLetter),
    htmlLeaked: JSON.stringify(result || {}).includes('<')
  };
}

async function scenarioSlowRead(win) {
  await reset(win);
  htmlReadMode = 'slow';
  await page(win, `(function () {
    document.getElementById('paste-button').click();
    return true;
  })()`);
  await sleep(150);
  if (pendingReads[0]) pendingReads[0].resolve(TEST_LETTER);
  await sleep(220);
  const pendingHtmlSeen = pendingHtmlReads.length;
  const during = await page(win, `({
    message: document.getElementById('home-message').textContent,
    pasteDisabled: document.getElementById('paste-button').disabled
  })`);
  if (pendingHtmlReads[0]) pendingHtmlReads[0]([]);
  const after = await page(win, `(async function () {
    const deadline = Date.now() + 3000;
    while (Date.now() < deadline && document.getElementById('intro-screen').hidden) {
      await new Promise(function (resolve) { setTimeout(resolve, 20); });
    }
    return {
      introVisible: !document.getElementById('intro-screen').hidden,
      message: document.getElementById('home-message').textContent,
      pasteDisabled: document.getElementById('paste-button').disabled
    };
  })()`);
  htmlReadMode = 'empty';
  await page(win, `(function () {
    window.__witaSecond = null;
    window.wita.readClipboard().then(function (answer) { window.__witaSecond = answer; });
    return true;
  })()`);
  await sleep(120);
  const secondStarted = pendingReads.length >= 2;
  if (pendingReads[1]) pendingReads[1].resolve(TEST_LETTER);
  await sleep(220);
  return {
    htmlReadCalls: htmlReadCalls,
    pendingHtmlSeen: pendingHtmlSeen,
    duringMessage: during.message,
    duringPasteDisabled: during.pasteDisabled,
    introVisible: after.introVisible,
    finalMessage: after.message,
    pasteDisabled: after.pasteDisabled,
    secondStarted: secondStarted
  };
}

async function scenarioFlatRead(win, mode) {
  await reset(win);
  htmlReadMode = mode;
  await page(win, `(function () {
    document.getElementById('paste-button').click();
    return true;
  })()`);
  await sleep(150);
  if (pendingReads[0]) pendingReads[0].resolve(TEST_LETTER);
  const after = await page(win, `(async function () {
    const deadline = Date.now() + 3000;
    while (Date.now() < deadline && document.getElementById('intro-screen').hidden && !document.getElementById('home-message').textContent) {
      await new Promise(function (resolve) { setTimeout(resolve, 20); });
    }
    return {
      introVisible: !document.getElementById('intro-screen').hidden,
      message: document.getElementById('home-message').textContent,
      pasteDisabled: document.getElementById('paste-button').disabled
    };
  })()`);
  return {
    htmlReadCalls: htmlReadCalls,
    introVisible: after.introVisible,
    finalMessage: after.message,
    pasteDisabled: after.pasteDisabled
  };
}

async function waitForPart(win) {
  return page(win, `(async function () {
    const deadline = Date.now() + 3000;
    while (Date.now() < deadline && document.getElementById('reader-screen').hidden) {
      await new Promise(function (resolve) { setTimeout(resolve, 20); });
    }
    return {
      readerVisible: !document.getElementById('reader-screen').hidden,
      introVisible: !document.getElementById('intro-screen').hidden,
      partText: document.getElementById('part-text').textContent
    };
  })()`);
}

async function scenarioHtmlNever(win, wordText, html) {
  await reset(win);
  htmlReadMode = 'slow';
  await page(win, `(function () {
    document.getElementById('paste-button').click();
    return true;
  })()`);
  await sleep(150);
  if (pendingReads[0]) pendingReads[0].resolve(wordText);
  await sleep(2400);
  const pendingHtmlSeen = pendingHtmlReads.length;
  const timedOut = await page(win, `({
    introVisible: !document.getElementById('intro-screen').hidden,
    message: document.getElementById('home-message').textContent,
    pasteDisabled: document.getElementById('paste-button').disabled
  })`);
  await page(win, `(function () {
    document.getElementById('intro-next-button').click();
    return true;
  })()`);
  const beforeLate = await waitForPart(win);
  if (pendingHtmlReads[0]) pendingHtmlReads[0]([htmlItem(html)]);
  await sleep(300);
  const afterLate = await page(win, `({
    partText: document.getElementById('part-text').textContent,
    readerVisible: !document.getElementById('reader-screen').hidden,
    introVisible: !document.getElementById('intro-screen').hidden
  })`);
  return {
    pendingHtmlSeen: pendingHtmlSeen,
    introVisible: timedOut.introVisible,
    message: timedOut.message,
    pasteDisabled: timedOut.pasteDisabled,
    beforeLatePresent: beforeLate.readerVisible,
    beforeLatePart: beforeLate.partText,
    afterLatePart: afterLate.partText,
    afterLateReaderVisible: afterLate.readerVisible,
    afterLateIntroVisible: afterLate.introVisible
  };
}

async function scenarioPlainNever(win) {
  await reset(win);
  await page(win, `(function () {
    document.getElementById('paste-button').click();
    return true;
  })()`);
  await sleep(2400);
  const timedOut = await page(win, `({
    message: document.getElementById('home-message').textContent,
    introVisible: !document.getElementById('intro-screen').hidden,
    pasteDisabled: document.getElementById('paste-button').disabled,
    openDisabled: document.getElementById('open-button').disabled,
    exampleDisabled: document.getElementById('example-button').disabled
  })`);
  await page(win, `(function () {
    document.getElementById('example-button').click();
    return true;
  })()`);
  const deadline = Date.now() + 3000;
  while (Date.now() < deadline && await page(win, "document.getElementById('intro-screen').hidden")) await sleep(20);
  await page(win, `(function () {
    document.getElementById('intro-next-button').click();
    return true;
  })()`);
  const beforeLate = await waitForPart(win);
  if (pendingReads[0]) pendingReads[0].resolve(TEST_LETTER);
  await sleep(300);
  const afterLate = await page(win, `({
    partText: document.getElementById('part-text').textContent,
    readerVisible: !document.getElementById('reader-screen').hidden,
    introVisible: !document.getElementById('intro-screen').hidden
  })`);
  return {
    message: timedOut.message,
    introVisible: timedOut.introVisible,
    pasteDisabled: timedOut.pasteDisabled,
    openDisabled: timedOut.openDisabled,
    exampleDisabled: timedOut.exampleDisabled,
    examplePart: beforeLate.partText,
    exampleReaderVisible: beforeLate.readerVisible,
    afterLatePart: afterLate.partText,
    afterLateReaderVisible: afterLate.readerVisible,
    afterLateIntroVisible: afterLate.introVisible
  };
}

app.whenReady().then(async function () {
  let result = {};
  let exitCode = 0;
  try {
    const win = await waitForWindow();
    if (process.env.WITA_CLIPBOARD_EXTRA === '1') {
      const fixture = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'audit-round10-expected.json'), 'utf8'));
      const wordText = fixture.wordParagraphs[0].input;
      const lines = wordText.split('\n');
      result.paragraphHtml = await scenarioHtmlAnswer(win, wordText, 'html', lines.map(function (line) { return '<p>' + line + '</p>'; }).join(''));
      result.lineBreakHtml = await scenarioHtmlAnswer(win, wordText, 'html', '<p>' + lines.join('<br>') + '</p>');
      result.noHtml = await scenarioHtmlAnswer(win, wordText, 'empty', '');
      result.slowRead = await scenarioSlowRead(win);
      result.failedHtmlRead = await scenarioFlatRead(win, 'fail');
      result.undefinedHtmlRead = await scenarioFlatRead(win, 'undefined');
      result.emptyHtmlRead = await scenarioFlatRead(win, 'empty');
    } else if (process.env.WITA_CLIPBOARD_TIMEOUT === '1') {
      const fixture = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'audit-round10-expected.json'), 'utf8'));
      const wordText = fixture.wordParagraphs[0].input;
      const lines = wordText.split('\n');
      result.htmlNever = await scenarioHtmlNever(win, wordText, lines.map(function (line) { return '<p>' + line + '</p>'; }).join(''));
      result.plainNever = await scenarioPlainNever(win);
    } else {
      result.late = await scenarioLate(win);
      result.failed = await scenarioFailed(win);
      result.second = await scenarioSecond(win);
      result.stale = await scenarioStale(win);
    }
  } catch (error) {
    exitCode = 1;
    result = { error: error && error.message ? error.message : 'check failed' };
  }
  try { fs.rmSync(tempDir, { recursive: true, force: true }); } catch (_error) {}
  process.stdout.write('CLIPBOARD_RESULT=' + JSON.stringify(result) + '\n');
  app.exit(exitCode);
});