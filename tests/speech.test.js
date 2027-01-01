'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createSpeech } = require('../src/renderer/speech');
const { createReader } = require('../src/renderer/reader');
const { createPressGuard } = require('../src/renderer/press-guard');

function classList() {
  const values = new Set();
  return {
    add: function () { for (const value of arguments) values.add(value); },
    remove: function () { for (const value of arguments) values.delete(value); },
    contains: function (value) { return values.has(value); }
  };
}

function word(text, start, end) {
  return { textContent: text, dataset: { start: String(start), end: String(end) }, classList: classList() };
}

function sentence(text) {
  const words = [];
  const pattern = /\S+/g;
  let match;
  while ((match = pattern.exec(text)) !== null) words.push(word(match[0], match.index, match.index + match[0].length));
  return {
    textContent: text,
    classList: classList(),
    words: words,
    querySelectorAll: function (selector) { return selector === '.word' ? words : []; }
  };
}

function container(sentences) {
  return {
    sentences: sentences,
    querySelectorAll: function (selector) {
      if (selector.includes('.sentence-active')) {
        const active = [];
        for (const item of sentences) {
          if (item.classList.contains('sentence-active') || item.classList.contains('word-active')) active.push(item);
          for (const w of item.words) {
            if (w.classList.contains('sentence-active') || w.classList.contains('word-active')) active.push(w);
          }
        }
        return active;
      }
      if (selector.includes('.sentence')) return sentences;
      return [];
    }
  };
}

function fakeSynth(options) {
  const settings = options || {};
  const utterances = [];
  const synth = {
    paused: false,
    canceled: 0,
    voices: settings.voices || [
      { voiceURI: 'local-a', name: 'Local A', lang: 'en-US', localService: true },
      { voiceURI: 'local-b', name: 'Local B', lang: 'en-GB', localService: true },
      { voiceURI: 'remote-a', name: 'Remote A', lang: 'en-US', localService: false }
    ],
    getVoices: function () { return synth.voices; },
    speak: function (utterance) { utterances.push(utterance); },
    cancel: function () { synth.canceled += 1; },
    resume: function () {}
  };
  return { synth: synth, utterances: utterances };
}

function setupReader(options) {
  const fake = fakeSynth(options);
  const speech = createSpeech(fake.synth, function (text) { this.text = text; });
  speech.refreshVoices();
  const states = [];
  const settings = { voiceURI: 'local-b', speed: 0.85, volume: 1 };
  const reader = createReader({
    speech: speech,
    getSettings: function () { return settings; },
    onState: function (state, message) { states.push([state, message]); }
  });
  return { fake: fake, speech: speech, reader: reader, states: states, settings: settings };
}

test('only voices with localService true are listed and used', function () {
  const { fake, speech } = setupReader();
  assert.deepEqual(speech.getLocalVoices().map((voice) => voice.voiceURI), ['local-a', 'local-b']);
  const result = speech.speak('Hello there.', { voiceURI: 'local-b', speed: 0.85, volume: 0.7 }, {});
  assert.equal(result.ok, true);
  assert.equal(fake.utterances.length, 1);
  assert.equal(fake.utterances[0].voice.voiceURI, 'local-b');
  assert.equal(fake.utterances[0].rate, 0.85);
  assert.equal(fake.utterances[0].volume, 0.7);
  assert.equal(fake.utterances[0].lang, 'en-GB');
});

test('nothing is spoken when the reader is created or a card is rendered', function () {
  const { fake, reader } = setupReader();
  const root = container([sentence('Pay $50.00 by January 8, 2027.')]);
  assert.equal(reader.isReading(), false);
  assert.equal(fake.utterances.length, 0);
  assert.equal(root.sentences[0].classList.contains('sentence-active'), false);
});

test('reading starts only on read, highlights words with boundary events, and advances sentences', function () {
  const { fake, reader, states } = setupReader();
  const first = sentence('Pay $50.00.');
  const second = sentence('Thank you.');
  const root = container([first, second]);

  assert.equal(reader.read(root), true);
  assert.equal(fake.utterances.length, 1);
  assert.equal(fake.utterances[0].text, 'Pay $50.00.');
  assert.equal(fake.utterances[0].rate, 0.85);
  assert.equal(first.classList.contains('sentence-active'), true);

  const payWord = first.words[0];
  const amountWord = first.words[1];
  fake.utterances[0].onstart();
  fake.utterances[0].onboundary({ charIndex: amountWord.dataset.start ? Number(amountWord.dataset.start) : 4, name: 'word' });
  assert.equal(amountWord.classList.contains('word-active'), true);
  assert.equal(payWord.classList.contains('word-active'), false);
  assert.equal(first.classList.contains('sentence-active'), true);

  fake.utterances[0].onend();
  assert.equal(fake.utterances.length, 2);
  assert.equal(fake.utterances[1].text, 'Thank you.');
  assert.equal(first.classList.contains('sentence-active'), false);
  assert.equal(second.classList.contains('sentence-active'), true);

  fake.utterances[1].onend();
  assert.equal(second.classList.contains('sentence-active'), false);
  assert.equal(reader.isReading(), false);
  assert.ok(states.some((entry) => entry[0] === 'finished'));
});

test('without word positions, the sentence stays highlighted', function () {
  const { fake, reader } = setupReader();
  const only = sentence('Pay $50.00 by January 8, 2027.');
  const root = container([only]);
  reader.read(root);
  fake.utterances[0].onstart();
  assert.equal(only.classList.contains('sentence-active'), true);
  assert.equal(only.words.some((item) => item.classList.contains('word-active')), false);
  fake.utterances[0].onend();
});

test('Stop cancels speech and clears highlights at once, even when read repeatedly', function () {
  const { fake, reader, states } = setupReader();
  const only = sentence('Pay $50.00 by January 8, 2027.');
  const root = container([only]);
  reader.read(root);
  fake.utterances[0].onstart();
  fake.utterances[0].onboundary({ charIndex: 0, name: 'word' });
  const beforeCancel = fake.synth.canceled;
  assert.equal(reader.stop(), true);
  assert.ok(fake.synth.canceled > beforeCancel);
  assert.equal(only.classList.contains('sentence-active'), false);
  assert.equal(only.words[0].classList.contains('word-active'), false);
  assert.equal(reader.isReading(), false);
  assert.equal(states[states.length - 1][0], 'stopped');
});

test('no local voice reports a clear state and speaks nothing', function () {
  const { fake, reader, states } = setupReader({ voices: [{ voiceURI: 'remote', name: 'Remote', lang: 'en-US', localService: false }] });
  const root = container([sentence('Pay $50.00.')]);
  reader.read(root);
  assert.equal(fake.utterances.length, 0);
  assert.ok(states.some((entry) => entry[0] === 'no-local-voice' && /No voice/.test(entry[1])));
});

test('repeated press guard ignores presses inside the delay and lets Stop bypass it', function () {
  let now = 1000;
  let delay = 500;
  const guard = createPressGuard({ getDelayMs: function () { return delay; }, now: function () { return now; } });
  assert.equal(guard.allow('next'), true);
  now = 1300;
  assert.equal(guard.allow('next'), false);
  assert.equal(guard.allow('back'), true);
  now = 1400;
  assert.equal(guard.allow('stop', true), true);
  assert.equal(guard.allow('next', true), true);
  now = 1500;
  assert.equal(guard.allow('next'), true);
  delay = 100;
  now = 1550;
  assert.equal(guard.allow('next'), false);
  now = 1650;
  assert.equal(guard.allow('next'), true);
  guard.reset();
  now = 1700;
  assert.equal(guard.allow('next'), true);
});
