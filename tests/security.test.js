'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createSettingsStore } = require('../src/main/settings-store');
const { isAllowedRequestUrl, requestDecision } = require('../src/main/network-policy');

const ROOT = path.join(__dirname, '..');
const SRC = path.join(ROOT, 'src');

function walk(dir, result) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (['node_modules', '.git', 'vendor', 'dist', 'dist-signed'].includes(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, result);
    else if (/\.(js|html|css|json|md)$/i.test(entry.name)) result.push(full);
  }
  return result;
}
function read(relative) { return fs.readFileSync(path.join(ROOT, relative), 'utf8'); }

test('settings store saves only settings and never extra letter text', function () {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wita-settings-'));
  try {
    const store = createSettingsStore({ directory: dir });
    assert.deepEqual(store.load(), {
      voiceURI: '', speed: 0.85, volume: 1, textSize: 36, highContrast: false, repeatIgnoreMs: 500
    });
    const saved = store.save({
      speed: 0.7, textSize: 44, highContrast: true, repeatIgnoreMs: 800,
      aiEnabled: true, letter: 'SecretLetterText that must never be saved', filePath: 'C:/private/letter.pdf'
    });
    assert.deepEqual(Object.keys(saved).sort(), ['highContrast', 'repeatIgnoreMs', 'speed', 'textSize', 'voiceURI', 'volume']);
    const files = fs.readdirSync(dir);
    assert.deepEqual(files, ['settings.json']);
    const raw = fs.readFileSync(path.join(dir, 'settings.json'), 'utf8');
    assert.ok(!raw.includes('SecretLetterText'));
    assert.ok(!raw.includes('letter.pdf'));
    assert.ok(!raw.includes('aiEnabled'));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('only the settings store and the AI model download write to disk; no renderer storage or HTML injection', function () {
  const files = walk(SRC, []);
  const writePattern = /\b(writeFileSync|writeFile|appendFileSync|appendFile|createWriteStream|renameSync|mkdirSync)\b/;
  const writers = [];
  for (const file of files) {
    if (writePattern.test(fs.readFileSync(file, 'utf8'))) writers.push(path.relative(SRC, file).replace(/\\/g, '/'));
  }
  assert.deepEqual(writers.sort(), ['main/ai-model-file.js', 'main/page-reader-worker.js', 'main/settings-store.js']);
  const modelFile = read('src/main/ai-model-file.js');
  assert.doesNotMatch(modelFile, /letter(?!pause)/i, 'the download code knows nothing about letters');
  const rendererFiles = files.filter((file) => file.includes(path.sep + 'renderer' + path.sep));
  for (const file of rendererFiles) {
    const text = fs.readFileSync(file, 'utf8');
    assert.doesNotMatch(text, /\binnerHTML\b|\bouterHTML\b|\binsertAdjacentHTML\b|\bdocument\.write\b/, path.basename(file));
    assert.doesNotMatch(text, /\blocalStorage\b|\bsessionStorage\b|\bindexedDB\b/, path.basename(file));
  }
  const mainFiles = files.filter((file) => file.includes(path.sep + 'main' + path.sep));
  for (const file of mainFiles) {
    const text = fs.readFileSync(file, 'utf8');
    assert.doesNotMatch(text, /\bconsole\.(log|error|warn|info)\b|\bprocess\.stdout\b|\bprocess\.stderr\b/, path.basename(file));
  }
});

test('no Ollama, old cards, or fitted test-letter rules remain, and AI details stay in the named files', function () {
  const files = walk(SRC, []);
  const modelAllowed = 'src/main/ai-model-file.js';
  const hostAllowed = 'src/main/ai-engine.js';
  const otherForbidden = [/aiEnabled|ai-enabled|aiStatus|ai-rewrite|analyzeInput|findFacts/,
    /May I help|What does it cost|More from the letter|No payment needed|This looks like/, /pay stubs|Lincoln|polling place|Pre-op instructions for|drive you home/i];
  for (const file of files) {
    const rel = path.relative(ROOT, file).replace(/\\/g, '/');
    const text = fs.readFileSync(file, 'utf8');
    for (const pattern of otherForbidden) assert.doesNotMatch(text, pattern, rel);
    assert.doesNotMatch(text, /ollama/i, rel);
    if (rel !== modelAllowed) assert.doesNotMatch(text, /\bqwen\d/i, rel);
    if (rel !== hostAllowed) assert.doesNotMatch(text, /localhost|127\.0\.0\.1/i, rel);
  }
  const readme = fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8');
  for (const pattern of otherForbidden.concat([/ollama/i])) assert.doesNotMatch(readme, pattern, 'README.md');
  const names = files.map((file) => path.basename(file));
  for (const gone of ['ai-checks.js', 'ai-lexicon.js', 'ai-rewrite.js', 'analyzer.js', 'cards.js', 'facts.js', 'ollama-client.js', 'word-swaps.js', 'card-updates.js']) {
    assert.ok(!names.includes(gone), gone + ' should be removed');
  }
});

test('the window blocks every network request and only the named files may connect', function () {
  assert.equal(isAllowedRequestUrl('file:///C:/letter.html'), true);
  assert.deepEqual(requestDecision('file:///C:/letter.html'), {});
  for (const url of ['http://example.com', 'https://example.com', 'ws://127.0.0.1', 'wss://example.com', 'ftp://example.com', 'data:text/html,hi']) {
    assert.equal(isAllowedRequestUrl(url), false, url);
    assert.deepEqual(requestDecision(url), { cancel: true }, url);
  }
  const main = read('src/main/main.js');
  for (const required of ['requestDecision', 'setPermissionRequestHandler', 'setPermissionCheckHandler', 'setDevicePermissionHandler', 'setSpellCheckerEnabled(false)', "on('will-download'", 'setWindowOpenHandler', "on('will-navigate'", "on('will-redirect'", "on('will-attach-webview'", 'onBeforeRequest', 'enableNetworkEmulation', 'offline: true', 'disable-background-networking', 'disable-component-update', 'disable-domain-reliability', 'disable-sync', 'host-resolver-rules']) {
    assert.ok(main.includes(required), 'main.js missing: ' + required);
  }
  const handlers = (main.match(/ipcMain\.handle\(/g) || []).length;
  const checks = (main.match(/requireTrustedSender\(event\);/g) || []).length;
  assert.ok(handlers >= 6);
  assert.equal(handlers, checks, 'every IPC handler needs a sender check');
  assert.doesNotMatch(main, /autoUpdater|checkForUpdates|shell\.openExternal|net\.request|https?\.request/);
  // fraud-check.js and ai-engine.js talk to the engine on this PC. ai-model-file.js downloads the model.
  const networkAllowed = new Set(['src/main/fraud-check.js', 'src/main/ai-engine.js', 'src/main/ai-model-file.js']);
  const networkPatterns = [/https?:\/\/(?!www\.w3\.org\/2000\/svg)/, /\b(fetch|XMLHttpRequest|WebSocket|EventSource|net\.request|https?\.get|https?\.request|dns\.lookup)\b/, /require\(['"](?:node:)?(?:http|https|http2|net|tls|dgram|dns|cluster)['"]\)/];
  for (const file of walk(SRC, [])) {
    const rel = path.relative(ROOT, file).replace(/\\/g, '/');
    const text = fs.readFileSync(file, 'utf8');
    if (networkAllowed.has(rel)) continue;
    for (const pattern of networkPatterns) assert.doesNotMatch(text, pattern, rel);
  }
  const fraud = read('src/main/fraud-check.js');
  assert.match(fraud, /require\('node:http'\)/);
  assert.match(fraud, /host: connection\.host/);
  assert.doesNotMatch(fraud, /https/);
  const engine = read('src/main/ai-engine.js');
  assert.match(engine, /const ENGINE_HOST = '127\.0\.0\.1';/);
  assert.doesNotMatch(engine, /https|0\.0\.0\.0/);
  const modelFile = read('src/main/ai-model-file.js');
  assert.doesNotMatch(modelFile, /require\('node:http'\)|http:\/\//);
  assert.deepEqual(modelFile.match(/https:\/\/[^/']+/g), ['https://huggingface.co']);
  assert.equal((main.match(/aiSetup\.download\(/g) || []).length, 1, 'only one button press handler may start the download');
  const preload = read('src/preload/preload.js');
  assert.match(preload, /contextBridge\.exposeInMainWorld\('wita'/);
  assert.doesNotMatch(preload, /require\(['"]node:|remote|child_process|fs/);
  assert.doesNotMatch(preload, /reword|cancelAi|checkAi/);
});
test('content security policy is strict in both HTML and headers', function () {
  const html = read('src/renderer/index.html');
  const main = read('src/main/main.js');
  for (const source of [html, main]) {
    assert.match(source, /default-src 'none'/);
    assert.match(source, /script-src 'self'/);
    assert.match(source, /connect-src 'none'/);
    assert.match(source, /object-src 'none'/);
    assert.match(source, /base-uri 'none'/);
    assert.match(source, /form-action 'none'/);
    assert.match(source, /frame-src 'none'/);
  }
  assert.ok(!html.includes('onclick=') && !html.includes('<script>'));
  assert.ok(!html.includes('card-updates.js'));
});

test('PDF worker is text-only, isolated, memory-limited, and time-limited', function () {
  const worker = read('src/main/pdf-worker.js');
  const processFile = read('src/main/pdf-process.js');
  assert.match(worker, /isEvalSupported: false/);
  assert.match(worker, /disableFontFace: true/);
  assert.match(worker, /disableAutoFetch: true/);
  assert.match(worker, /disableStream: true/);
  assert.match(worker, /getTextContent\(\)/);
  assert.match(worker, /getAnnotations\(\{ intent: 'display' \}\)/);
  assert.doesNotMatch(worker, /getAttachments|getOutline|getJavaScript|\beval\s*\(|new Function/);
  assert.match(processFile, /--max-old-space-size=/);
  assert.match(processFile, /PDF_MEMORY_MB = 400/);
  assert.match(processFile, /PDF_TIMEOUT_MS = 20000/);
  assert.match(processFile, /child\.kill\('SIGKILL'\)/);
  assert.match(worker, /memoryUsage\(\)\.rss/);
  assert.match(worker, /pdf_memory/);
});

test('runtime dependencies, license, author, and local-only paths are constrained', function () {
  const pkg = JSON.parse(read('package.json'));
  assert.equal(pkg.license, 'AGPL-3.0-only');
  assert.deepEqual(Object.keys(pkg.dependencies), ['pdfjs-dist']);
  assert.equal(pkg.dependencies['pdfjs-dist'], '6.5.438');
  assert.equal(pkg.devDependencies.electron, '45.8.2');
  assert.equal(pkg.author.name, 'The HensStuff Co');
  assert.equal(pkg.author.email, 'devrequest@thekacklinghens.com');
  assert.equal(pkg.private, true);
  const main = read('src/main/main.js');
  assert.match(main, /dontAddToRecent:\s*true/);
});

test('project text contains no local user paths or outside brand names', function () {
  const files = walk(ROOT, []);
  const brandPattern = /\b[A-Z][a-zA-Z]+\s+(?:Labs|Studios?|Corporation|Corp\.?|LLC|LLP|Inc\.?)\b/g;
  for (const file of files) {
    const rel = path.relative(ROOT, file).replace(/\\/g, '/');
    const text = fs.readFileSync(file, 'utf8');
    assert.doesNotMatch(text, /(?:[A-Za-z]:\\Users\\[^\\\s"'\x60]+|\/Users\/[A-Za-z0-9._-]+|\/home\/[A-Za-z0-9._-]+)/i, rel);
    // The signing script checks the signature on Microsoft's own runtime files.
    assert.deepEqual((text.match(brandPattern) || []).filter((name) => name !== 'Microsoft Corporation'), [], rel);
  }
});
