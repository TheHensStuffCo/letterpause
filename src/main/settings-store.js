'use strict';

const fs = require('node:fs');
const path = require('node:path');
const {
  DEFAULT_SETTINGS,
  TEXT_SIZES,
  SPEED_MIN,
  SPEED_MAX,
  REPEAT_MIN_MS,
  REPEAT_MAX_MS
} = require('../shared/constants');

const SETTING_KEYS = Object.freeze([
  'voiceURI',
  'speed',
  'volume',
  'textSize',
  'highContrast',
  'repeatIgnoreMs'
]);
const FRAUD_SETTING_KEY = 'fraudCheckEnabled';

function clampNumber(value, min, max, fallback) {
  const number = typeof value === 'number' && Number.isFinite(value) ? value : fallback;
  return Math.min(max, Math.max(min, number));
}

function nearestTextSize(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return DEFAULT_SETTINGS.textSize;
  let best = TEXT_SIZES[0];
  let bestDistance = Math.abs(value - best);
  for (const size of TEXT_SIZES) {
    const distance = Math.abs(value - size);
    if (distance < bestDistance) {
      best = size;
      bestDistance = distance;
    }
  }
  return best;
}

function cleanVoiceURI(value, fallback) {
  if (typeof value !== 'string') return fallback;
  const cleaned = value.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 240);
  return cleaned || fallback;
}

function normalizeSettings(value, base, includeFraud) {
  const source = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  const fallback = base && typeof base === 'object' ? base : DEFAULT_SETTINGS;
  const result = {
    voiceURI: cleanVoiceURI(source.voiceURI, fallback.voiceURI),
    speed: Math.round(clampNumber(source.speed, SPEED_MIN, SPEED_MAX, fallback.speed) * 100) / 100,
    volume: Math.round(clampNumber(source.volume, 0, 1, fallback.volume) * 100) / 100,
    textSize: nearestTextSize(source.textSize !== undefined ? source.textSize : fallback.textSize),
    highContrast: typeof source.highContrast === 'boolean' ? source.highContrast : fallback.highContrast,
    repeatIgnoreMs: Math.round(clampNumber(source.repeatIgnoreMs, REPEAT_MIN_MS, REPEAT_MAX_MS, fallback.repeatIgnoreMs) / 100) * 100
  };
  const hasFraud = Boolean(includeFraud) || Object.prototype.hasOwnProperty.call(source, FRAUD_SETTING_KEY) || Object.prototype.hasOwnProperty.call(fallback, FRAUD_SETTING_KEY);
  if (hasFraud) {
    result.fraudCheckEnabled = typeof source.fraudCheckEnabled === 'boolean'
      ? source.fraudCheckEnabled
      : (typeof fallback.fraudCheckEnabled === 'boolean' ? fallback.fraudCheckEnabled : false);
  }
  return result;
}

function pickKnownSettings(patch, includeFraud) {
  const picked = {};
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return picked;
  const keys = SETTING_KEYS.concat([FRAUD_SETTING_KEY]);
  for (const key of keys) {
    if (Object.prototype.hasOwnProperty.call(patch, key)) picked[key] = patch[key];
  }
  return picked;
}

function mergeSettings(current, patch, includeFraud) {
  const source = current && typeof current === 'object' && !Array.isArray(current) ? current : DEFAULT_SETTINGS;
  const merged = Object.assign({}, source, pickKnownSettings(patch, includeFraud));
  return normalizeSettings(merged, source, includeFraud);
}

function applySettingsPatch(store, current, patch, onChange) {
  const previous = current && typeof current === 'object' && !Array.isArray(current) ? current : DEFAULT_SETTINGS;
  let next;
  try {
    next = store && typeof store.merge === 'function'
      ? store.merge(patch, previous)
      : normalizeSettings(Object.assign({}, previous, patch), previous, true);
  } catch (_error) {
    next = Object.assign({}, previous);
  }
  if (typeof onChange === 'function') {
    const before = Boolean(previous.fraudCheckEnabled);
    const after = Boolean(next.fraudCheckEnabled);
    if (before !== after) {
      try { onChange(after, before); } catch (_error) {}
    }
  }
  let saved = null;
  let saveFailed = false;
  try {
    saved = store.save(patch, previous);
  } catch (_error) {
    saveFailed = true;
  }
  return { settings: Object.assign({}, saved || next), saveFailed: saveFailed };
}

function createSettingsStore(options) {
  const directory = options.directory;
  const includeFraud = Boolean(options && options.fraudCheck);
  const fileName = options.fileName || 'settings.json';
  const filePath = path.join(directory, fileName);

  function load() {
    try {
      const text = fs.readFileSync(filePath, 'utf8');
      const parsed = JSON.parse(text);
      return normalizeSettings(parsed, DEFAULT_SETTINGS, includeFraud);
    } catch (_error) {
      return normalizeSettings(DEFAULT_SETTINGS, DEFAULT_SETTINGS, includeFraud);
    }
  }

  function merge(patch, base) {
    const current = base && typeof base === 'object' && !Array.isArray(base)
      ? normalizeSettings(base, DEFAULT_SETTINGS, includeFraud)
      : load();
    return mergeSettings(current, patch, includeFraud);
  }

  function save(patch, base) {
    const current = base && typeof base === 'object' && !Array.isArray(base)
      ? normalizeSettings(base, DEFAULT_SETTINGS, includeFraud)
      : load();
    const next = mergeSettings(current, patch, includeFraud);

    fs.mkdirSync(directory, { recursive: true });
    const data = JSON.stringify(next, null, 2) + '\n';
    const tempPath = filePath + '.tmp';
    fs.writeFileSync(tempPath, data, 'utf8');
    try {
      fs.renameSync(tempPath, filePath);
    } catch (_error) {
      fs.writeFileSync(filePath, data, 'utf8');
      try { fs.unlinkSync(tempPath); } catch (_removeError) {}
    }
    return Object.assign({}, next);
  }

  return { filePath, load, merge, save };
}

module.exports = {
  createSettingsStore,
  normalizeSettings,
  mergeSettings,
  applySettingsPatch,
  SETTING_KEYS
};