(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.WitaPressGuard = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  function createPressGuard(options) {
    const getDelayMs = options && typeof options.getDelayMs === 'function'
      ? options.getDelayMs
      : function () { return 500; };
    const now = options && typeof options.now === 'function' ? options.now : function () { return Date.now(); };
    const lastPress = new Map();

    function allow(key, bypass) {
      if (bypass) return true;
      const delay = Number(getDelayMs());
      const current = now();
      const previous = lastPress.get(key);
      if (delay > 0 && Number.isFinite(previous) && current >= previous && current - previous < delay) {
        return false;
      }
      lastPress.set(key, current);
      return true;
    }

    function reset(key) {
      if (key === undefined) lastPress.clear();
      else lastPress.delete(key);
    }

    return { allow: allow, reset: reset };
  }

  return { createPressGuard: createPressGuard };
});
