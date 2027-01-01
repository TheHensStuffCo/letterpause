(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.WitaSpeech = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  function createSpeech(synth, UtteranceCtor) {
    let localVoices = [];

    function refreshVoices() {
      try {
        const all = synth && typeof synth.getVoices === 'function' ? synth.getVoices() : [];
        localVoices = Array.from(all || []).filter(
          (voice) => voice && voice.localService === true && typeof voice.voiceURI === 'string'
        );
      } catch (_error) {
        localVoices = [];
      }
      return localVoices;
    }

    function getLocalVoices() {
      return localVoices.slice();
    }

    function hasVoices() {
      return localVoices.length > 0;
    }

    function speak(text, settings, handlers) {
      const callbacks = handlers || {};
      if (typeof text !== 'string' || text.trim() === '') {
        return { ok: false, reason: 'empty' };
      }
      if (!synth || typeof synth.speak !== 'function' || typeof UtteranceCtor !== 'function') {
        return { ok: false, reason: 'no-local-voice' };
      }
      if (localVoices.length === 0) refreshVoices();
      if (localVoices.length === 0) {
        try { synth.cancel(); } catch (_error) {}
        return { ok: false, reason: 'no-local-voice' };
      }

      const chosen = localVoices.find((voice) => voice.voiceURI === settings.voiceURI) || localVoices[0];

      try {
        synth.cancel();
        if (synth.paused && typeof synth.resume === 'function') synth.resume();
        const utterance = new UtteranceCtor(text);
        utterance.voice = chosen;
        utterance.lang = chosen.lang || 'en-US';
        utterance.rate = settings.speed;
        utterance.volume = settings.volume;
        utterance.onstart = function () {
          if (typeof callbacks.onStart === 'function') callbacks.onStart();
        };
        utterance.onboundary = function (event) {
          if (typeof callbacks.onBoundary !== 'function') return;
          const index = event && Number.isFinite(event.charIndex) ? event.charIndex : 0;
          const name = event && typeof event.name === 'string' ? event.name : 'word';
          callbacks.onBoundary(index, name);
        };
        utterance.onend = function () {
          if (typeof callbacks.onEnd === 'function') callbacks.onEnd();
        };
        utterance.onerror = function (event) {
          if (typeof callbacks.onError === 'function') callbacks.onError(event && event.error ? event.error : 'speech-error');
        };
        synth.speak(utterance);
        return { ok: true, voiceURI: chosen.voiceURI };
      } catch (_error) {
        return { ok: false, reason: 'speech-error' };
      }
    }

    function stop() {
      try {
        if (synth && typeof synth.cancel === 'function') synth.cancel();
      } catch (_error) {}
    }

    return {
      refreshVoices,
      getLocalVoices,
      hasVoices,
      speak,
      stop
    };
  }

  return { createSpeech };
});
