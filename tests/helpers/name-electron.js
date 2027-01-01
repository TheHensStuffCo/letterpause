'use strict';
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const electron = require('electron');
const { app, BrowserWindow } = electron;

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'letterpause-name-'));
app.setPath('userData', tempDir);
electron.clipboard.readText = function () { return Promise.resolve(''); };
electron.clipboard.read = function () { return Promise.resolve([]); };

app.on('browser-window-created', function (_event, win) {
  win.show = function () {};
  win.focus = function () {};
});

require('../../src/main/main.js');

function sleep(ms) {
  return new Promise(function (resolve) { setTimeout(resolve, ms); });
}

async function waitForWindow() {
  const deadline = Date.now() + 20000;
  while (Date.now() < deadline) {
    const win = BrowserWindow.getAllWindows()[0];
    if (win && !win.isDestroyed()) {
      try {
        const ready = await win.webContents.executeJavaScript(
          "Boolean(document.readyState === 'complete' && window.wita && document.getElementById('app-title') && document.getElementById('app-title').textContent && document.getElementById('home-screen') && !document.getElementById('home-screen').hidden)"
        );
        if (ready) return win;
      } catch (_error) {}
    }
    await sleep(50);
  }
  throw new Error('app window did not open');
}

app.whenReady().then(async function () {
  let result = {};
  let exitCode = 0;
  try {
    const win = await waitForWindow();
    await sleep(150);
    result = await win.webContents.executeJavaScript(`(async function () {
      const labels = Array.from(document.querySelectorAll('[aria-label], [title], [placeholder]')).map(function (el) {
        return (el.getAttribute('aria-label') || '') + ' ' + (el.getAttribute('title') || '') + ' ' + (el.getAttribute('placeholder') || '');
      }).join(' ');
      const info = await window.wita.getAppInfo();
      return {
        documentTitle: document.title,
        appTitle: document.getElementById('app-title').textContent,
        homeLead: document.querySelector('.home-lead').textContent,
        bodyText: document.body.textContent,
        visibleText: document.body.innerText,
        labelText: labels,
        info: info
      };
    })()`);
  } catch (error) {
    exitCode = 1;
    result = { error: error && error.message ? error.message : 'name check failed' };
  }
  try { fs.rmSync(tempDir, { recursive: true, force: true }); } catch (_error) {}
  process.stdout.write('NAME_RESULT=' + JSON.stringify(result) + '\n');
  app.exit(exitCode);
});
