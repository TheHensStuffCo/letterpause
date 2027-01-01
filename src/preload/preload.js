'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('wita', Object.freeze({
  getAppInfo: () => ipcRenderer.invoke('app:get-info'),
  readClipboard: () => ipcRenderer.invoke('letter:read-clipboard'),
  openFile: () => ipcRenderer.invoke('letter:open-file'),
  runExample: () => ipcRenderer.invoke('letter:example'),
  clearLetter: () => ipcRenderer.invoke('letter:clear'),
  getSettings: () => ipcRenderer.invoke('settings:get'),
  saveSettings: (patch) => ipcRenderer.invoke('settings:save', patch),
  getFraudState: () => ipcRenderer.invoke('fraud:get-state'),
  getAiState: () => ipcRenderer.invoke('ai:get-state'),
  downloadAi: () => ipcRenderer.invoke('ai:download'),
  pauseAiDownload: () => ipcRenderer.invoke('ai:pause'),
  cancelDownload: () => ipcRenderer.invoke('ai:cancel'),
  removeAi: () => ipcRenderer.invoke('ai:remove'),
  onAiState: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const listener = (_event, state) => callback(state);
    ipcRenderer.on('ai:state', listener);
    return () => ipcRenderer.removeListener('ai:state', listener);
  },
  onFraudState: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const listener = (_event, word) => {
      if (word === 'running' || word === 'flagged' || word === 'not-flagged' || word === 'failed') callback(word);
    };
    ipcRenderer.on('fraud:state', listener);
    return () => ipcRenderer.removeListener('fraud:state', listener);
  }
}));