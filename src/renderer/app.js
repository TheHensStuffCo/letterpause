(function () {
  'use strict';

  const TEXT_SIZES = [32, 36, 40, 44, 48];
  const DEFAULT_SETTINGS = { voiceURI: '', speed: 0.85, volume: 1, textSize: 36, highContrast: false, repeatIgnoreMs: 500, fraudCheckEnabled: false };
  const MARK_ICONS = { ask: 'icon-list', 'do-not': 'icon-warning', 'date-time': 'icon-calendar', money: 'icon-coin', phone: 'icon-phone' };
  const TRICK_QUESTIONS = [
    'Does it ask for money, gift cards, or a code?',
    'Does it tell you to hurry?',
    'Does it tell you not to tell anyone?',
    'Is this letter a surprise to you?'
  ];
  const TRICK_STOP_TEXT = "Stop for now. Do not pay, reply, or call the number in this letter yet. Ask someone you trust. If it might be real, call the office on a number you already have, such as on an old bill or your card.";
  const TRICK_ALL_NO_TEXT = "I can't tell if a letter is real. If anything feels wrong, ask someone you trust.";
  const FRAUD_TEXTS = {
    running: 'The AI is still checking. You can wait, or go on.',
    flagged: 'Be careful. The AI saw things that scam letters often have. It can be wrong, and real letters can look like this too. Before you pay, reply or call, ask someone you trust.',
    'not-flagged': 'The AI did not find signs of fraud. It misses some scams, so this letter could still be a trick. Please answer the next questions.',
    failed: 'The AI could not check this letter. Please answer the next questions.'
  };
  const AI_QUESTIONS = {
    download: { text: 'This downloads an AI model once (2.5 GB). Your letters are never sent.', yes: 'Download', no: 'Not now' },
    remove: { text: 'Remove the AI model from this computer? To use it again, you must download 2.5 GB again.', yes: 'Remove', no: 'Keep it' }
  };
  const SCREEN_IDS = ['home-screen', 'paper-screen', 'intro-screen', 'reader-screen', 'help-screen', 'ai-fraud-screen', 'trick-screen', 'trick-result-screen', 'done-screen'];
  const $ = (id) => document.getElementById(id);
  const state = { info: null, settings: Object.assign({}, DEFAULT_SETTINGS), guide: null, kept: new Set(), partIndex: 0, review: false, reviewIndex: 0, busy: false, screen: 'home', settingsReturnFocus: null, showAllHelp: false, trickAnswers: [], trickIndex: 0, trickStarted: false, fraudState: null, ai: null, aiQuestion: null, settingsSaveFailed: false, paperSource: null, paperAdd: false, scannerId: null, paperJob: 0 };
  const els = {};
  let speech = null;
  let reader = null;
  let pressGuard = null;
  let saveQueue = Promise.resolve();
  let saveSeq = 0;
  let latestSaveSeq = 0;

  function cacheElements() {
    [
      'app', 'home-screen', 'paper-screen', 'paper-title', 'paper-text', 'paper-scanners', 'paper-again-button', 'paper-cancel-button', 'scan-button', 'picture-button', 'add-page-button', 'part-paper', 'part-pictures', 'part-check', 'intro-screen', 'reader-screen', 'help-screen', 'ai-fraud-screen', 'trick-screen', 'trick-result-screen', 'done-screen',
      'app-title', 'paste-button', 'open-button', 'example-button', 'home-message',
      'intro-text', 'intro-marks-notice', 'intro-pdf-notice', 'intro-warning', 'intro-warning-text', 'intro-read-button', 'intro-stop-button', 'intro-next-button',
      'kept-heading', 'part-count', 'warning-banner', 'warning-text', 'part-marks', 'part-scroll',
      'part-text', 'part-up-button', 'part-more-button', 'part-fraud', 'part-help', 'part-help-list', 'more-help-button', 'help-screen-list', 'help-read-button', 'help-stop-button', 'back-to-letter-button',
      'fraud-warning', 'fraud-text', 'fraud-read-button', 'fraud-stop-button', 'fraud-back-button', 'fraud-next-button',
      'trick-question', 'trick-yes-button', 'trick-no-button', 'trick-unsure-button', 'trick-read-button', 'trick-stop-button', 'trick-back-button', 'trick-skip-button', 'trick-result-text', 'trick-result-read-button', 'trick-result-stop-button', 'trick-result-back-button', 'trick-result-done-button',
      'back-button', 'read-button', 'stop-button', 'keep-button', 'whole-button', 'next-button',
      'start-over-button', 'speech-status', 'done-read-button', 'done-stop-button', 'done-start-over-button',
      'whole-dialog', 'whole-text', 'whole-read-button', 'whole-stop-button', 'close-whole-button', 'settings-dialog', 'voice-select',
      'voice-help', 'speed-slower', 'speed-faster', 'speed-output', 'volume-quieter',
      'volume-louder', 'volume-output', 'size-smaller', 'size-larger', 'size-output',
      'high-contrast', 'repeat-shorter', 'repeat-longer', 'repeat-output', 'fraud-check-enabled', 'fraud-check-description', 'fraud-check-save-error', 'ai-question', 'ai-question-text', 'ai-yes-button', 'ai-no-button',
      'ai-panel', 'ai-status', 'ai-progress-row', 'ai-progress', 'ai-percent', 'ai-download-button', 'ai-pause-button', 'ai-cancel-button', 'ai-remove-button',
      'close-settings-button', 'home-settings-button', 'reader-settings-button'
    ].forEach(function (id) { els[id] = $(id); });
  }

  function setHomeMessage(text) { els['home-message'].textContent = typeof text === 'string' ? text : ''; }

  function setBusy(busy) {
    state.busy = busy;
    ['paste-button', 'scan-button', 'picture-button', 'open-button', 'example-button'].forEach(function (id) { els[id].disabled = busy; });
  }

  function setSpeechStatus(text) { els['speech-status'].textContent = typeof text === 'string' ? text : ''; }

  function guardPress(key, bypass) {
    if (!pressGuard) return true;
    return pressGuard.allow(key, Boolean(bypass));
  }

  function createUseIcon(symbolId, className) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', className || 'icon');
    svg.setAttribute('aria-hidden', 'true');
    const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
    use.setAttribute('href', '#' + symbolId);
    svg.appendChild(use);
    return svg;
  }

  function adjustNumber(key, delta, min, max) {
    const current = Number(state.settings[key]);
    const next = Math.round(Math.min(max, Math.max(min, current + delta)) * 100) / 100;
    if (next !== current) updateSetting(key, next);
  }

  function formatRepeat(ms) { return ms <= 0 ? 'Off' : (ms / 1000).toFixed(1) + ' seconds'; }

  function applySettings() {
    const settings = state.settings;
    document.body.classList.toggle('high-contrast', Boolean(settings.highContrast));
    TEXT_SIZES.forEach(function (size) { els.app.classList.toggle('text-size-' + size, Number(settings.textSize) === size); });
    if (state.screen === 'reader') requestAnimationFrame(updateScrollButtons);
  }
  function populateVoices() {
    const select = els['voice-select'];
    if (!speech) {
      select.textContent = '';
      const option = document.createElement('option');
      option.value = '';
      option.textContent = 'No local voice found';
      select.appendChild(option);
      select.disabled = true;
      els['voice-help'].textContent = 'Read aloud is not available in this window.';
      return;
    }
    speech.refreshVoices();
    const voices = speech.getLocalVoices();
    select.textContent = '';
    if (!voices.length) {
      const option = document.createElement('option');
      option.value = '';
      option.textContent = 'No local voice found';
      select.appendChild(option);
      select.disabled = true;
      els['voice-help'].textContent = 'No voice that works on this PC was found.';
      return;
    }
    select.disabled = false;
    voices.forEach(function (voice) {
      const option = document.createElement('option');
      option.value = voice.voiceURI;
      option.textContent = voice.name + (voice.lang ? ' (' + voice.lang + ')' : '');
      select.appendChild(option);
    });
    const selected = voices.some((voice) => voice.voiceURI === state.settings.voiceURI) ? state.settings.voiceURI : voices[0].voiceURI;
    select.value = selected;
    els['voice-help'].textContent = 'Only voices on this PC are listed.';
  }

  function syncSettingsUI() {
    const settings = state.settings;
    els['speed-output'].textContent = Number(settings.speed).toFixed(2);
    els['volume-output'].textContent = Math.round(Number(settings.volume) * 100) + '%';
    els['size-output'].textContent = settings.textSize + ' px';
    els['repeat-output'].textContent = formatRepeat(Number(settings.repeatIgnoreMs));
    els['high-contrast'].checked = Boolean(settings.highContrast);
    updateAiPanel();
    const select = els['voice-select'];
    if (speech) {
      const voices = speech.getLocalVoices();
      if (voices.length) select.value = voices.some((voice) => voice.voiceURI === settings.voiceURI) ? settings.voiceURI : voices[0].voiceURI;
    }
  }

  function persistPatch(patch) {
    const seq = ++saveSeq;
    latestSaveSeq = seq;
    saveQueue = saveQueue.then(async function () {
      let saved = null;
      let failed = false;
      try {
        saved = await window.wita.saveSettings(patch);
      } catch (_error) {
        failed = true;
      }
      if (seq !== latestSaveSeq) return;
      if (saved && typeof saved === 'object') {
        failed = failed || Boolean(saved.saveFailed);
        const clean = Object.assign({}, saved);
        delete clean.saveFailed;
        state.settings = Object.assign({}, state.settings, clean);
      }
      state.settingsSaveFailed = failed;
      applySettings();
      syncSettingsUI();
    });
    return saveQueue;
  }

  function updateSetting(key, value) {
    const patch = {};
    patch[key] = value;
    state.settings = Object.assign({}, state.settings, patch);
    applySettings();
    syncSettingsUI();
    return persistPatch(patch);
  }

  function setHidden(id, hidden) {
    const hadFocus = document.activeElement === els[id];
    els[id].hidden = hidden;
    return hidden && hadFocus;
  }

  function updateAiPanel() {
    const enabled = Boolean(state.settings.fraudCheckEnabled);
    const ai = state.ai || { status: '', message: '', percent: 0, hasFiles: false };
    const question = AI_QUESTIONS[state.aiQuestion];
    const busy = ai.status === 'downloading' || ai.status === 'verifying';
    const unfinished = ai.hasFiles && ai.percent < 100;
    els['fraud-check-enabled'].checked = enabled || state.aiQuestion === 'download';
    els['fraud-check-save-error'].hidden = !state.settingsSaveFailed;
    els['ai-question'].hidden = !question;
    if (question) {
      els['ai-question-text'].textContent = question.text;
      els['ai-yes-button'].textContent = question.yes;
      els['ai-no-button'].textContent = question.no;
    }
    els['ai-panel'].hidden = Boolean(question) || !ai.status || !(enabled || ai.hasFiles || ai.status === 'error');
    const message = enabled || ai.status !== 'ready' ? ai.message : 'The AI model is on this computer. The check is off.';
    // Setting the same words again would make a screen reader repeat them.
    if (els['ai-status'].textContent !== message) els['ai-status'].textContent = message;
    els['ai-progress-row'].hidden = !busy;
    els['ai-progress'].value = ai.percent;
    els['ai-percent'].textContent = ai.percent + '%';
    els['ai-download-button'].textContent = ai.status === 'error' ? 'Try again' : ai.status === 'paused' ? 'Carry on' : 'Download';
    const lostFocus = [
      setHidden('ai-download-button', !enabled || !(ai.status === 'missing' || ai.status === 'paused' || ai.status === 'error')),
      setHidden('ai-pause-button', !busy),
      setHidden('ai-cancel-button', !(busy || (unfinished && (ai.status === 'paused' || ai.status === 'error')))),
      setHidden('ai-remove-button', !(ai.hasFiles && !unfinished && (ai.status === 'ready' || ai.status === 'error')))
    ].includes(true);
    if (lostFocus) els['fraud-check-enabled'].focus({ preventScroll: true });
  }

  async function refreshAiState() {
    try { state.ai = await window.wita.getAiState(); } catch (_error) { state.ai = null; }
    updateAiPanel();
  }

  async function runAiAction(action) {
    try {
      const settings = await action();
      if (settings) {
        state.settings.fraudCheckEnabled = settings.fraudCheckEnabled;
        state.settingsSaveFailed = Boolean(settings.saveFailed);
      }
      // A newer state may have arrived while waiting for this reply.
      state.ai = await window.wita.getAiState();
    } catch (_error) {
      state.settings.fraudCheckEnabled = Boolean((await window.wita.getSettings().catch(function () { return {}; })).fraudCheckEnabled);
    }
    if (!state.settings.fraudCheckEnabled) state.fraudState = null;
    updateAiPanel();
    return syncFraudState();
  }

  function askAiQuestion(name) {
    state.aiQuestion = name;
    updateAiPanel();
    els['ai-question'].scrollIntoView({ block: 'nearest' });
    els['ai-no-button'].focus({ preventScroll: true });
  }

  function answerAiQuestion(yes) {
    const name = state.aiQuestion;
    state.aiQuestion = null;
    updateAiPanel();
    els['fraud-check-enabled'].focus({ preventScroll: true });
    if (yes) runAiAction(name === 'remove' ? window.wita.removeAi : window.wita.downloadAi);
  }

  async function changeFraudCheck(enabled) {
    state.aiQuestion = null;
    state.fraudState = null;
    if (enabled) {
      await refreshAiState();
      // Nothing is saved or downloaded before the person answers.
      if (!state.ai || state.ai.status !== 'ready') return askAiQuestion('download');
    }
    await updateSetting('fraudCheckEnabled', enabled);
    // The box must show what was really saved.
    await runAiAction(async function () { return null; });
  }

  function syncFraudState() {
    if (!state.settings.fraudCheckEnabled || !window.wita || typeof window.wita.getFraudState !== 'function') {
      state.fraudState = null;
      return Promise.resolve();
    }
    return Promise.resolve(window.wita.getFraudState()).then(function (word) {
      if (!state.settings.fraudCheckEnabled) return;
      if (word === 'running' || word === 'flagged' || word === 'not-flagged' || word === 'failed') {
        state.fraudState = word;
        if (state.screen === 'fraud') updateFraudScreen();
      }
    }).catch(function () {});
  }

  function handleReaderState(status, message) {
    if (status === 'reading') setSpeechStatus('Reading aloud.');
    else if (status === 'finished') setSpeechStatus('Finished reading.');
    else if (status === 'stopped') setSpeechStatus('');
    else setSpeechStatus(message || '');
  }

  function setupSpeech() {
    if (!window.speechSynthesis || !window.SpeechSynthesisUtterance || !window.WitaSpeech || !window.WitaReader) return;
    speech = window.WitaSpeech.createSpeech(window.speechSynthesis, window.SpeechSynthesisUtterance);
    speech.refreshVoices();
    reader = window.WitaReader.createReader({ speech: speech, getSettings: function () { return state.settings; }, onState: handleReaderState });
    if (typeof window.speechSynthesis.addEventListener === 'function') {
      window.speechSynthesis.addEventListener('voiceschanged', function () {
        if (!speech) return;
        speech.refreshVoices();
        if (els['settings-dialog'] && els['settings-dialog'].open) populateVoices();
        syncSettingsUI();
      });
    }
  }

  function showOnly(screenId) { SCREEN_IDS.forEach(function (id) { els[id].hidden = id !== screenId; }); }

  function setWarning(guide, banner, textEl) {
    const warnings = guide && Array.isArray(guide.warnings) ? guide.warnings : [];
    banner.hidden = warnings.length === 0;
    textEl.textContent = warnings.join(' ');
  }
  function appendWords(container, text, offset, checks) {
    const source = typeof text === 'string' ? text : '';
    const pattern = /\S+/g;
    let match;
    let cursor = 0;
    while ((match = pattern.exec(source)) !== null) {
      if (match.index > cursor) container.appendChild(document.createTextNode(source.slice(cursor, match.index)));
      const wordEl = document.createElement('span');
      wordEl.className = 'word';
      wordEl.dataset.start = String(offset + match.index);
      wordEl.dataset.end = String(offset + match.index + match[0].length);
      wordEl.textContent = match[0];
      const start = offset + match.index;
      const end = start + match[0].length;
      if ((checks || []).some(function (check) { return check.start < end && check.end > start; })) wordEl.classList.add('word-check');
      container.appendChild(wordEl);
      cursor = match.index + match[0].length;
    }
    if (cursor < source.length) container.appendChild(document.createTextNode(source.slice(cursor)));
  }

  function boldSpans(part) {
    const spans = [];
    (part.marks || []).forEach(function (mark) { (mark.spans || []).forEach(function (span) { spans.push({ start: span.start, end: span.end }); }); });
    spans.sort((a, b) => a.start - b.start || a.end - b.end);
    const merged = [];
    for (const span of spans) {
      const start = Math.max(0, Math.min(part.text.length, span.start));
      const end = Math.max(start, Math.min(part.text.length, span.end));
      if (end <= start) continue;
      const previous = merged[merged.length - 1];
      if (previous && start <= previous.end) previous.end = Math.max(previous.end, end);
      else merged.push({ start: start, end: end });
    }
    return merged;
  }

  function renderPartText(container, part) {
    container.textContent = '';
    const spans = boldSpans(part);
    let cursor = 0;
    spans.forEach(function (span) {
      if (span.start > cursor) appendWords(container, part.text.slice(cursor, span.start), cursor, part.checks);
      const strong = document.createElement('strong');
      appendWords(strong, part.text.slice(span.start, span.end), span.start, part.checks);
      container.appendChild(strong);
      cursor = span.end;
    });
    if (cursor < part.text.length) appendWords(container, part.text.slice(cursor), cursor, part.checks);
  }

  // Shows the piece of the paper that holds this part, and names the words to check on it.
  function renderPaper(part) {
    const words = Array.from(new Set((part.checks || []).map(function (check) { return check.text; })));
    els['part-check'].hidden = words.length === 0;
    els['part-check'].textContent = words.length ? 'Look at the paper. I may have read this wrong: ' + words.slice(0, 4).join('  ') + (words.length > 4 ? '  and more' : '') : '';
    els['part-paper'].hidden = true;
    els['part-pictures'].textContent = '';
    if (!part.hasPicture) return;
    const guide = state.guide;
    window.wita.getPartPictures(part.number).then(function (pictures) {
      if (state.guide !== guide || currentPart() !== part || !pictures.length) return;
      els['part-pictures'].textContent = '';
      pictures.forEach(function (source) {
        const picture = document.createElement('img');
        picture.alt = 'This part of your letter on the paper';
        picture.addEventListener('load', updateScrollButtons);
        picture.src = source;
        els['part-pictures'].appendChild(picture);
      });
      els['part-paper'].hidden = false;
      updateScrollButtons();
    }).catch(function () {});
  }

  function renderMarks(part) {
    const box = els['part-marks'];
    box.textContent = '';
    const marks = part.marks || [];
    box.hidden = marks.length === 0;
    marks.forEach(function (mark) {
      const row = document.createElement('div');
      row.className = 'mark';
      row.dataset.mark = mark.id;
      row.appendChild(createUseIcon(MARK_ICONS[mark.id] || 'icon-list', 'icon mark-icon'));
      const label = document.createElement('span');
      label.className = 'mark-label sentence';
      label.textContent = mark.label;
      row.appendChild(label);
      box.appendChild(row);
    });
  }

  const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const WEEKDAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  function dateAdviceNow(mention) {
    if (!mention) return '';
    if (mention.invalid) return 'This date does not exist. Call to check.';
    if (!mention.yearKnown || mention.year < 2000 || mention.year > 2099) return '';
    const target = Date.UTC(mention.year, mention.month - 1, mention.day);
    const weekday = WEEKDAY_NAMES[new Date(target).getUTCDay()];
    const dateText = MONTH_NAMES[mention.month - 1] + ' ' + mention.day + ', ' + mention.year;
    const now = new Date();
    const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
    const diff = Math.round((target - today) / 86400000);
    if (diff < 0) return dateText + ' is a ' + weekday + '. This day has passed.';
    if (diff === 0) return dateText + ' is a ' + weekday + ', today.';
    return dateText + ' is a ' + weekday + ', in ' + diff + (diff === 1 ? ' day.' : ' days.');
  }

  function helpLinesForPart(part) {
    if (part && Array.isArray(part.dateMentions) && Array.isArray(part.wordHelp)) {
      const lines = part.dateMentions.map(dateAdviceNow).filter(Boolean).concat(part.wordHelp);
      return Array.from(new Set(lines));
    }
    return (part && part.help ? part.help : []).concat(part && part.moreHelp ? part.moreHelp : []);
  }

  function renderHelp(part) {
    const section = els['part-help'];
    const list = els['part-help-list'];
    list.textContent = '';
    const all = helpLinesForPart(part);
    const first = all.slice(0, 3);
    section.hidden = first.length === 0;
    first.forEach(function (line) {
      const item = document.createElement('p');
      item.className = 'help-item sentence';
      item.textContent = line;
      list.appendChild(item);
    });
    els['more-help-button'].disabled = false;
    els['more-help-button'].textContent = 'More help';
  }

  function showHelpScreen() {
    const part = currentPart();
    if (!part) return;
    if (reader) reader.stop();
    state.screen = 'help';
    showOnly('help-screen');
    const list = els['help-screen-list'];
    list.textContent = '';
    const lines = helpLinesForPart(part);
    lines.forEach(function (line) {
      const item = document.createElement('p');
      item.className = 'help-item sentence';
      item.textContent = line;
      list.appendChild(item);
    });
    els['back-to-letter-button'].focus({ preventScroll: true });
  }

  function keptParts() { return state.guide ? state.guide.parts.filter((part) => state.kept.has(part.number)) : []; }

  function currentPart() {
    if (!state.guide) return null;
    if (state.review) {
      const list = keptParts();
      if (!list.length) return null;
      state.reviewIndex = Math.max(0, Math.min(list.length - 1, state.reviewIndex));
      return list[state.reviewIndex];
    }
    state.partIndex = Math.max(0, Math.min(state.guide.parts.length - 1, state.partIndex));
    return state.guide.parts[state.partIndex] || null;
  }

  function updateScrollButtons() {
    const box = els['part-scroll'];
    if (!box) return;
    const max = Math.max(0, box.scrollHeight - box.clientHeight);
    els['part-up-button'].disabled = box.scrollTop <= 1;
    els['part-more-button'].disabled = box.scrollTop >= max - 1;
  }

  function scrollPart(direction) {
    const box = els['part-scroll'];
    if (!box) return;
    const amount = Math.max(80, Math.floor(box.clientHeight * 0.7));
    box.scrollTop += direction * amount;
    updateScrollButtons();
  }
  function showHome() {
    if (reader) reader.stop();
    state.screen = 'home';
    state.guide = null;
    state.kept = new Set();
    state.partIndex = 0;
    state.review = false;
    state.reviewIndex = 0;
    state.showAllHelp = false;
    state.trickAnswers = [];
    state.trickIndex = 0;
    state.trickStarted = false;
    state.fraudState = null;
    showOnly('home-screen');
    setSpeechStatus('');
    setHomeMessage('');
    if (els['whole-dialog'].open) els['whole-dialog'].close();
    if (els['settings-dialog'].open) els['settings-dialog'].close();
    els['part-marks'].textContent = '';
    els['part-text'].textContent = '';
    els['part-pictures'].textContent = '';
    els['part-check'].textContent = '';
    els['part-help-list'].textContent = '';
    els['part-help'].hidden = true;
    els['part-fraud'].textContent = '';
    els['part-fraud'].hidden = true;
    els['fraud-text'].textContent = '';
    els['fraud-warning'].hidden = true;
    els['trick-question'].textContent = '';
    els['trick-result-text'].textContent = '';
    els['help-screen-list'].textContent = '';
    els['part-count'].textContent = '';
    els['whole-text'].textContent = '';
    els['warning-text'].textContent = '';
    els['intro-warning-text'].textContent = '';
    els['intro-pdf-notice'].textContent = '';
    els['intro-pdf-notice'].hidden = true;
    els['part-scroll'].scrollTop = 0;
    els['paste-button'].focus({ preventScroll: true });
  }

  function showIntro() {
    if (!state.guide) return showHome();
    if (reader) reader.stop();
    state.trickAnswers = [];
    state.trickIndex = 0;
    state.trickStarted = false;
    state.screen = 'intro';
    showOnly('intro-screen');
    els['intro-text'].textContent = 'This letter has ' + state.guide.totalParts + (state.guide.totalParts === 1 ? ' part.' : ' parts.') + ' I will show you one part at a time.';
    els['intro-pdf-notice'].hidden = !state.guide.pdfNotice;
    els['intro-pdf-notice'].textContent = state.guide.pdfNotice || '';
    setWarning(state.guide, els['intro-warning'], els['intro-warning-text']);
    els['add-page-button'].hidden = !(state.guide.paper && state.guide.paper.canAdd);
    setSpeechStatus('');
    els['intro-next-button'].focus({ preventScroll: true });
  }

  function updateFraudScreen() {
    const word = state.fraudState === 'flagged' || state.fraudState === 'not-flagged' || state.fraudState === 'failed' ? state.fraudState : 'running';
    const nextText = FRAUD_TEXTS[word];
    if (els['fraud-text'].textContent !== nextText) els['fraud-text'].textContent = nextText;
    els['fraud-text'].classList.toggle('flagged', word === 'flagged');
    els['fraud-warning'].hidden = word !== 'flagged';
  }

  function showFraudScreen() {
    if (!state.guide) return showHome();
    if (reader) reader.stop();
    state.screen = 'fraud';
    showOnly('ai-fraud-screen');
    updateFraudScreen();
    els['fraud-next-button'].focus({ preventScroll: true });
    if (state.settings.fraudCheckEnabled) syncFraudState();
  }

  function handleFraudBack() {
    if (!state.guide) return showHome();
    if (state.kept.size > 0) {
      state.review = true;
      state.reviewIndex = Math.max(0, keptParts().length - 1);
      showPartScreen();
      return;
    }
    state.review = false;
    state.partIndex = Math.max(0, state.guide.parts.length - 1);
    showPartScreen();
  }

  function afterPartsDone() {
    if (state.settings.fraudCheckEnabled) showFraudScreen();
    else startTrickQuestions();
  }

  function startTrickQuestions() {
    if (!state.guide) return showHome();
    if (!state.trickStarted) {
      state.trickAnswers = [];
      state.trickIndex = 0;
      state.trickStarted = true;
    }
    showTrickQuestion();
  }

  function showTrickQuestion() {
    if (reader) reader.stop();
    state.screen = 'trick';
    const current = state.trickAnswers[state.trickIndex] || '';
    els['trick-question'].textContent = TRICK_QUESTIONS[state.trickIndex] || '';
    [['yes', 'trick-yes-button'], ['no', 'trick-no-button'], ['unsure', 'trick-unsure-button']].forEach(function (pair) {
      const chosen = current === pair[0];
      els[pair[1]].setAttribute('aria-pressed', chosen ? 'true' : 'false');
      els[pair[1]].classList.toggle('answer-chosen', chosen);
    });
    showOnly('trick-screen');
    const focusTarget = current === 'no' ? els['trick-no-button'] : current === 'unsure' ? els['trick-unsure-button'] : els['trick-yes-button'];
    focusTarget.focus({ preventScroll: true });
  }

  function answerTrick(answer) {
    state.trickAnswers[state.trickIndex] = answer;
    if (state.trickIndex < TRICK_QUESTIONS.length - 1) {
      state.trickIndex += 1;
      showTrickQuestion();
      return;
    }
    showTrickResult();
  }

  function showTrickResult() {
    if (reader) reader.stop();
    state.screen = 'trick-result';
    const needsStop = state.trickAnswers.some(function (answer) { return answer === 'yes' || answer === 'unsure'; });
    els['trick-result-text'].textContent = needsStop ? TRICK_STOP_TEXT : TRICK_ALL_NO_TEXT;
    showOnly('trick-result-screen');
    els['trick-result-done-button'].focus({ preventScroll: true });
  }

  function goBackTrick() {
    if (reader) reader.stop();
    if (state.screen === 'trick') {
      if (state.trickIndex > 0) {
        state.trickIndex -= 1;
        showTrickQuestion();
        return;
      }
      if (state.settings.fraudCheckEnabled) {
        showFraudScreen();
        return;
      }
      if (!state.guide) return showHome();
      if (state.kept.size > 0) {
        state.review = true;
        state.reviewIndex = Math.max(0, keptParts().length - 1);
        showPartScreen();
        return;
      }
      state.review = false;
      state.partIndex = Math.max(0, state.guide.parts.length - 1);
      showPartScreen();
      return;
    }
    if (state.screen === 'trick-result') {
      state.trickIndex = TRICK_QUESTIONS.length - 1;
      showTrickQuestion();
    }
  }

  function showDone() {
    if (reader) reader.stop();
    state.screen = 'done';
    state.review = false;
    showOnly('done-screen');
    setSpeechStatus('');
    els['done-start-over-button'].focus({ preventScroll: true });
  }

  function showPartScreen() {
    if (!state.guide) return showHome();
    if (state.review && keptParts().length === 0) return startTrickQuestions();
    if (reader) reader.stop();
    const part = currentPart();
    if (!part) return startTrickQuestions();
    state.screen = 'reader';
    showOnly('reader-screen');
    els['kept-heading'].hidden = !state.review;
    els['part-count'].textContent = 'Part ' + part.number + ' of ' + state.guide.totalParts;
    setWarning(state.guide, els['warning-banner'], els['warning-text']);
    renderMarks(part);
    renderPartText(els['part-text'], part);
    renderPaper(part);
    renderHelp(part);
    const fraudSign = part.fraudSign || '';
    els['part-fraud'].textContent = fraudSign;
    els['part-fraud'].hidden = !fraudSign;
    els['keep-button'].setAttribute('aria-pressed', state.kept.has(part.number) ? 'true' : 'false');
    els['keep-button'].classList.toggle('kept', state.kept.has(part.number));
    state.showAllHelp = false;
    els['part-scroll'].scrollTop = 0;
    setSpeechStatus('');
    updateScrollButtons();
    requestAnimationFrame(updateScrollButtons);
    els['part-count'].focus({ preventScroll: true });
  }

  function handleBack() {
    if (!state.guide) return showHome();
    if (state.review) {
      if (state.reviewIndex > 0) state.reviewIndex -= 1;
      else { state.review = false; state.partIndex = state.guide.parts.length - 1; }
      showPartScreen();
      return;
    }
    if (state.partIndex > 0) { state.partIndex -= 1; showPartScreen(); return; }
    showIntro();
  }

  function handleNext() {
    if (!state.guide) return showHome();
    if (state.review) {
      const list = keptParts();
      if (state.reviewIndex < list.length - 1) { state.reviewIndex += 1; showPartScreen(); }
      else afterPartsDone();
      return;
    }
    if (state.partIndex < state.guide.parts.length - 1) { state.partIndex += 1; showPartScreen(); return; }
    if (keptParts().length > 0) { state.review = true; state.reviewIndex = 0; showPartScreen(); }
    else afterPartsDone();
  }

  function toggleKeep() {
    const part = currentPart();
    if (!part) return;
    if (state.kept.has(part.number)) state.kept.delete(part.number);
    else state.kept.add(part.number);
    if (state.review && keptParts().length === 0) return startTrickQuestions();
    showPartScreen();
  }

  function openWholeLetter() {
    const part = currentPart();
    if (!part || !state.guide) return;
    if (reader) reader.stop();
    const container = els['whole-text'];
    container.textContent = '';
    const whole = typeof state.guide.wholeText === 'string' && state.guide.wholeText
      ? state.guide.wholeText
      : state.guide.parts.map(function (item) { return item.text; }).join('\n');
    let searchFrom = 0;
    let match = null;
    for (const item of state.guide.parts) {
      const target = String(item.text || '').trim();
      if (!target) {
        if (item.number === part.number) break;
        continue;
      }
      let found = null;
      try {
        const words = target.split(/\s+/).map(function (word) {
          return word.replace(/[.*+?^${}()|[\]\\]/g, function (ch) { return '\\' + ch; });
        });
        const re = new RegExp(words.join('\\s+'), 'g');
        re.lastIndex = searchFrom;
        found = re.exec(whole);
      } catch (_error) {}
      if (found) {
        searchFrom = found.index + found[0].length;
        if (item.number === part.number) { match = found; break; }
      }
      if (item.number === part.number) break;
    }
    if (match) {
      if (match.index > 0) container.appendChild(document.createTextNode(whole.slice(0, match.index)));
      const span = document.createElement('span');
      span.className = 'whole-part current-part';
      span.setAttribute('aria-current', 'true');
      span.textContent = match[0];
      container.appendChild(span);
      const after = whole.slice(match.index + match[0].length);
      if (after) container.appendChild(document.createTextNode(after));
    } else {
      container.textContent = whole;
    }
    els['whole-dialog'].showModal();
    requestAnimationFrame(function () {
      const current = container.querySelector('.current-part');
      if (!current) { container.scrollTop = 0; return; }
      const box = container.getBoundingClientRect();
      const rect = current.getBoundingClientRect();
      container.scrollTop += (rect.top - box.top) - Math.max(0, (container.clientHeight - rect.height) / 2);
    });
  }

  function closeWholeLetter() {
    if (reader) reader.stop();
    if (els['whole-dialog'].open) els['whole-dialog'].close();
    els['whole-text'].textContent = '';
  }
  async function runInputRequest(loader) {
    if (state.busy) return;
    if (reader) reader.stop();
    setBusy(true);
    setHomeMessage('');
    let response = null;
    try { response = await loader(); }
    catch (_error) { response = { ok: false, error: { message: 'I could not read this letter.' } }; }
    setBusy(false);
    if (!response || response.canceled) return;
    if (!response.ok) {
      setHomeMessage(response.error && response.error.message ? response.error.message : 'I could not read this letter.');
      return;
    }
    return openGuide(response.result);
  }

  async function openGuide(guide) {
    state.guide = guide;
    state.kept = new Set();
    state.partIndex = 0;
    state.review = false;
    state.reviewIndex = 0;
    state.trickAnswers = [];
    state.trickIndex = 0;
    state.trickStarted = false;
    state.fraudState = state.settings.fraudCheckEnabled ? 'running' : null;
    if (state.settings.fraudCheckEnabled) await syncFraudState();
    showIntro();
  }

  function showPaperText(text, failed) {
    if (els['paper-text'].textContent !== text) els['paper-text'].textContent = text;
    els['paper-again-button'].hidden = !failed;
    els['paper-cancel-button'].textContent = failed ? 'Go back' : 'Cancel';
    els['paper-scanners'].hidden = true;
  }

  function showScanners(scanners) {
    const box = els['paper-scanners'];
    showPaperText('Which scanner has your letter?', false);
    box.textContent = '';
    scanners.forEach(function (scanner) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'big-action';
      button.textContent = scanner.name;
      button.addEventListener('click', function () {
        if (!guardPress('choose-scanner')) return;
        state.scannerId = scanner.id;
        runPaper('scan', state.paperAdd);
      });
      box.appendChild(button);
    });
    box.hidden = false;
    box.firstChild.focus({ preventScroll: true });
  }

  // Scans, or opens pictures. With add, the new pages go behind the pages that are already open.
  async function runPaper(source, add) {
    if (reader) reader.stop();
    const job = ++state.paperJob;
    state.paperSource = source;
    state.paperAdd = add;
    state.screen = 'paper';
    showOnly('paper-screen');
    showPaperText(source === 'scan' ? 'Looking for your scanner.' : 'Choose a picture of your letter.', false);
    els['paper-title'].focus({ preventScroll: true });
    let response = null;
    try { response = await (source === 'scan' ? window.wita.scanLetter(add, state.scannerId, state.askScanner) : window.wita.openPictures(add)); }
    catch (_error) { response = { ok: false, error: { message: 'I could not read this letter.' } }; }
    if (job !== state.paperJob) return;
    if (response.ok) {
      state.askScanner = false;
      return openGuide(response.result);
    }
    if (response.scanners) return showScanners(response.scanners);
    if (response.canceled) return leavePaper();
    // The person may want the other scanner next time.
    state.scannerId = null;
    state.askScanner = source === 'scan';
    showPaperText(response.error.message, true);
    els['paper-again-button'].focus({ preventScroll: true });
  }

  function leavePaper() {
    state.paperJob += 1;
    if (state.paperAdd && state.guide) return showIntro();
    const button = els[state.paperSource === 'scan' ? 'scan-button' : 'picture-button'];
    showHome();
    button.focus({ preventScroll: true });
  }

  function cancelPaper() {
    window.wita.cancelPaper().catch(function () {});
    leavePaper();
  }

  function showPaperProgress(progress) {
    if (state.screen !== 'paper' || !progress) return;
    showPaperText(progress.step === 'scan'
      ? 'Scanning page ' + progress.page + '. Please do not move the paper.'
      : 'Reading page ' + progress.page + '. This can take a few seconds.', false);
  }

  async function startOver() {
    if (reader) reader.stop();
    try { await window.wita.clearLetter(); } catch (_error) {}
    showHome();
  }

  function openSettings(returnFocusEl) {
    if (reader) reader.stop();
    state.settingsReturnFocus = returnFocusEl || document.activeElement;
    populateVoices();
    syncSettingsUI();
    state.aiQuestion = null;
    updateAiPanel();
    refreshAiState();
    els['settings-dialog'].showModal();
  }

  function closeSettings() { if (els['settings-dialog'].open) els['settings-dialog'].close(); }

  function adjustSize(delta) {
    const currentIndex = TEXT_SIZES.indexOf(Number(state.settings.textSize));
    const nextIndex = Math.min(TEXT_SIZES.length - 1, Math.max(0, currentIndex + delta));
    const next = TEXT_SIZES[nextIndex];
    if (next !== state.settings.textSize) updateSetting('textSize', next);
  }

  function adjustRepeat(delta) {
    const current = Number(state.settings.repeatIgnoreMs);
    const next = Math.min(2000, Math.max(0, current + delta));
    if (next !== current) updateSetting('repeatIgnoreMs', next);
  }

  function guardedClick(id, key, handler, bypass) {
    els[id].addEventListener('click', function (event) {
      if (!guardPress(key, bypass)) return;
      handler(event);
    });
  }

  function bindEvents() {
    guardedClick('paste-button', 'paste', function () { runInputRequest(function () { return window.wita.readClipboard(); }); });
    guardedClick('scan-button', 'scan', function () { if (!state.busy) runPaper('scan', false); });
    guardedClick('picture-button', 'picture', function () { if (!state.busy) runPaper('picture', false); });
    guardedClick('add-page-button', 'add-page', function () { runPaper(state.paperSource, true); });
    guardedClick('paper-again-button', 'paper-again', function () { runPaper(state.paperSource, state.paperAdd); });
    guardedClick('paper-cancel-button', 'paper-cancel', cancelPaper, true);
    guardedClick('open-button', 'open', function () { runInputRequest(function () { return window.wita.openFile(); }); });
    guardedClick('example-button', 'example', function () { runInputRequest(function () { return window.wita.runExample(); }); });
    guardedClick('intro-next-button', 'intro-next', showPartScreen);
    guardedClick('intro-read-button', 'intro-read', function () {
      if (!reader) return setSpeechStatus('This PC has no speech service.');
      if (!reader.read([els['intro-screen']])) setSpeechStatus('There is nothing to read.');
    });
    guardedClick('intro-stop-button', 'stop', function () { if (reader) reader.stop(); }, true);
    guardedClick('done-read-button', 'done-read', function () {
      if (!reader) return setSpeechStatus('This PC has no speech service.');
      if (!reader.read([els['done-screen']])) setSpeechStatus('There is nothing to read.');
    });
    guardedClick('done-stop-button', 'stop', function () { if (reader) reader.stop(); }, true);
    guardedClick('fraud-next-button', 'fraud-next', function () { startTrickQuestions(); });
    guardedClick('fraud-back-button', 'fraud-back', handleFraudBack);
    guardedClick('fraud-read-button', 'fraud-read', function () {
      if (!reader) return setSpeechStatus('This PC has no speech service.');
      if (!reader.read([els['ai-fraud-screen']])) setSpeechStatus('There is nothing to read.');
    });
    guardedClick('fraud-stop-button', 'stop', function () { if (reader) reader.stop(); }, true);
    guardedClick('trick-yes-button', 'trick-yes', function () { answerTrick('yes'); });
    guardedClick('trick-no-button', 'trick-no', function () { answerTrick('no'); });
    guardedClick('trick-unsure-button', 'trick-unsure', function () { answerTrick('unsure'); });
    guardedClick('trick-skip-button', 'trick-skip', showDone);
    guardedClick('trick-read-button', 'trick-read', function () {
      if (!reader) return setSpeechStatus('This PC has no speech service.');
      if (!reader.read([els['trick-screen']])) setSpeechStatus('There is nothing to read.');
    });
    guardedClick('trick-stop-button', 'stop', function () { if (reader) reader.stop(); }, true);
    guardedClick('trick-back-button', 'trick-back', goBackTrick);
    guardedClick('trick-result-read-button', 'trick-result-read', function () {
      if (!reader) return setSpeechStatus('This PC has no speech service.');
      if (!reader.read([els['trick-result-text']])) setSpeechStatus('There is nothing to read.');
    });
    guardedClick('trick-result-stop-button', 'stop', function () { if (reader) reader.stop(); }, true);
    guardedClick('trick-result-back-button', 'trick-result-back', goBackTrick);
    guardedClick('trick-result-done-button', 'trick-result-done', showDone);
    guardedClick('whole-read-button', 'whole-read', function () {
      if (!reader) return setSpeechStatus('This PC has no speech service.');
      if (!reader.read([els['whole-text']])) setSpeechStatus('There is nothing to read.');
    });
    guardedClick('whole-stop-button', 'stop', function () { if (reader) reader.stop(); }, true);
    guardedClick('back-button', 'back', handleBack);
    guardedClick('next-button', 'next', handleNext);
    guardedClick('read-button', 'read', function () {
      if (!reader) return setSpeechStatus('This PC has no speech service.');
      const pieces = [els['part-count'], els['part-marks'], els['part-text'], els['part-check'], els['part-fraud'], els['part-help']];
      if (!reader.read(pieces)) setSpeechStatus('There is nothing to read on this part.');
    });
    guardedClick('stop-button', 'stop', function () { if (reader) reader.stop(); }, true);
    guardedClick('keep-button', 'keep', toggleKeep);
    guardedClick('whole-button', 'whole', openWholeLetter);
    guardedClick('part-more-button', 'part-more', function () { scrollPart(1); });
    guardedClick('more-help-button', 'more-help', showHelpScreen);
    guardedClick('help-read-button', 'help-read', function () {
      if (!reader) return setSpeechStatus('This PC has no speech service.');
      if (!reader.read([els['help-screen']])) setSpeechStatus('There is nothing to read.');
    });
    guardedClick('help-stop-button', 'stop', function () { if (reader) reader.stop(); }, true);
    guardedClick('back-to-letter-button', 'back-to-letter', showPartScreen);
    guardedClick('part-up-button', 'part-up', function () { scrollPart(-1); });
    guardedClick('start-over-button', 'start-over', startOver);
    guardedClick('done-start-over-button', 'start-over', startOver);
    guardedClick('close-whole-button', 'close-whole', closeWholeLetter);
    guardedClick('reader-settings-button', 'settings', function () { openSettings(els['reader-settings-button']); });
    guardedClick('home-settings-button', 'settings', function () { openSettings(els['home-settings-button']); });
    guardedClick('close-settings-button', 'close-settings', closeSettings);
    els['voice-select'].addEventListener('change', function () {
      const value = els['voice-select'].value;
      if (value && value !== state.settings.voiceURI) updateSetting('voiceURI', value);
    });
    guardedClick('speed-slower', 'speed-slower', function () { adjustNumber('speed', -0.05, 0.5, 1.5); });
    guardedClick('speed-faster', 'speed-faster', function () { adjustNumber('speed', 0.05, 0.5, 1.5); });
    guardedClick('volume-quieter', 'volume-quieter', function () { adjustNumber('volume', -0.1, 0, 1); });
    guardedClick('volume-louder', 'volume-louder', function () { adjustNumber('volume', 0.1, 0, 1); });
    guardedClick('size-smaller', 'size-smaller', function () { adjustSize(-1); });
    guardedClick('size-larger', 'size-larger', function () { adjustSize(1); });
    guardedClick('repeat-shorter', 'repeat-shorter', function () { adjustRepeat(-100); });
    guardedClick('repeat-longer', 'repeat-longer', function () { adjustRepeat(100); });
    els['high-contrast'].addEventListener('change', function () { updateSetting('highContrast', els['high-contrast'].checked); });
    els['fraud-check-enabled'].addEventListener('change', function () { changeFraudCheck(els['fraud-check-enabled'].checked); });
    guardedClick('ai-yes-button', 'ai-answer', function () { answerAiQuestion(true); });
    guardedClick('ai-no-button', 'ai-answer', function () { answerAiQuestion(false); });
    guardedClick('ai-download-button', 'ai-work', function () { runAiAction(window.wita.downloadAi); });
    guardedClick('ai-pause-button', 'ai-work', function () { runAiAction(window.wita.pauseAiDownload); });
    guardedClick('ai-cancel-button', 'ai-cancel', function () { runAiAction(window.wita.cancelDownload); });
    guardedClick('ai-remove-button', 'ai-remove', function () { askAiQuestion('remove'); });
    els['part-scroll'].addEventListener('scroll', updateScrollButtons);
    els['part-count'].addEventListener('keydown', function (event) {
      if (event.key === 'Tab' && !event.shiftKey) {
        event.preventDefault();
        els['next-button'].focus();
      }
    });
    window.addEventListener('resize', updateScrollButtons);
    els['whole-dialog'].addEventListener('close', function () { if (state.screen === 'reader') els['whole-button'].focus({ preventScroll: true }); });
    els['settings-dialog'].addEventListener('close', function () {
      if (state.screen === 'reader') updateScrollButtons();
      const target = state.settingsReturnFocus;
      state.settingsReturnFocus = null;
      if (target && typeof target.focus === 'function' && !target.hidden) target.focus({ preventScroll: true });
    });
  }

  async function init() {
    cacheElements();
    if (window.WitaPressGuard) pressGuard = window.WitaPressGuard.createPressGuard({ getDelayMs: function () { return state.settings.repeatIgnoreMs; } });
    setupSpeech();
    bindEvents();
    if (!window.wita) {
      setHomeMessage('This app needs to run in its desktop window.');
      return;
    }
    if (typeof window.wita.onAiState === 'function') {
      window.wita.onAiState(function (ai) {
        state.ai = ai;
        updateAiPanel();
      });
    }
    if (typeof window.wita.onPaperProgress === 'function') window.wita.onPaperProgress(showPaperProgress);
    if (typeof window.wita.onFraudState === 'function') {
      window.wita.onFraudState(function (word) {
        if (!state.settings.fraudCheckEnabled) return;
        if (word !== 'running' && word !== 'flagged' && word !== 'not-flagged' && word !== 'failed') return;
        state.fraudState = word;
        if (state.screen === 'fraud') updateFraudScreen();
      });
    }
    try {
      state.info = await window.wita.getAppInfo();
      if (state.info && state.info.appName) { els['app-title'].textContent = state.info.appName; document.title = state.info.appName; }
    } catch (_error) {}
    try {
      const saved = await window.wita.getSettings();
      if (saved && typeof saved === 'object') state.settings = Object.assign({}, DEFAULT_SETTINGS, saved);
    } catch (_error) {}
    applySettings();
    populateVoices();
    syncSettingsUI();
    showHome();
  }

  window.addEventListener('DOMContentLoaded', init);
})();