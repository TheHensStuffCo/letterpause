'use strict';

const childProcess = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { createEngine, ENGINE_EXE } = require('../../src/main/ai-engine');

// The real engine code, with the pretend program in place of llama-server.
function pretendEngine(directory, mode, options) {
  fs.writeFileSync(path.join(directory, ENGINE_EXE), '');
  return createEngine(Object.assign({
    engineDir: directory,
    modelPath: path.join(directory, 'model.gguf'),
    spawn: (_exe, args, settings) => childProcess.spawn(
      process.execPath,
      [path.join(__dirname, 'pretend-engine.js')].concat(args),
      Object.assign({}, settings, {
        env: Object.assign({}, settings.env, { PRETEND_ENGINE: mode || 'normal', PRETEND_LOG: path.join(directory, 'log.txt') })
      })
    )
  }, options));
}

function readLog(directory) {
  try {
    return fs.readFileSync(path.join(directory, 'log.txt'), 'utf8').trim().split('\n');
  } catch (_error) {
    return [];
  }
}

module.exports = { pretendEngine, readLog };
