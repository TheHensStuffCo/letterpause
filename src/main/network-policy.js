'use strict';

function isAllowedRequestUrl(url) {
  return typeof url === 'string' && url.startsWith('file://');
}

function requestDecision(url) {
  return isAllowedRequestUrl(url) ? {} : { cancel: true };
}

module.exports = { isAllowedRequestUrl, requestDecision };