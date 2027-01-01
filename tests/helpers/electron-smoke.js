'use strict';

const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { app, BrowserWindow, ipcMain, session } = require('electron');
const { readTextString, readLetterFile } = require('../../src/main/letter-input');
const { buildGuide } = require('../../src/main/guide');
const { EXAMPLE_LETTER } = require('../../src/main/example');
const { createSettingsStore } = require('../../src/main/settings-store');
const brand = require('../../src/brand');
const http = require('node:http');
const { requestDecision } = require('../../src/main/network-policy');

const INDEX_PATH = path.join(__dirname, '..', '..', 'src', 'renderer', 'index.html');
const PRELOAD_PATH = path.join(__dirname, '..', '..', 'src', 'preload', 'preload.js');
const FIXTURE_DIR = path.join(__dirname, '..', 'fixtures', 'letters');
const TODAY = '2026-12-25';
let settingsStore = null;
let settings = null;
let currentGuide = null;
let guides = [];

function handleInput(input) {
  if (!input || !input.ok) return { ok: false, error: { code: input && input.code, message: input && input.message } };
  return { ok: true, result: buildGuide(input, { today: TODAY }) };
}

async function loadGuides() {
  const names = fs.readdirSync(FIXTURE_DIR).filter((name) => /\.(txt|pdf)$/i.test(name)).sort();
  for (const name of names) {
    const file = path.join(FIXTURE_DIR, name);
    const input = name.endsWith('.pdf') ? await readLetterFile(file) : readTextString(fs.readFileSync(file, 'utf8'));
    if (!input.ok) continue;
    const guide = buildGuide(input, { today: TODAY });
    guides.push({ name: name, guide: guide });
  }
  return guides;
}

app.whenReady().then(async function () {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wita-smoke-'));
  settingsStore = createSettingsStore({ directory: tempDir });
  settings = settingsStore.save({ repeatIgnoreMs: 0 });

  session.defaultSession.setPermissionRequestHandler(function (_wc, _permission, callback) { callback(false); });
  session.defaultSession.setPermissionCheckHandler(function () { return false; });
  let networkHits = 0;
  const probeServer = http.createServer(function (_request, response) { networkHits += 1; response.writeHead(200); response.end('probe'); });
  await new Promise(function (resolve) { probeServer.listen(0, '127.0.0.1', resolve); });
  const probePort = probeServer.address().port;
  session.defaultSession.webRequest.onBeforeRequest(function (details, callback) { callback(requestDecision(String(details.url || ''))); });

  ipcMain.handle('app:get-info', function () {
    return { appName: brand.appName, version: '0.1.0', publisher: brand.publisher, contact: '', license: 'AGPL-3.0-only' };
  });
  ipcMain.handle('settings:get', function () { return Object.assign({}, settings); });
  ipcMain.handle('settings:save', function (_event, patch) {
    settings = settingsStore.save(patch);
    return Object.assign({}, settings);
  });
  ipcMain.handle('letter:example', function () { return handleInput(readTextString(EXAMPLE_LETTER)); });
  ipcMain.handle('letter:read-clipboard', function () {
    return currentGuide ? { ok: true, result: currentGuide } : { ok: false, error: { code: 'empty', message: 'The clipboard has no words in it.' } };
  });
  ipcMain.handle('letter:open-file', function () { return { ok: false, canceled: true }; });
  ipcMain.handle('letter:clear', function () { return { ok: true }; });

  await loadGuides();

  const win = new BrowserWindow({
    width: 1280,
    height: 720,
    useContentSize: true,
    show: false,
    webPreferences: {
      preload: PRELOAD_PATH,
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      spellcheck: false,
      devTools: false
    }
  });

  await win.loadFile(INDEX_PATH);
  await new Promise(function (resolve) { setTimeout(resolve, 300); });
  const probeWin = new BrowserWindow({ show: false, webPreferences: { session: session.defaultSession } });
  try { await probeWin.loadURL('http://127.0.0.1:' + probePort + '/probe'); } catch (_error) {}
  await new Promise(function (resolve) { setTimeout(resolve, 250); });
  console.log('NETWORK=' + JSON.stringify({ hits: networkHits, blocked: networkHits === 0 }));
  probeWin.destroy();

  let functional = null;
  try {
  functional = await win.webContents.executeJavaScript(`(async function () {
    try {
    const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    const visible = (id) => {
      const el = document.getElementById(id);
      return Boolean(el && !el.hidden && getComputedStyle(el).display !== 'none');
    };
    const out = { errors: [] };
    if (!visible('home-screen')) out.errors.push('home not visible');
    if (!document.getElementById('app-title').textContent) out.errors.push('no title');
    document.getElementById('example-button').click();
    await sleep(450);
    if (!visible('intro-screen')) out.errors.push('intro not visible');
    out.introText = document.getElementById('intro-text').textContent;
    if (!/^This letter has \\d+ parts\\. I will show you one part at a time\\.$/.test(out.introText)) out.errors.push('intro wording');
    if (!visible('intro-read-button') || !visible('intro-stop-button')) out.errors.push('intro read/stop missing');
    document.getElementById('intro-next-button').click();
    await sleep(120);
    if (visible('careful-screen')) {
      document.getElementById('careful-next-button').click();
      await sleep(120);
    }
    if (!visible('reader-screen')) out.errors.push('reader not visible');
    out.firstPart = document.getElementById('part-count').textContent;
    if (!/^Part 1 of \\d+$/.test(out.firstPart)) out.errors.push('bad part count: ' + out.firstPart);
    out.firstMarks = document.getElementById('part-marks').innerText.trim();
    out.firstBold = document.querySelectorAll('#part-text strong').length;
    out.firstHelp = visible('part-help') ? document.getElementById('part-help').innerText.trim() : '';
    out.focusId = document.activeElement.id;
    if (out.focusId !== 'part-count') out.errors.push('focus not on part heading: ' + out.focusId);
    document.getElementById('part-count').dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }));
    out.tabFocus = document.activeElement.id;
    if (out.tabFocus !== 'next-button') out.errors.push('one tab did not reach Next: ' + out.tabFocus);
    const outlineEl = document.getElementById('part-text');
    outlineEl.classList.add('sentence-active');
    document.getElementById('stop-button').click();
    await sleep(30);
    if (outlineEl.classList.contains('sentence-active')) out.errors.push('outline stayed after Stop');
    outlineEl.classList.add('sentence-active');
    document.getElementById('back-button').click();
    await sleep(100);
    if (outlineEl.classList.contains('sentence-active')) out.errors.push('outline stayed after Back');
    if (visible('careful-screen')) { document.getElementById('careful-next-button').click(); await sleep(100); }
    else if (visible('intro-screen')) { document.getElementById('intro-next-button').click(); await sleep(100); if (visible('careful-screen')) { document.getElementById('careful-next-button').click(); await sleep(100); } }
    document.getElementById('whole-button').click();
    await sleep(120);
    out.wholeOpen = document.getElementById('whole-dialog').open;
    out.wholeHighlight = document.querySelectorAll('#whole-text .current-part').length;
    out.wholeHasBreaks = document.getElementById('whole-text').textContent.includes(String.fromCharCode(10));
    out.wholeButtons = Boolean(document.getElementById('whole-read-button') && document.getElementById('whole-stop-button'));
    if (!out.wholeHasBreaks) out.errors.push('whole letter lost line breaks');
    if (!out.wholeButtons) out.errors.push('whole read/stop missing');
    document.getElementById('close-whole-button').click();
    await sleep(120);
    document.getElementById('keep-button').click();
    await sleep(80);
    out.keepPressed = document.getElementById('keep-button').getAttribute('aria-pressed');
    const totalParts = Number(out.introText.split(' ')[3]) || 1;
    out.marksSeen = 0;
    out.boldSeen = 0;
    for (let i = 0; i < totalParts + 4; i += 1) {
      if (!visible('reader-screen')) break;
      out.marksSeen += document.querySelectorAll('#part-marks .mark-label').length;
      out.boldSeen += document.querySelectorAll('#part-text strong').length;
      if (!document.getElementById('kept-heading').hidden) break;
      document.getElementById('next-button').click();
      await sleep(45);
    }
    out.reviewVisible = visible('reader-screen');
    out.reviewHeadingHidden = document.getElementById('kept-heading').hidden;
    if (!out.reviewVisible || out.reviewHeadingHidden) out.errors.push('kept review missing');
    if (out.reviewVisible && !out.reviewHeadingHidden) {
      document.getElementById('next-button').click();
      await sleep(150);
    }
    out.trickVisible = visible('trick-screen');
    out.trickQuestionText = document.getElementById('trick-question').textContent;
    if (out.trickVisible) {
      document.getElementById('trick-skip-button').click();
      await sleep(120);
    }
    out.doneVisible = visible('done-screen');
    out.doneText = document.getElementById('done-screen').innerText.replace(/\\s+/g, ' ').trim();
    if (!out.doneVisible) out.errors.push('done not visible');
    document.getElementById('done-start-over-button').click();
    await sleep(150);
    if (!visible('home-screen')) out.errors.push('start over did not return home');
    if (document.getElementById('whole-text').textContent || document.getElementById('part-text').textContent || document.getElementById('part-marks').textContent) out.errors.push('start over left a copy');
    if (!visible('home-settings-button')) out.errors.push('home settings hidden');
    document.getElementById('home-settings-button').click();
    await sleep(120);
    out.settingsOpen = document.getElementById('settings-dialog').open;
    for (let i = 0; i < 6; i += 1) {
      document.getElementById('size-larger').click();
      await sleep(40);
    }
    out.sizeLabel = document.getElementById('size-output').textContent;
    out.sizeClass = document.getElementById('app').className;
    document.getElementById('close-settings-button').click();
    await sleep(100);
    return out;
    } catch (error) { return { errors: ['PAGE_ERROR: ' + error.message + ' ' + (error.stack || '')] }; }
  })()`);
  } catch (error) { functional = { errors: ['FUNCTIONAL_ERROR: ' + (error && error.message ? error.message : String(error))] }; }

  const fit = await win.webContents.executeJavaScript(`(async function () {
    return { ready: true };
  })()`);
  console.log('FUNCTIONAL=' + JSON.stringify(functional));
  console.log('FIT_READY=' + JSON.stringify(fit));
  const failures = [];
  let checkedParts = 0;
  let checkedLetters = 0;
  const sizes = [32, 36, 40, 44, 48];
  for (const size of sizes) {
    for (const item of guides) {
      currentGuide = item.guide;
      const total = item.guide.totalParts;
      const run = await win.webContents.executeJavaScript(`(async function () {
        const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
        const visible = (id) => {
          const el = document.getElementById(id);
          return Boolean(el && !el.hidden && getComputedStyle(el).display !== 'none');
        };
        const failures = [];
        const app = document.getElementById('app');
        app.className = 'app text-size-' + ${size};
        if (!document.getElementById('done-screen').hidden) document.getElementById('done-start-over-button').click();
        else if (!document.getElementById('reader-screen').hidden) document.getElementById('start-over-button').click();
        await sleep(60);
        document.getElementById('paste-button').click();
        await sleep(160);
        if (!visible('intro-screen')) failures.push('no intro');
        document.getElementById('intro-next-button').click();
        await sleep(80);
        if (visible('careful-screen')) {
          document.getElementById('careful-next-button').click();
          await sleep(80);
        }
        const expectedFont = ${size} + 'px';
        const boundsOk = () => {
          const ids = ['part-count', 'kept-heading', 'part-marks', 'part-scroll', 'part-up-button', 'part-more-button', 'part-fraud', 'part-help', 'back-button', 'read-button', 'stop-button', 'keep-button', 'whole-button', 'next-button', 'start-over-button', 'speech-status'];
          for (const id of ids) {
            const el = document.getElementById(id);
            if (!el || el.hidden || getComputedStyle(el).display === 'none') continue;
            if (id === 'speech-status' && !el.textContent.trim()) continue;
            const r = el.getBoundingClientRect();
            if (r.left < -1 || r.top < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1 || r.width <= 0 || r.height <= 0) {
              return id + ' out of view ' + JSON.stringify({ left: Math.round(r.left), top: Math.round(r.top), right: Math.round(r.right), bottom: Math.round(r.bottom), w: Math.round(r.width), h: Math.round(r.height) });
            }
          }
          if (document.documentElement.scrollWidth > innerWidth + 1) return 'document horizontal overflow';
          const screen = document.querySelector('.reader-screen');
          if (screen.scrollHeight > innerHeight + 1) return 'reader screen vertical overflow';
          return '';
        };
        for (let n = 1; n <= ${total}; n += 1) {
          if (!visible('reader-screen')) { failures.push('part ' + n + ': reader hidden'); break; }
          const label = document.getElementById('part-count').textContent;
          if (label !== 'Part ' + n + ' of ' + ${total}) failures.push('part ' + n + ': label ' + label);
          if (/Part 0 of/.test(document.body.innerText)) failures.push('Part 0 shown');
          const text = document.getElementById('part-text');
          if (!text.textContent.trim()) failures.push('part ' + n + ': empty text');
          const font = getComputedStyle(text).fontSize;
          if (font !== expectedFont) failures.push('part ' + n + ': font ' + font);
          const bounds = boundsOk();
          if (bounds) failures.push('part ' + n + ': ' + bounds);
          const scroll = document.getElementById('part-scroll');
          const overflowing = scroll.scrollHeight > scroll.clientHeight + 1;
          const more = document.getElementById('part-more-button');
          const up = document.getElementById('part-up-button');
          if (overflowing) {
            if (more.disabled) failures.push('part ' + n + ': More disabled while overflowing');
            const before = scroll.scrollTop;
            more.click();
            await sleep(20);
            if (scroll.scrollTop <= before) failures.push('part ' + n + ': More did not scroll');
            if (!up.disabled) {
              const mid = scroll.scrollTop;
              up.click();
              await sleep(20);
              if (scroll.scrollTop >= mid) failures.push('part ' + n + ': Up did not scroll');
            }
          }
          const marks = document.getElementById('part-marks');
          if (!marks.hidden && !marks.querySelector('.mark-label')) failures.push('part ' + n + ': mark without words');
          const next = document.getElementById('next-button');
          next.click();
          await sleep(30);
        }
        if (visible('trick-screen')) {
          document.getElementById('trick-skip-button').click();
          await sleep(60);
        }
        if (!visible('done-screen')) failures.push('did not finish at done');
        if (!document.getElementById('done-screen').innerText.includes('Check this with someone you trust')) failures.push('done trust words missing');
        return { failures: failures.slice(0, 12) };
      })()`);
      checkedLetters += 1;
      checkedParts += total;
      for (const failure of run.failures) failures.push({ file: item.name, size: size, failure: failure });
    }
  }
  console.log('FIT=' + JSON.stringify({ sizes: sizes, letters: checkedLetters, parts: checkedParts, failureCount: failures.length, failures: failures.slice(0, 40) }));

  await new Promise(function (resolve) { setTimeout(resolve, 100); });
  fs.rmSync(tempDir, { recursive: true, force: true });
  await new Promise(function (resolve) { probeServer.close(resolve); });
  win.destroy();
  app.quit();
});