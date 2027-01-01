'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { app, BrowserWindow, ipcMain, screen, session, clipboard, dialog, nativeImage } = require('electron');
const brand = require('../brand');
const packageInfo = require('../../package.json');
const { readLetterFile, readTextString, paragraphStarts, decodeTextBuffer } = require('./letter-input');
const { EXAMPLE_LETTER } = require('./example');
const { buildGuide } = require('./guide');
const { createSettingsStore, applySettingsPatch } = require('./settings-store');
const { requestDecision } = require('./network-policy');
const { PDF_READING_ENABLED, openFileFilters } = require('./features');
const { createFraudClient, createFraudService } = require('./fraud-check');
const { createEngine } = require('./ai-engine');
const { createModelFile } = require('./ai-model-file');
const { createAiSetup } = require('./ai-setup');
const { createPictureHelper } = require('./picture-helper');
const { readPicture } = require('./page-reader');
const { createPaperLetter, failure: paperFailure, PICTURE_TYPES } = require('./paper-letter');

const INDEX_PATH = path.join(__dirname, '..', 'renderer', 'index.html');
const PRELOAD_PATH = path.join(__dirname, '..', 'preload', 'preload.js');
const INDEX_URL = pathToFileURL(INDEX_PATH).href;
// The installer puts the engine beside app.asar. A copy run from source uses vendor.
const ENGINE_DIR = app.isPackaged
  ? path.join(process.resourcesPath, 'engine')
  : path.join(__dirname, '..', '..', 'vendor', 'engine');
const READER_DIR = app.isPackaged
  ? path.join(process.resourcesPath, 'reader')
  : path.join(__dirname, '..', '..', 'vendor', 'reader');
const MODEL_DIR = path.join(process.env.LOCALAPPDATA || app.getPath('userData'), brand.appName, 'models');
const CONTENT_SECURITY_POLICY = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data:",
  "font-src 'self'",
  "connect-src 'none'",
  "media-src 'none'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-src 'none'",
  "worker-src 'none'"
].join('; ');

app.commandLine.appendSwitch('disable-background-networking');
app.commandLine.appendSwitch('disable-component-update');
app.commandLine.appendSwitch('disable-domain-reliability');
app.commandLine.appendSwitch('disable-client-side-phishing-detection');
app.commandLine.appendSwitch('disable-sync');
app.commandLine.appendSwitch('metrics-recording-only');
app.commandLine.appendSwitch('no-pings');
app.commandLine.appendSwitch('disable-features', 'AutofillServerCommunication,MediaRouter,OptimizationHints,Translate,InterestCohort');
app.commandLine.appendSwitch('host-resolver-rules', 'MAP * ~NOTFOUND');
app.setName(brand.appName);
app.setAppUserModelId(brand.appId);

let mainWindow = null;
let settingsStore = null;
let currentSettings = null;
let inputRequestSeq = 0;
let clipboardReadInFlight = false;
let fraudService = null;
let engine = null;
let aiSetup = null;
let pictureHelper = null;
let paperLetter = null;

function localTodayIso() {
  const now = new Date();
  const year = String(now.getFullYear());
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return year + '-' + month + '-' + day;
}

function lockDownSession(targetSession) {
  targetSession.setPermissionRequestHandler((_webContents, _permission, callback) => callback(false));
  targetSession.setPermissionCheckHandler(() => false);
  if (typeof targetSession.setDevicePermissionHandler === 'function') {
    targetSession.setDevicePermissionHandler(() => false);
  }
  if (typeof targetSession.setSpellCheckerEnabled === 'function') {
    targetSession.setSpellCheckerEnabled(false);
  }
  if (typeof targetSession.enableNetworkEmulation === 'function') {
    targetSession.enableNetworkEmulation({ offline: true });
  }
  targetSession.on('will-download', (event) => event.preventDefault());
  targetSession.webRequest.onBeforeRequest((details, callback) => {
    callback(requestDecision(String(details.url || '')));
  });
  targetSession.webRequest.onHeadersReceived((details, callback) => {
    const responseHeaders = Object.assign({}, details.responseHeaders || {});
    responseHeaders['Content-Security-Policy'] = [CONTENT_SECURITY_POLICY];
    callback({ responseHeaders });
  });
}

function isTrustedSender(event) {
  if (!mainWindow || mainWindow.isDestroyed()) return false;
  if (event.sender !== mainWindow.webContents) return false;
  const frame = event.senderFrame;
  if (!frame || frame !== mainWindow.webContents.mainFrame) return false;
  return frame.url === INDEX_URL;
}

function requireTrustedSender(event) {
  if (!isTrustedSender(event)) throw new Error('Untrusted sender');
}

function sendToWindow(channel, value) {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(channel, value);
}

// Applies a change at once, also when it cannot be saved. Returns the reply for the window.
function changeSettings(patch) {
  const result = applySettingsPatch(settingsStore, currentSettings, patch, applyFraudCheckEnabled);
  currentSettings = result.settings;
  const reply = Object.assign({}, currentSettings);
  if (result.saveFailed) reply.saveFailed = true;
  return reply;
}

function applyFraudCheckEnabled(enabled) {
  fraudService.setEnabled(enabled);
  if (!enabled) {
    aiSetup.pause();
    engine.stop();
  }
}

function cropPicture(picture, box, widest) {
  const image = nativeImage.createFromBuffer(picture);
  const size = image.getSize();
  const width = Math.min(box.width, size.width - box.x);
  const height = Math.min(box.height, size.height - box.y);
  if (width < 1 || height < 1) return '';
  const piece = image.crop({ x: box.x, y: box.y, width: width, height: height });
  return 'data:image/jpeg;base64,' + (width > widest ? piece.resize({ width: widest }) : piece).toJPEG(85).toString('base64');
}

// Answers for a letter on paper. Pages that were read before are kept when a new page fails.
function handlePaper(input) {
  if (!input.ok && input.code === 'cancelled') return { ok: false, canceled: true };
  if (!input.ok) return { ok: false, error: { code: input.code, message: input.message } };
  return handleInput(input);
}

function handleInput(input, sourceText) {
  if (paperLetter && !(input && input.isPaper)) paperLetter.clear();
  if (!input || !input.ok) {
    if (fraudService) fraudService.clearLetter();
    return {
      ok: false,
      error: {
        code: input && input.code ? input.code : 'read_failed',
        message: input && input.message ? input.message : 'I could not read this letter.'
      }
    };
  }
  try {
    const guide = buildGuide(input, { today: localTodayIso() });
    if (input.isPaper) paperLetter.describeGuide(guide);
    if (fraudService) {
      const text = typeof sourceText === 'string' ? sourceText : (typeof guide.wholeText === 'string' ? guide.wholeText : '');
      fraudService.openLetter(text);
    }
    return { ok: true, result: guide };
  } catch (_error) {
    if (fraudService) fraudService.clearLetter();
    return { ok: false, error: { code: 'guide_failed', message: 'I could not read this letter.' } };
  }
}

const CLIPBOARD_TIMEOUT_MS = 2000;

function settleWithin(promise, ms) {
  let timer = null;
  const timeout = new Promise(function (resolve) {
    timer = setTimeout(function () { resolve({ timeout: true }); }, ms);
  });
  const work = Promise.resolve(promise).then(
    function (value) { return { timeout: false, ok: true, value: value }; },
    function (error) { return { timeout: false, ok: false, error: error }; }
  );
  return Promise.race([work, timeout]).finally(function () { if (timer) clearTimeout(timer); });
}

async function clipboardParagraphStarts() {
  try {
    for (const item of await clipboard.read()) {
      if (item.types.includes('text/html')) return paragraphStarts(await (await item.getType('text/html')).text());
    }
  } catch (_error) { /* Without the format, the usual line rules apply. */ }
  return [];
}

function registerIpc() {
  ipcMain.handle('app:get-info', (event) => {
    requireTrustedSender(event);
    return {
      appName: brand.appName,
      version: packageInfo.version,
      publisher: brand.publisher,
      contact: brand.contact,
      license: brand.license
    };
  });

  ipcMain.handle('letter:read-clipboard', async (event) => {
    requireTrustedSender(event);
    if (clipboardReadInFlight) return { ok: false, canceled: true };
    clipboardReadInFlight = true;
    const requestSeq = ++inputRequestSeq;
    try {
      let text = '';
      let copiedParagraphs = [];
      try {
        const textResult = await settleWithin(Promise.resolve().then(function () { return clipboard.readText(); }), CLIPBOARD_TIMEOUT_MS);
        if (requestSeq !== inputRequestSeq) return { ok: false, canceled: true };
        if (textResult.timeout) {
          return { ok: false, error: { code: 'clipboard_timeout', message: 'The letter could not be pasted. Please try again.' } };
        }
        if (!textResult.ok) {
          return { ok: false, error: { code: 'clipboard', message: "I couldn't read the clipboard. Please try again." } };
        }
        text = textResult.value;
        const htmlResult = await settleWithin(Promise.resolve().then(function () { return clipboardParagraphStarts(); }), CLIPBOARD_TIMEOUT_MS);
        if (requestSeq !== inputRequestSeq) return { ok: false, canceled: true };
        if (!htmlResult.timeout && htmlResult.ok) copiedParagraphs = htmlResult.value;
      } catch (_error) {
        if (requestSeq !== inputRequestSeq) return { ok: false, canceled: true };
        return { ok: false, error: { code: 'clipboard', message: "I couldn't read the clipboard. Please try again." } };
      }
      if (requestSeq !== inputRequestSeq) return { ok: false, canceled: true };
      if (typeof text !== 'string' || text.trim() === '') {
        return { ok: false, error: { code: 'empty', message: 'The clipboard has no words in it.' } };
      }
      return handleInput(Object.assign(readTextString(text), { copiedParagraphs: copiedParagraphs }), text);
    } finally {
      clipboardReadInFlight = false;
    }
  });

  ipcMain.handle('letter:open-file', async (event) => {
    requireTrustedSender(event);
    const requestSeq = ++inputRequestSeq;
    let selection;
    try {
      selection = await dialog.showOpenDialog(mainWindow, {
        title: 'Open a letter',
        properties: ['openFile'],
        dontAddToRecent: true,
        filters: PDF_READING_ENABLED ? openFileFilters() : [{ name: 'Letters (TXT)', extensions: ['txt'] }]
      });
    } catch (_error) {
      if (requestSeq !== inputRequestSeq) return { ok: false, canceled: true };
      return { ok: false, error: { code: 'file_read', message: 'I could not open this file.' } };
    }
    if (requestSeq !== inputRequestSeq) return { ok: false, canceled: true };
    if (!selection || selection.canceled || !selection.filePaths || !selection.filePaths[0]) {
      return { ok: false, canceled: true };
    }
    const input = await readLetterFile(selection.filePaths[0]);
    if (requestSeq !== inputRequestSeq) return { ok: false, canceled: true };
    let sourceText = null;
    if (input && input.ok) {
      try {
        if (path.extname(selection.filePaths[0]).toLowerCase() === '.txt') {
          const bytes = await fs.promises.readFile(selection.filePaths[0]);
          sourceText = decodeTextBuffer(bytes);
        }
      } catch (_error) { sourceText = null; }
      if (requestSeq !== inputRequestSeq) return { ok: false, canceled: true };
    }
    return handleInput(input, sourceText);
  });

  ipcMain.handle('letter:example', (event) => {
    requireTrustedSender(event);
    inputRequestSeq += 1;
    return handleInput(readTextString(EXAMPLE_LETTER), EXAMPLE_LETTER);
  });

  // The window shows the names of the scanners when it is not clear which one to use, or after a problem.
  // Some makers' drivers list their scanner even when it is not connected. Windows calls those software devices.
  ipcMain.handle('paper:scan', async (event, add, choice, ask) => {
    requireTrustedSender(event);
    const requestSeq = ++inputRequestSeq;
    const found = await pictureHelper.list();
    if (requestSeq !== inputRequestSeq) return { ok: false, canceled: true };
    if (!found.ok) return handlePaper(paperFailure(found.error === 'helper_missing' ? 'helper_missing' : 'scan_failed'));
    const scanners = found.scanners;
    const connected = scanners.filter((item) => !item.software);
    if (!scanners.length) return handlePaper(paperFailure('no_scanner'));
    const chosen = scanners.find((item) => item.id === choice) || (scanners.length === 1 ? scanners[0] : !ask && connected.length === 1 ? connected[0] : null);
    if (!chosen) return { ok: false, scanners: scanners.map((item) => ({ id: item.id, name: item.name })) };
    const input = await paperLetter.scan(chosen.id, add === true);
    if (requestSeq !== inputRequestSeq) return { ok: false, canceled: true };
    return handlePaper(input);
  });

  ipcMain.handle('paper:open-pictures', async (event, add) => {
    requireTrustedSender(event);
    const requestSeq = ++inputRequestSeq;
    let selection = null;
    try {
      selection = await dialog.showOpenDialog(mainWindow, {
        title: 'Select an image of your letter',
        properties: ['openFile', 'multiSelections'],
        dontAddToRecent: true,
        filters: [{ name: 'Pictures (JPG or PNG)', extensions: PICTURE_TYPES.slice() }]
      });
    } catch (_error) {
      return handlePaper(paperFailure('not_a_picture'));
    }
    if (requestSeq !== inputRequestSeq || !selection || selection.canceled || !selection.filePaths.length) return { ok: false, canceled: true };
    const files = selection.filePaths.slice().sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
    const input = await paperLetter.openPictures(files, add === true);
    if (requestSeq !== inputRequestSeq) return { ok: false, canceled: true };
    return handlePaper(input);
  });

  ipcMain.handle('paper:cancel', (event) => {
    requireTrustedSender(event);
    inputRequestSeq += 1;
    paperLetter.cancel();
    return null;
  });

  ipcMain.handle('paper:part-pictures', (event, number) => {
    requireTrustedSender(event);
    return Number.isInteger(number) ? paperLetter.partPictures(number) : [];
  });

  ipcMain.handle('letter:clear', async (event) => {
    requireTrustedSender(event);
    inputRequestSeq += 1;
    paperLetter.cancel();
    paperLetter.clear();
    if (fraudService) fraudService.clearLetter();
    return { ok: true };
  });

  ipcMain.handle('settings:get', (event) => {
    requireTrustedSender(event);
    return Object.assign({}, currentSettings);
  });

  ipcMain.handle('settings:save', (event, patch) => {
    requireTrustedSender(event);
    if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
      throw new TypeError('Invalid settings');
    }
    return changeSettings(patch);
  });

  ipcMain.handle('fraud:get-state', (event) => {
    requireTrustedSender(event);
    if (!currentSettings || !currentSettings.fraudCheckEnabled || !fraudService) return null;
    return fraudService.getState();
  });

  ipcMain.handle('ai:get-state', (event) => {
    requireTrustedSender(event);
    return aiSetup.getState();
  });

  // The only way to start the download. The person has just pressed Download or Try again.
  ipcMain.handle('ai:download', (event) => {
    requireTrustedSender(event);
    const settings = changeSettings({ fraudCheckEnabled: true });
    aiSetup.download().then(() => {
      // A letter opened during the download can be checked now.
      if (aiSetup.getState().status === 'ready' && fraudService.getState() === 'failed') fraudService.setEnabled(true);
    });
    return settings;
  });

  ipcMain.handle('ai:pause', (event) => {
    requireTrustedSender(event);
    aiSetup.pause();
    return null;
  });

  ipcMain.handle('ai:cancel', async (event) => {
    requireTrustedSender(event);
    const settings = changeSettings({ fraudCheckEnabled: false });
    await aiSetup.cancel();
    return settings;
  });

  ipcMain.handle('ai:remove', async (event) => {
    requireTrustedSender(event);
    const settings = changeSettings({ fraudCheckEnabled: false });
    await aiSetup.removeModel();
    return settings;
  });
}

function createWindow() {
  const workArea = screen.getPrimaryDisplay().workAreaSize;
  const width = Math.min(1480, Math.max(1000, workArea.width - 20));
  const height = Math.min(900, Math.max(600, workArea.height - 8));
  mainWindow = new BrowserWindow({
    width,
    height,
    minWidth: 1000,
    minHeight: 600,
    show: false,
    backgroundColor: '#f4f1e8',
    title: brand.appName,
    autoHideMenuBar: true,
    webPreferences: {
      preload: PRELOAD_PATH,
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      nodeIntegrationInWorker: false,
      spellcheck: false,
      devTools: false,
      webviewTag: false,
      webSecurity: true,
      allowRunningInsecureContent: false,
      navigateOnDragDrop: false,
      safeDialogs: true,
      disableDialogs: true,
      backgroundThrottling: false
    }
  });

  mainWindow.removeMenu();
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mainWindow.webContents.on('will-navigate', (event) => event.preventDefault());
  mainWindow.webContents.on('will-redirect', (event) => event.preventDefault());
  mainWindow.webContents.on('will-attach-webview', (event) => event.preventDefault());
  mainWindow.webContents.on('before-input-event', (event, input) => {
    const key = String(input.key || '').toLowerCase();
    const blocked =
      (input.control && input.shift && (key === 'i' || key === 'j' || key === 'c')) ||
      key === 'f12';
    if (blocked) event.preventDefault();
  });

  mainWindow.once('ready-to-show', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.show();
      mainWindow.focus();
    }
  });
  mainWindow.on('closed', () => {
    mainWindow = null;
    if (fraudService) fraudService.close();
  });

  mainWindow.loadURL(INDEX_URL);
}

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });

  app.on('web-contents-created', (_event, contents) => {
    contents.setWindowOpenHandler(() => ({ action: 'deny' }));
    contents.on('will-navigate', (event) => event.preventDefault());
    contents.on('will-redirect', (event) => event.preventDefault());
    contents.on('will-attach-webview', (event) => event.preventDefault());
  });

  app.whenReady().then(() => {
    lockDownSession(session.defaultSession);
    settingsStore = createSettingsStore({ directory: app.getPath('userData'), fraudCheck: true });
    currentSettings = settingsStore.load();
    const modelFile = createModelFile({ directory: MODEL_DIR });
    engine = createEngine({ engineDir: ENGINE_DIR, modelPath: modelFile.filePath });
    aiSetup = createAiSetup({ engine, modelFile, onState: (state) => sendToWindow('ai:state', state) });
    fraudService = createFraudService({
      client: createFraudClient({ engine, isModelReady: modelFile.isReady }),
      isEnabled: function () { return Boolean(currentSettings && currentSettings.fraudCheckEnabled); },
      sendState: function (word) { sendToWindow('fraud:state', word); }
    });
    pictureHelper = createPictureHelper({ readerDir: READER_DIR });
    paperLetter = createPaperLetter({
      helper: pictureHelper,
      readPicture: (picturePath, signal) => readPicture(READER_DIR, picturePath, { signal }),
      cropPicture,
      onProgress: (progress) => sendToWindow('paper:progress', progress)
    });
    paperLetter.removeLeftovers();
    registerIpc();
    createWindow();
  });

  app.on('before-quit', () => {
    if (fraudService) fraudService.close();
    if (paperLetter) paperLetter.cancel();
    if (aiSetup) aiSetup.pause();
    if (engine) engine.dispose();
    if (gotSingleInstanceLock) app.releaseSingleInstanceLock();
  });

  app.on('window-all-closed', () => {
    app.quit();
  });
}