(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.WitaConstants = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const TEXT_SIZES = Object.freeze([32, 36, 40, 44, 48]);
  const SPEED_MIN = 0.5;
  const SPEED_MAX = 1.5;
  const SPEED_STEP = 0.05;
  const VOLUME_STEP = 0.1;
  const REPEAT_STEP_MS = 100;
  const REPEAT_MIN_MS = 0;
  const REPEAT_MAX_MS = 2000;

  const DEFAULT_SETTINGS = Object.freeze({
    voiceURI: '',
    speed: 0.85,
    volume: 1,
    textSize: 36,
    highContrast: false,
    repeatIgnoreMs: 500
  });

  const LIMITS = Object.freeze({
    pages: 10,
    characters: 20000,
    fileBytes: 25 * 1024 * 1024
  });

  return Object.freeze({
    TEXT_SIZES,
    SPEED_MIN,
    SPEED_MAX,
    SPEED_STEP,
    VOLUME_STEP,
    REPEAT_STEP_MS,
    REPEAT_MIN_MS,
    REPEAT_MAX_MS,
    DEFAULT_SETTINGS,
    LIMITS
  });
});