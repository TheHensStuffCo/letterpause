'use strict';

const MESSAGES = Object.freeze({
  missing: 'The AI model is not on this computer.',
  downloading: 'Downloading the AI model. You can close Settings and read letters.',
  verifying: 'Checking the download.',
  paused: 'The download is not finished.',
  starting: 'Starting the AI.',
  ready: 'Ready.',
  no_internet: 'The download stopped. Check the internet, then press Try again. It carries on from where it stopped.',
  disk_space: 'There is not enough space on this computer. The AI model needs 3 GB. Free some space, then press Try again.',
  cannot_save: 'Windows did not let Letterpause save the AI model. Restart the computer, then press Try again.',
  bad_file: 'The download was damaged, so it was removed. Press Try again to download it again.',
  engine_missing: 'Part of Letterpause is missing. Install Letterpause again.',
  start_failed: 'The AI did not start. Close other programs, then press Try again.',
  cannot_remove: 'Windows did not let Letterpause remove the AI model. Restart the computer, then try again.',
  other: 'The AI model could not be downloaded. Press Try again.'
});

// Downloads happen only through download(), which runs only after a button press.
function createAiSetup(options) {
  const engine = options.engine;
  const modelFile = options.modelFile;
  const onState = options.onState || function () {};
  let active = null;
  let lastRun = Promise.resolve();
  let state = null;

  function settle() {
    if (!engine.isInstalled()) return { status: 'error', message: MESSAGES.engine_missing };
    if (modelFile.isReady()) return { status: 'ready', message: MESSAGES.ready };
    if (modelFile.hasFiles()) return { status: 'paused', message: MESSAGES.paused };
    return { status: 'missing', message: MESSAGES.missing };
  }

  function getState() {
    const current = state || settle();
    return {
      status: current.status,
      message: current.message,
      percent: current.percent === undefined ? modelFile.percentDone() : current.percent,
      hasFiles: modelFile.hasFiles()
    };
  }

  function update(next) {
    state = next;
    onState(getState());
  }

  function fail(value) {
    const reason = Object.hasOwn(MESSAGES, value) ? value : 'other';
    update({ status: 'error', message: MESSAGES[reason] });
  }

  async function run(signal) {
    if (signal.aborted) return;
    if (!engine.isInstalled()) return fail('engine_missing');
    if (!modelFile.isReady()) {
      update({ status: 'downloading', message: MESSAGES.downloading });
      const result = await modelFile.download({
        signal,
        onProgress: (percent) => {
          if (!signal.aborted) update({ status: 'downloading', message: MESSAGES.downloading, percent });
        },
        onVerify: () => {
          if (!signal.aborted) update({ status: 'verifying', message: MESSAGES.verifying, percent: 100 });
        }
      });
      if (signal.aborted) return;
      if (!result.ok) return fail(result.reason);
    }
    update({ status: 'starting', message: MESSAGES.starting });
    const started = await engine.start();
    if (signal.aborted) return;
    if (started.ok) update(null);
    else fail(started.reason === 'engine_missing' ? 'engine_missing' : 'start_failed');
  }

  // One run at a time. A second press joins the run that is going.
  function download() {
    if (active) return active.promise;
    // Shown at once, so a press never looks ignored on a slow connection.
    if (!modelFile.isReady()) update({ status: 'downloading', message: MESSAGES.downloading });
    const record = { controller: new AbortController(), promise: null };
    active = record;
    // A stopped run may still be closing its file, so the next run waits for it.
    record.promise = lastRun
      .then(() => run(record.controller.signal))
      .catch(() => {
        if (!record.controller.signal.aborted) fail('other');
      })
      .then(() => {
        if (active === record) active = null;
      });
    lastRun = record.promise;
    return record.promise;
  }

  // Stops the work. The finished part of a download stays.
  function pause() {
    if (active) {
      active.controller.abort();
      active = null;
    }
    update(null);
    return lastRun;
  }

  async function clean(remove) {
    pause();
    await lastRun;
    // A new download may have been asked for while the old one was closing.
    if (active) return;
    try {
      remove();
      update(null);
    } catch (_error) {
      fail('cannot_remove');
    }
  }

  function cancel() {
    return clean(modelFile.removePart);
  }

  async function removeModel() {
    pause();
    await engine.stop();
    await clean(modelFile.remove);
  }

  return { getState, download, pause, cancel, removeModel };
}

module.exports = { MESSAGES, createAiSetup };
