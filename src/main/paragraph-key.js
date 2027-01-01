'use strict';

// The words of a line without spaces or a leading bullet or number, to match copied HTML with plain text.
function paragraphKey(text) {
  return String(text || '').replace(/\s+/g, '').replace(/^(?:[-*\u00b7\u00a7\u2022\u2013\u2014\u25aa\u25cb\u25cf\u25e6]|\d{1,3}[.)])/, '');
}

module.exports = { paragraphKey };
