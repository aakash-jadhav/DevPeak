/**
 * Background service worker - stores logs/requests and serves them to popup.
 */
(function () {
  'use strict';

  const MAX_LOGS = 200;
  const MAX_REQUESTS = 200;

  let logs = [];
  let requests = [];

  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message.type === 'CONSOLE_LOG') {
      logs.push({
        type: message.logType || 'log',
        message: message.message != null ? String(message.message) : '',
        time: message.time || new Date().toLocaleTimeString()
      });
      if (logs.length > MAX_LOGS) logs = logs.slice(-MAX_LOGS);
      sendResponse({ ok: true });
      return true;
    }
    if (message.type === 'NETWORK_REQUEST') {
      requests.push({
        method: message.method || 'GET',
        url: message.url || '',
        status: message.status,
        time: message.time || new Date().toLocaleTimeString(),
        requestType: message.requestType || 'unknown',
        headers: message.headers || {},
        payload: message.payload,
        response: message.response,
        responseHeaders: message.responseHeaders || {}
      });
      if (requests.length > MAX_REQUESTS) requests = requests.slice(-MAX_REQUESTS);
      sendResponse({ ok: true });
      return true;
    }
    if (message.type === 'GET_LOGS') {
      sendResponse(logs);
      return false;
    }
    if (message.type === 'GET_REQUESTS') {
      sendResponse(requests);
      return false;
    }
  });
})();
