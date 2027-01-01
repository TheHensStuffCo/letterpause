'use strict';

// One setting turns PDF reading on or off.
const PDF_READING_ENABLED = false;

function openFileFilters() {
  if (PDF_READING_ENABLED) {
    return [{ name: 'Letters (PDF or TXT)', extensions: ['pdf', 'txt'] }];
  }
  return [{ name: 'Letters (TXT)', extensions: ['txt'] }];
}

module.exports = { PDF_READING_ENABLED, openFileFilters };
