(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.WitaReader = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  function createReader(options) {
    const speech = options.speech;
    const getSettings = options.getSettings || function () { return {}; };
    const onState = typeof options.onState === 'function' ? options.onState : function () {};

    let runToken = 0;
    let active = false;
    let parts = [];
    let index = 0;
    let root = [];

    function clearHighlights() {
      (root || []).forEach(function (container) {
        if (container && container.classList) {
          container.classList.remove('sentence-active');
          container.classList.remove('word-active');
        }
        Array.from(container.querySelectorAll('.sentence-active, .word-active')).forEach(function (el) {
          el.classList.remove('sentence-active');
          el.classList.remove('word-active');
        });
      });
      if (typeof document !== 'undefined') {
        Array.from(document.querySelectorAll('.sentence-active, .word-active')).forEach(function (el) {
          el.classList.remove('sentence-active');
          el.classList.remove('word-active');
        });
      }
    }

    function emit(state, message) {
      onState(state, message || '');
    }

    function stop() {
      runToken += 1;
      active = false;
      parts = [];
      index = 0;
      clearHighlights();
      try { speech.stop(); } catch (_error) {}
      emit('stopped', '');
      return true;
    }

    function stopWith(state, message) {
      runToken += 1;
      active = false;
      clearHighlights();
      try { speech.stop(); } catch (_error) {}
      emit(state, message || '');
    }

    function highlightWord(sentenceEl, charIndex) {
      const words = Array.from(sentenceEl.querySelectorAll('.word'));
      if (!words.length) return;
      let chosen = null;
      for (const word of words) {
        const start = Number(word.dataset.start);
        const end = Number(word.dataset.end);
        if (!Number.isFinite(start) || !Number.isFinite(end)) continue;
        if (charIndex >= start && charIndex < end) {
          chosen = word;
          break;
        }
        if (start <= charIndex) chosen = word;
      }
      if (!chosen) chosen = words[0];
      words.forEach(function (word) { word.classList.remove('word-active'); });
      chosen.classList.add('word-active');
    }

    function speakCurrent(token) {
      if (token !== runToken) return;
      if (index >= parts.length) {
        active = false;
        clearHighlights();
        emit('finished', '');
        return;
      }
      const sentenceEl = parts[index];
      clearHighlights();
      sentenceEl.classList.add('sentence-active');
      const text = sentenceEl.textContent || '';
      const result = speech.speak(text, getSettings(), {
        onStart: function () {
          if (token !== runToken) return;
          sentenceEl.classList.add('sentence-active');
        },
        onBoundary: function (charIndex, name) {
          if (token !== runToken) return;
          if (name !== 'word') return;
          highlightWord(sentenceEl, charIndex);
        },
        onEnd: function () {
          if (token !== runToken) return;
          sentenceEl.classList.remove('sentence-active');
          index += 1;
          speakCurrent(token);
        },
        onError: function () {
          if (token !== runToken) return;
          stopWith('error', 'I could not read this aloud.');
        }
      });

      if (!result || !result.ok) {
        const reason = result && result.reason === 'no-local-voice' ? 'no-local-voice' : 'error';
        const message = reason === 'no-local-voice'
          ? 'No voice is installed on this PC.'
          : 'I could not read this aloud.';
        stopWith(reason, message);
      }
    }

    function read(input) {
      if (!input) return false;
      stop();
      const containers = (Array.isArray(input) ? input : [input]).filter(function (container) {
        if (!container) return false;
        if (container.hidden) return false;
        if (typeof container.closest === 'function' && container.closest('[hidden]')) return false;
        return true;
      });
      const sentences = [];
      function usable(el) {
        if (!el || el.hidden) return false;
        if (typeof el.closest === 'function' && el.closest('[hidden]')) return false;
        return Boolean((el.textContent || '').trim());
      }
      containers.forEach(function (container) {
        const found = [];
        if (container.matches && container.matches('.sentence')) found.push(container);
        Array.from(container.querySelectorAll('.sentence')).forEach(function (sentence) { found.push(sentence); });
        found.forEach(function (sentence) { if (usable(sentence)) sentences.push(sentence); });
      });
      if (!sentences.length) return false;
      const token = runToken + 1;
      runToken = token;
      active = true;
      root = containers;
      parts = sentences;
      index = 0;
      emit('reading', '');
      speakCurrent(token);
      return true;
    }

    function isReading() {
      return active;
    }

    return {
      read: read,
      stop: stop,
      isReading: isReading
    };
  }

  return { createReader: createReader };
});
